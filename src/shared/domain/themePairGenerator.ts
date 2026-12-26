import type { Theme, ThemeAppearance, TokenKey } from "@/shared/model/models";
import { cloneTheme, lockedRolesOf, tokenKeys } from "@/shared/model/models";
import {
  clampHue,
  hexToOklch,
  isDarkColor,
  normalizeHex,
  oklchToHex,
} from "@/shared/domain/colorMath";
import {
  autoFixThemeContrast,
  findMinimalContrastHex,
  type PaletteLockRole,
} from "@/shared/domain/wcagAutoFix";

export type GeneratePairedThemeOptions = {
  /** When true, locked roles (`theme.meta.lockedRoles` and `lockedRoles`) are kept unchanged. Defaults to true. */
  respectLocks?: boolean;
  /** Explicitly locked roles (for example from ColorComposer), covering UI and syntax roles. */
  lockedRoles?: Iterable<PaletteLockRole>;
};

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export const detectThemeAppearance = (theme: Theme): ThemeAppearance => {
  const hint = theme.appearanceHint;
  if (hint && hint.background === theme.ui.background.toLowerCase()) return hint.mode;
  return isDarkColor(theme.ui.background) ? "dark" : "light";
};

const buildPairedName = (name: string, target: ThemeAppearance): string => {
  const trimmed = name.trim() || "Huefy";
  const stripped = trimmed.replace(/\s+(dark|light)$/i, "").trim() || trimmed;
  return `${stripped} ${target === "light" ? "Light" : "Dark"}`;
};

const adaptSurfaceToLight = (ui: Theme["ui"]): Theme["ui"] => {
  const bg = hexToOklch(ui.background, { l: 0.16, c: 0.03, h: 240 });
  const fg = hexToOklch(ui.foreground, { l: 0.9, c: 0.02, h: bg.h });
  const sel = hexToOklch(ui.selection, { l: 0.34, c: 0.06, h: bg.h });
  const active = hexToOklch(ui.activeLine, { l: 0.22, c: 0.03, h: bg.h });

  const nextBgL = clamp(1.03 - bg.l * 0.32, 0.955, 0.985);
  const nextBgC = bg.c < 0.005 ? bg.c : clamp(bg.c * 0.38, 0.004, 0.018);
  const background = oklchToHex({ l: nextBgL, c: nextBgC, h: bg.h });

  const rawFg = oklchToHex({
    l: clamp(1.06 - fg.l, 0.17, 0.27),
    c: Math.min(fg.c, 0.028),
    h: fg.h,
  });
  const foreground = findMinimalContrastHex(rawFg, background, 7.0);

  const activeLine = oklchToHex({
    l: clamp(nextBgL - 0.034, 0.9, 0.955),
    c: clamp(Math.max(nextBgC + 0.006, active.c * 0.45), 0.004, 0.024),
    h: active.c >= 0.006 ? active.h : bg.h,
  });

  const selection = oklchToHex({
    l: clamp(nextBgL - 0.105, 0.82, 0.9),
    c: clamp(sel.c * 0.72, 0.032, 0.085),
    h: sel.c >= 0.01 ? sel.h : bg.h,
  });

  return {
    background,
    foreground,
    selection,
    activeLine,
  };
};

const adaptSurfaceToDark = (ui: Theme["ui"]): Theme["ui"] => {
  const bg = hexToOklch(ui.background, { l: 0.97, c: 0.01, h: 240 });
  const fg = hexToOklch(ui.foreground, { l: 0.22, c: 0.02, h: bg.h });
  const sel = hexToOklch(ui.selection, { l: 0.86, c: 0.05, h: bg.h });
  const active = hexToOklch(ui.activeLine, { l: 0.93, c: 0.015, h: bg.h });

  const nextBgL = clamp(0.155 + (0.985 - bg.l) * 0.38, 0.145, 0.22);
  const nextBgC = bg.c < 0.004 ? bg.c : clamp(bg.c * 1.45, 0.01, 0.036);
  const background = oklchToHex({ l: nextBgL, c: nextBgC, h: bg.h });

  const rawFg = oklchToHex({
    l: clamp(1.08 - fg.l, 0.87, 0.94),
    c: Math.min(fg.c, 0.026),
    h: fg.h,
  });
  const foreground = findMinimalContrastHex(rawFg, background, 7.0);

  const activeLine = oklchToHex({
    l: clamp(nextBgL + 0.055, 0.2, 0.29),
    c: clamp(Math.max(nextBgC + 0.008, active.c * 1.3), 0.008, 0.044),
    h: active.c >= 0.006 ? active.h : bg.h,
  });

  const selection = oklchToHex({
    l: clamp(nextBgL + 0.145, 0.28, 0.4),
    c: clamp(sel.c * 0.95, 0.042, 0.1),
    h: sel.c >= 0.01 ? sel.h : bg.h,
  });

  return {
    background,
    foreground,
    selection,
    activeLine,
  };
};

const isYellowGreenHue = (hue: number) => {
  const h = clampHue(hue);
  return h >= 60 && h <= 155;
};

