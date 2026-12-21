import type { Theme, TokenKey } from "@/shared/model/models";
import { cloneTheme, tokenKeys } from "@/shared/model/models";
import { getContrastRatio, hexToOklch, normalizeHex, oklchToHex } from "@/shared/domain/colorMath";

export type WcagTargetLevel = "AA" | "AAA";
export type WcagFixRole = "foreground" | TokenKey;
export type PaletteLockRole = keyof Theme["ui"] | TokenKey;

export type WcagAutoFixOptions = {
  level?: WcagTargetLevel;
  /** Optional contrast floor for comments (defaults to targetRatio: 4.5 for AA, 7.0 for AAA). */
  commentMinRatio?: number;
  /** When true, locked syntax tokens (`token.locked`) and `lockedRoles` are kept unchanged. */
  respectLocks?: boolean;
  /** Explicitly locked roles (for example from ColorComposer), covering UI and syntax roles. */
  lockedRoles?: Iterable<PaletteLockRole>;
};

export type WcagRoleFix = {
  role: WcagFixRole;
  targetRatio: number;
  beforeHex: string;
  afterHex: string;
  beforeRatio: number;
  afterRatio: number;
  changed: boolean;
  locked: boolean;
  passes: boolean;
  unfixable: boolean;
};

export type WcagAutoFixResult = {
  theme: Theme;
  targetLevel: WcagTargetLevel;
  targetRatio: number;
  maxAchievableRatio: number;
  targetAchievable: boolean;
  fixes: WcagRoleFix[];
  fixedCount: number;
  unfixableCount: number;
  lockedFailingCount: number;
  allPass: boolean;
};

const WCAG_TARGET_RATIOS: Readonly<Record<WcagTargetLevel, number>> = Object.freeze({
  AA: 4.5,
  AAA: 7.0,
});

/** Highest WCAG contrast ratio any sRGB color can reach against `background`. */
export const getMaxContrastRatio = (background: string): number => {
  const bg = normalizeHex(background, "#0b1221");
  return Math.max(getContrastRatio("#ffffff", bg), getContrastRatio("#000000", bg));
};

/**
 * Formats a contrast ratio for UI copy without rounding a strictly failing ratio
 * up to or past its required threshold (e.g. 6.98 stays "6.98" under a 7.0 ceiling).
 */
export const formatContrastRatio = (ratio: number, ceiling?: number): string => {
  const rounded = ratio.toFixed(1);
  if (ceiling !== undefined && ratio < ceiling && Number(rounded) >= ceiling) {
    return (Math.floor(ratio * 100) / 100).toFixed(2);
  }
  return rounded;
};

const BINARY_SEARCH_STEPS = 24;

type DirectionSolution = {
  hex: string;
  deltaL: number;
  chromaLoss: number;
  ratio: number;
};

const searchMinimalLightness = (
  startL: number,
  endL: number,
  chroma: number,
  hue: number,
  background: string,
  targetRatio: number,
): DirectionSolution | null => {
  const endpointHex = oklchToHex({ l: endL, c: chroma, h: hue });
  const endpointRatio = getContrastRatio(endpointHex, background);
  if (endpointRatio < targetRatio) {
    return null;
  }

  let low = 0;
  let high = 1;
  let bestHex = endpointHex;
  let bestL = endL;
  let bestRatio = endpointRatio;

  for (let step = 0; step < BINARY_SEARCH_STEPS; step += 1) {
    const mid = (low + high) / 2;
    const candidateL = startL + (endL - startL) * mid;
    const candidateHex = oklchToHex({ l: candidateL, c: chroma, h: hue });
    const candidateRatio = getContrastRatio(candidateHex, background);

    if (candidateRatio >= targetRatio) {
      bestHex = candidateHex;
      bestL = candidateL;
      bestRatio = candidateRatio;
      high = mid;
    } else {
      low = mid;
    }
  }

  return {
    hex: bestHex,
    deltaL: Math.abs(bestL - startL),
    chromaLoss: 0,
    ratio: bestRatio,
  };
};

