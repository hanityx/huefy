import type { Theme, TokenKey } from "@/shared/model/models";
import { cloneTheme, lockedRolesOf, tokenKeys } from "@/shared/model/models";
import { findMinimalContrastHex, getContrastRatio, normalizeHex } from "@/shared/domain/colorMath";
export { findMinimalContrastHex } from "@/shared/domain/colorMath";

export type WcagTargetLevel = "AA" | "AAA";
export type WcagFixRole = "foreground" | TokenKey;
export type PaletteLockRole = keyof Theme["ui"] | TokenKey;

export type WcagAutoFixOptions = {
  level?: WcagTargetLevel;
  /** Optional contrast floor for comments (defaults to targetRatio: 4.5 for AA, 7.0 for AAA). */
  commentMinRatio?: number;
  /** When true, locked roles (`theme.meta.lockedRoles` and `lockedRoles`) are kept unchanged. */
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
  const threshold =
    ceiling ?? [3, WCAG_TARGET_RATIOS.AA, WCAG_TARGET_RATIOS.AAA].find((value) => ratio < value);
  if (threshold !== undefined && ratio < threshold && Number(rounded) >= threshold) {
    return (Math.floor(ratio * 100) / 100).toFixed(2);
  }
  return rounded;
};

const normalizeOptions = (
  theme: Theme,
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
  const explicit = new Set<PaletteLockRole>(levelOrOptions.lockedRoles ?? []);
  const respectLocks = levelOrOptions.respectLocks ?? explicit.size > 0;
  const lockedRoles = respectLocks
    ? new Set<PaletteLockRole>([...lockedRolesOf(theme), ...explicit])
    : explicit;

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
  const { targetLevel, targetRatio, commentMinRatio, respectLocks, lockedRoles } = normalizeOptions(
    theme,
    levelOrOptions,
  );

  const next = cloneTheme(theme);
  const bg = normalizeHex(next.ui.background, "#0b1221");
  const maxAchievableRatio = getMaxContrastRatio(bg);
  const targetAchievable = maxAchievableRatio >= targetRatio;
  const fixes: WcagRoleFix[] = [];

  // Foreground comes first: its corrected value is the fallback for invalid token colors.
  let fallback = "#dfe8f5";
  for (const role of ["foreground" as const, ...tokenKeys]) {
    const token = role === "foreground" ? undefined : next.tokens[role];
    const minimum = role === "comment" ? commentMinRatio : targetRatio;
    const locked = respectLocks && lockedRoles.has(role);
    const beforeHex = normalizeHex(token ? token.color : next.ui.foreground, fallback);
    const afterHex = locked ? beforeHex : findMinimalContrastHex(beforeHex, bg, minimum);
    const changed = beforeHex !== afterHex;
    const beforeRatio = getContrastRatio(beforeHex, bg);
    const afterRatio = changed ? getContrastRatio(afterHex, bg) : beforeRatio;
    const passes = afterRatio >= minimum;

    if (!token) {
      fallback = afterHex;
      if (changed) next.ui.foreground = afterHex;
    } else if (changed) {
      token.color = afterHex;
    }
    fixes.push({
      role,
      targetRatio: minimum,
      beforeHex,
      afterHex,
      beforeRatio,
      afterRatio,
      changed,
      locked,
      passes,
      unfixable: !passes,
    });
  }

  const fixedCount = fixes.filter((fix) => fix.changed).length;
  const unfixable = fixes.filter((fix) => !fix.passes);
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
    unfixableCount: unfixable.length,
    lockedFailingCount: unfixable.filter((fix) => fix.locked).length,
    allPass: unfixable.length === 0,
  };
};