const adaptTokenToLight = (hex: string, key: TokenKey): string => {
  const { l, c, h } = hexToOklch(hex, { l: 0.76, c: 0.1, h: 220 });
  const isNeutral = c < 0.024;

  let nextL: number;
  let nextC: number;

  if (key === "comment") {
    nextL = clamp(0.51 - (l - 0.55) * 0.18, 0.44, 0.53);
    nextC = Math.min(c, 0.045);
  } else if (key === "variable" || key === "operator") {
    nextL = clamp(1.1 - l * 0.92, 0.24, 0.4);
    nextC = isNeutral ? c * 0.9 : clamp(c * 1.05, 0.03, 0.15);
  } else {
    nextL = clamp(1.08 - l * 0.84, 0.34, 0.52);
    if (isYellowGreenHue(h)) {
      nextL = Math.min(nextL, 0.45);
    }
    nextC = isNeutral ? c * 0.9 : clamp(c * 1.08, 0.085, isYellowGreenHue(h) ? 0.155 : 0.2);
  }

  return oklchToHex({ l: nextL, c: nextC, h });
};

const adaptTokenToDark = (hex: string, key: TokenKey): string => {
  const { l, c, h } = hexToOklch(hex, { l: 0.42, c: 0.11, h: 220 });
  const isNeutral = c < 0.024;

  let nextL: number;
  let nextC: number;

  if (key === "comment") {
    nextL = clamp(0.62 + (0.48 - l) * 0.18, 0.58, 0.68);
    nextC = Math.min(c, 0.05);
  } else if (key === "variable" || key === "operator") {
    nextL = clamp(1.08 - l * 0.72, 0.8, 0.91);
    nextC = isNeutral ? c * 0.9 : clamp(c * 0.88, 0.025, 0.13);
  } else {
    nextL = clamp(1.12 - l * 0.82, 0.72, 0.86);
    nextC = isNeutral ? c * 0.9 : clamp(c * 0.92, 0.075, 0.185);
  }

  return oklchToHex({ l: nextL, c: nextC, h });
};

/**
 * Generates a paired opposite-appearance theme (Dark -> Light or Light -> Dark)
 * preserving OKLCH hue relationships and enforcing WCAG AA contrast out of the box.
 */
export const generatePairedTheme = (
  theme: Theme,
  targetAppearance?: ThemeAppearance,
  options?: GeneratePairedThemeOptions,
): Theme => {
  const sourceAppearance = detectThemeAppearance(theme);
  const resolvedTarget: ThemeAppearance =
    targetAppearance ?? (sourceAppearance === "dark" ? "light" : "dark");
  const respectLocks = options?.respectLocks ?? true;
  const lockedRoles = new Set<PaletteLockRole>([
    ...lockedRolesOf(theme),
    ...(options?.lockedRoles ?? []),
  ]);
  const isUiLocked = (role: keyof Theme["ui"]) => respectLocks && lockedRoles.has(role);
  const isTokenLocked = (key: TokenKey) => respectLocks && lockedRoles.has(key);

  const next = cloneTheme(theme);
  next.name = isUiLocked("background") ? theme.name : buildPairedName(theme.name, resolvedTarget);

  if (resolvedTarget === sourceAppearance) {
    // Same appearance explicitly requested: preserve palette and ensure AA readiness.
    const verified = autoFixThemeContrast(next, {
      level: "AA",
      respectLocks,
      lockedRoles,
    });
    verified.theme.name = theme.name;
    return verified.theme;
  }

  const adaptedUi =
    resolvedTarget === "light" ? adaptSurfaceToLight(theme.ui) : adaptSurfaceToDark(theme.ui);
  next.ui = {
    background: isUiLocked("background") ? theme.ui.background : adaptedUi.background,
    foreground: isUiLocked("foreground") ? theme.ui.foreground : adaptedUi.foreground,
    selection: isUiLocked("selection") ? theme.ui.selection : adaptedUi.selection,
    activeLine: isUiLocked("activeLine") ? theme.ui.activeLine : adaptedUi.activeLine,
  };

  for (const key of tokenKeys) {
    if (isTokenLocked(key)) {
      next.tokens[key] = { ...theme.tokens[key] };
      continue;
    }
    const sourceHex = normalizeHex(theme.tokens[key].color, theme.ui.foreground);
    const adapted =
      resolvedTarget === "light"
        ? adaptTokenToLight(sourceHex, key)
        : adaptTokenToDark(sourceHex, key);
    next.tokens[key] = {
      ...theme.tokens[key],
      color: adapted,
    };
  }

  const contrasted = autoFixThemeContrast(next, {
    level: "AA",
    respectLocks,
    lockedRoles,
  });
  // Keep editor foreground at AAA contrast (>= 7:1) against the resulting canvas when unlocked.
  if (!isUiLocked("foreground")) {
    contrasted.theme.ui.foreground = findMinimalContrastHex(
      contrasted.theme.ui.foreground,
      contrasted.theme.ui.background,
      7.0,
    );
  }
  contrasted.theme.meta = { ...contrasted.theme.meta, updatedAt: Date.now() };
  return contrasted.theme;
};