const solveDirection = (
  startL: number,
  endL: number,
  chroma: number,
  hue: number,
  background: string,
  targetRatio: number,
): DirectionSolution | null => {
  const pureLightness = searchMinimalLightness(startL, endL, chroma, hue, background, targetRatio);
  if (pureLightness) return pureLightness;

  const achromaticHex = endL >= 0.5 ? "#ffffff" : "#000000";
  const achromaticRatio = getContrastRatio(achromaticHex, background);
  if (achromaticRatio < targetRatio) {
    return null;
  }

  // Pure L shift clipped in sRGB at high chroma: find the minimum chroma taper
  // that unlocks target contrast while preserving hue.
  let low = 0;
  let high = 1;
  let bestChroma = 0;
  let bestHex = achromaticHex;
  let bestRatio = achromaticRatio;

  for (let step = 0; step < BINARY_SEARCH_STEPS; step += 1) {
    const mid = (low + high) / 2;
    const candidateC = chroma * (1 - mid);
    const candidateHex = oklchToHex({ l: endL, c: candidateC, h: hue });
    const candidateRatio = getContrastRatio(candidateHex, background);

    if (candidateRatio >= targetRatio) {
      bestChroma = candidateC;
      bestHex = candidateHex;
      bestRatio = candidateRatio;
      high = mid;
    } else {
      low = mid;
    }
  }

  const refined = searchMinimalLightness(startL, endL, bestChroma, hue, background, targetRatio);
  if (refined) {
    return {
      ...refined,
      chromaLoss: Math.max(0, chroma - bestChroma),
    };
  }

  return {
    hex: bestHex,
    deltaL: Math.abs(endL - startL),
    chromaLoss: Math.max(0, chroma - bestChroma),
    ratio: bestRatio,
  };
};

/**
 * Minimally shifts OKLCH lightness (preserving hue and chroma whenever possible)
 * so the returned hex achieves at least `targetRatio` contrast against `background`.
 */
export const findMinimalContrastHex = (
  hex: string,
  background: string,
  targetRatio: number,
): string => {
  const bg = normalizeHex(background, "#0b1221");
  const normalized = normalizeHex(hex, "#dfe8f5");
  if (getContrastRatio(normalized, bg) >= targetRatio) {
    return normalized;
  }

  const { l, c, h } = hexToOklch(normalized, { l: 0.7, c: 0.08, h: 220 });
  const lighter = solveDirection(l, 1, c, h, bg, targetRatio);
  const darker = solveDirection(l, 0, c, h, bg, targetRatio);

  if (lighter && darker) {
    const lighterCost = lighter.deltaL + lighter.chromaLoss * 1.5;
    const darkerCost = darker.deltaL + darker.chromaLoss * 1.5;
    return lighterCost <= darkerCost ? lighter.hex : darker.hex;
  }

  if (lighter) return lighter.hex;
  if (darker) return darker.hex;

  // Mathematically unreachable target (e.g. AAA against mid-gray): pick highest contrast endpoint.
  const whiteRatio = getContrastRatio("#ffffff", bg);
  const blackRatio = getContrastRatio("#000000", bg);
  return whiteRatio >= blackRatio ? "#ffffff" : "#000000";
};

const normalizeOptions = (
  levelOrOptions: WcagTargetLevel | WcagAutoFixOptions,
): {
  targetLevel: WcagTargetLevel;
  targetRatio: number;
  commentMinRatio: number;
  respectLocks: boolean;
  lockedRoles: ReadonlySet<PaletteLockRole>;
} => {
  if (typeof levelOrOptions === "string") {
    const targetRatio = WCAG_TARGET_RATIOS[levelOrOptions];
    return {
      targetLevel: levelOrOptions,
      targetRatio,
      commentMinRatio: targetRatio,
      respectLocks: false,
      lockedRoles: new Set<PaletteLockRole>(),
    };
  }

  const targetLevel = levelOrOptions.level ?? "AA";
  const targetRatio = WCAG_TARGET_RATIOS[targetLevel];
  const commentMinRatio =
    typeof levelOrOptions.commentMinRatio === "number" &&
    Number.isFinite(levelOrOptions.commentMinRatio) &&
    levelOrOptions.commentMinRatio > 1
      ? levelOrOptions.commentMinRatio
      : targetRatio;
  const lockedRoles = new Set<PaletteLockRole>(levelOrOptions.lockedRoles ?? []);
  const respectLocks = levelOrOptions.respectLocks ?? lockedRoles.size > 0;

  return {
    targetLevel,
    targetRatio,
    commentMinRatio,
    respectLocks,
    lockedRoles,
  };
};

/**
 * Pure, immutable WCAG contrast auto-fix for editor foreground and all 10 syntax tokens.
 */
export const autoFixThemeContrast = (
  theme: Theme,
  levelOrOptions: WcagTargetLevel | WcagAutoFixOptions = "AA",
): WcagAutoFixResult => {
  const { targetLevel, targetRatio, commentMinRatio, respectLocks, lockedRoles } =
    normalizeOptions(levelOrOptions);

  const next = cloneTheme(theme);
  const bg = normalizeHex(next.ui.background, "#0b1221");
  const maxAchievableRatio = getMaxContrastRatio(bg);
  const targetAchievable = maxAchievableRatio >= targetRatio;
  const fixes: WcagRoleFix[] = [];
  let fixedCount = 0;
  let unfixableCount = 0;
  let lockedFailingCount = 0;
  let allPass = true;

  // 1. Editor foreground
  const fgBefore = normalizeHex(next.ui.foreground, "#dfe8f5");
  const fgBeforeRatio = getContrastRatio(fgBefore, bg);
  const fgLocked = respectLocks && lockedRoles.has("foreground");
  const fgAfter = fgLocked ? fgBefore : findMinimalContrastHex(fgBefore, bg, targetRatio);
  const fgAfterRatio = fgLocked ? fgBeforeRatio : getContrastRatio(fgAfter, bg);
  const fgChanged = !fgLocked && fgAfter !== fgBefore;
  const fgPasses = fgAfterRatio >= targetRatio;

  if (fgChanged) {
    next.ui.foreground = fgAfter;
    fixedCount += 1;
  }
  if (!fgPasses) {
    allPass = false;
    unfixableCount += 1;
    if (fgLocked) {
      lockedFailingCount += 1;
    }
  }
  fixes.push({
    role: "foreground",
    targetRatio,
    beforeHex: fgBefore,
    afterHex: fgAfter,
    beforeRatio: fgBeforeRatio,
    afterRatio: fgAfterRatio,
    changed: fgChanged,
    locked: fgLocked,
    passes: fgPasses,
    unfixable: !fgPasses,
  });

  // 2. All 10 syntax tokens
  for (const key of tokenKeys) {
    const token = next.tokens[key];
    const roleTarget = key === "comment" ? commentMinRatio : targetRatio;
    const beforeHex = normalizeHex(token.color, fgAfter);
    const beforeRatio = getContrastRatio(beforeHex, bg);
    const tokenLocked = respectLocks && (Boolean(token.locked) || lockedRoles.has(key));

    if (tokenLocked) {
      const passes = beforeRatio >= roleTarget;
      if (!passes) {
        allPass = false;
        unfixableCount += 1;
        lockedFailingCount += 1;
      }
      fixes.push({
        role: key,
        targetRatio: roleTarget,
        beforeHex,
        afterHex: beforeHex,
        beforeRatio,
        afterRatio: beforeRatio,
        changed: false,
        locked: true,
        passes,
        unfixable: !passes,
      });
      continue;
    }

    const afterHex = findMinimalContrastHex(beforeHex, bg, roleTarget);
    const afterRatio = getContrastRatio(afterHex, bg);
    const changed = afterHex !== beforeHex;
    const passes = afterRatio >= roleTarget;

    if (changed) {
      next.tokens[key] = { ...token, color: afterHex };
      fixedCount += 1;
    }
    if (!passes) {
      allPass = false;
      unfixableCount += 1;
    }

    fixes.push({
      role: key,
      targetRatio: roleTarget,
      beforeHex,
      afterHex,
      beforeRatio,
      afterRatio,
      changed,
      locked: false,
      passes,
      unfixable: !passes,
    });
  }

  if (fixedCount > 0) {
    next.meta = { ...next.meta, updatedAt: Date.now() };
  }

  return {
    theme: next,
    targetLevel,
    targetRatio,
    maxAchievableRatio,
    targetAchievable,
    fixes,
    fixedCount,
    unfixableCount,
    lockedFailingCount,
    allPass,
  };
};
