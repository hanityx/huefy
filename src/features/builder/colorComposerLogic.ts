import { polarFromPoint, wheelLightness, type WheelPoint } from "./colorComposerGeometry";
import { recipeToPalette, type RecipeRole } from "@/shared/domain/themeRecipe";
import { clampHue, getContrastRatio, hexToOklch, oklchToHex } from "@/shared/domain/colorEngine";
import { SURFACE_DEFAULTS } from "@/shared/model/surfaceDefaults";
import {
  fitSrgbChroma,
  getRelativeLuminance,
  oklchToGamutHex,
  type OklchColor,
} from "@/shared/domain/colorMath";
import type { ComposerPalette } from "@/shared/domain/composerPalette";
import { tokenMessageKey, type MessageKey } from "@/shared/model/i18n";
import type { ThemeAppearance } from "@/shared/model/models";

export const getQuickSwatches = (swatches: string[]) => [
  swatches[0],
  swatches[1] ?? swatches[0],
  swatches[2] ?? swatches[0],
  swatches[3] ?? swatches[1] ?? swatches[0],
];

export const wcagContrast = getContrastRatio;

export type WcagMilestone = "AAA" | "AA" | "Large" | "Fail";

export const getWcagMilestone = (ratio: number): WcagMilestone => {
  if (ratio >= 7) return "AAA";
  if (ratio >= 4.5) return "AA";
  if (ratio >= 3) return "Large";
  return "Fail";
};

export const inferAppearanceFromPalette = (palette: ComposerPalette): ThemeAppearance =>
  getRelativeLuminance(palette.background) > 0.4 ? "light" : "dark";

export const palettesEqual = (left: ComposerPalette, right: ComposerPalette) =>
  (Object.keys(left) as Array<keyof ComposerPalette>).every(
    (key) => left[key].toLowerCase() === right[key].toLowerCase(),
  );

export const getColorChips = (
  palette: ComposerPalette,
  t: (key: MessageKey, params?: Record<string, string | number>) => string,
): Array<{ key: RecipeRole; label: string; color: string }> => [
  { key: "background", label: t("quick.background"), color: palette.background },
  { key: "foreground", label: t("quick.foreground"), color: palette.foreground },
  { key: "selection", label: t("uiBase.selection"), color: palette.selection },
  { key: "activeLine", label: t("uiBase.activeLine"), color: palette.activeLine },
  { key: "keyword", label: t(tokenMessageKey("keyword")), color: palette.keyword },
  { key: "function", label: t(tokenMessageKey("function")), color: palette.function },
  { key: "string", label: t(tokenMessageKey("string")), color: palette.string },
  { key: "number", label: t(tokenMessageKey("number")), color: palette.number },
  { key: "comment", label: t(tokenMessageKey("comment")), color: palette.comment },
  { key: "type", label: t(tokenMessageKey("type")), color: palette.type },
  { key: "variable", label: t(tokenMessageKey("variable")), color: palette.variable },
  { key: "operator", label: t(tokenMessageKey("operator")), color: palette.operator },
  { key: "property", label: t(tokenMessageKey("property")), color: palette.property },
  { key: "error", label: t(tokenMessageKey("error")), color: palette.error },
];

export function hueToComposerPoint(hue: number, radius = 0.7) {
  const normalized = ((hue % 360) + 360) % 360;
  const r = Math.max(0, Math.min(1, radius)) * 50;
  const radians = (normalized * Math.PI) / 180;
  return {
    x: Number((50 + Math.sin(radians) * r).toFixed(2)),
    y: Number((50 - Math.cos(radians) * r).toFixed(2)),
  };
}

/**
 * Single source of truth for mapping any active role hex color to its true
 * OKLCH spherical coordinates on the Hue Orb (0deg top, clockwise).
 */
const ORB_FALLBACK_OKLCH: OklchColor = { l: 0.72, c: 0.12, h: 260 };

export function hexToOrbPoint(hex: string, hueOverride?: number, gamutLightness?: number) {
  const { l, c, h } = hexToOklch(hex, ORB_FALLBACK_OKLCH);
  // Keep the requested hue across repeated steps, especially near neutral.
  const hue = clampHue(hueOverride ?? h);
  const maxChroma = Math.max(c, fitSrgbChroma(gamutLightness ?? l, hue));
  const radius = maxChroma > 0 ? c / maxChroma : 0;
  return { ...hueToComposerPoint(hue, radius), hue, lightness: l, chroma: c, radius, maxChroma };
}

export type RoleWheelEdit = {
  role: RecipeRole;
  hex: string;
  oklch: OklchColor;
  // Retain the field through a gesture and subsequent picks. A slider or HEX
  // change starts a new slice; an off-center tint must not move its own origin.
  pole?: { center: 0 | 1; radius: number };
};

export function roleOrbPoint(hex: string, edit: RoleWheelEdit | null) {
  const orb = hexToOrbPoint(hex, edit?.oklch.h, edit?.oklch.l);
  if (!edit?.pole) return orb;
  const { radius } = edit.pole;
  return { ...orb, ...hueToComposerPoint(orb.hue, radius), radius };
}

export type RoleWheelStep =
  | { kind: "hue"; deltaDegrees: number }
  | { kind: "radius"; deltaRadius: number }
  | { kind: "wheel"; point: WheelPoint }
  | { kind: "lightness"; value: number; anchor?: OklchColor }
  | { kind: "chroma"; value: number };
export type RoleWheelStepResult =
  { status: "locked" } | { status: "changed" | "unchanged"; hex: string; edit: RoleWheelEdit };

const sameHex = (left: string, right: string) => left.toUpperCase() === right.toUpperCase();

export const resolveRoleWheelEdit = (
  role: RecipeRole,
  hex: string,
  edit: RoleWheelEdit | null,
): RoleWheelEdit | null => (edit && edit.role === role && sameHex(edit.hex, hex) ? edit : null);

function nextRoleColor(
  current: OklchColor,
  step: RoleWheelStep,
  pole?: RoleWheelEdit["pole"],
): Pick<RoleWheelEdit, "oklch" | "pole"> {
  const { l, c, h } = current;
  if (step.kind === "lightness") {
    // Keep the color from pointer-down when a drag crosses black or white.
    return { oklch: { ...(step.anchor ?? current), l: step.value } };
  }
  if (step.kind === "chroma") return { oklch: { l, h, c: step.value } };

  const center = pole?.center ?? l;
  const atPole = center === 0 || center === 1;
  let hue = h;
  let radius = pole?.radius ?? 0;
  if (step.kind === "wheel") {
    const point = polarFromPoint(step.point.x, step.point.y);
    // A physical pointer can miss the exact neutral center by a fraction of a pixel.
    radius = atPole && point.radius < 0.02 ? 0 : point.radius;
    if (radius >= 0.005) hue = point.angle;
  } else if (step.kind === "hue") {
    hue = clampHue(h + step.deltaDegrees);
    if (!atPole) return { oklch: { l, c, h: hue } };
  } else {
    if (!atPole) return { oklch: { l, h, c: Math.max(0, c + step.deltaRadius * 0.22) } };
    radius = clampUnit(radius + step.deltaRadius, 0, 1);
  }
  const chroma = radius * fitSrgbChroma(wheelLightness(center, 1), hue);
  return {
    oklch: { l: wheelLightness(center, radius), c: chroma, h: hue },
    pole: atPole ? { center, radius } : undefined,
  };
}

export function stepRoleWheel(
  role: RecipeRole,
  hex: string,
  locked: boolean,
  edit: RoleWheelEdit | null,
  step: RoleWheelStep,
): RoleWheelStepResult {
  if (locked) return { status: "locked" };
  const active = resolveRoleWheelEdit(role, hex, edit);
  const current = active?.oklch ?? hexToOklch(hex, ORB_FALLBACK_OKLCH);
  const { oklch: next, pole } = nextRoleColor(current, step, active?.pole);
  // Only neutral black and white exist at the endpoints. Gamut tolerance
  // alone can otherwise leave a tinted channel (e.g. #000001 at L = 0).
  if (next.l === 0 || next.l === 1) next.c = 0;
  const nextHex = oklchToGamutHex(next).toUpperCase();
  // Do not accumulate invisible chroma above the gamut: the very next
  // ArrowDown should change the color. Ignore ordinary 8-bit rounding.
  const reached = hexToOklch(nextHex).c;
  if (step.kind !== "hue" && reached < next.c - 0.004) next.c = reached;
  return {
    status: sameHex(nextHex, hex) ? "unchanged" : "changed",
    hex: nextHex,
    edit: { role, hex: nextHex, oklch: next, pole },
  };
}

export const moodFromRadius = (radius: number): "safe" | "bold" =>
  radius > 0.55 ? "bold" : "safe";

export const SEED_STRIDE = 0x9e3779b1;
export const DECK_HUE_FAN = [0, -22, 14, -11, 24, -30];

const clampUnit = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const fitLightContrast = (
  targetL: number,
  chroma: number,
  hue: number,
  bg: string,
  minContrast: number,
) => {
  const initial = oklchToHex({ l: targetL, c: chroma, h: hue });
  if (getContrastRatio(initial, bg) >= minContrast) {
    return initial;
  }
  let lo = 0.24;
  let hi = targetL;
  let best = oklchToHex({ l: lo, c: chroma, h: hue });
  for (let step = 0; step < 14; step += 1) {
    const mid = (lo + hi) / 2;
    const candidate = oklchToHex({ l: mid, c: chroma, h: hue });
    if (getContrastRatio(candidate, bg) >= minContrast) {
      best = candidate;
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return best;
};

const liftLightSyntaxPalette = (
  palette: ComposerPalette,
  mood: "safe" | "bold",
): ComposerPalette => {
  const bg = palette.background;
  const isBold = mood === "bold";

  const liftCore = (
    hex: string,
    lMin: number,
    lMax: number,
    cMin: number,
    cMax: number,
    minContrast: number,
  ) => {
    const oklch = hexToOklch(hex, { l: 0.46, c: 0.14, h: 240 });
    const l = clampUnit(lMin + (oklch.l - 0.14) * 0.28, lMin, lMax);
    const c = clampUnit(Math.max(oklch.c * (isBold ? 1.55 : 1.35), cMin), cMin, cMax);
    return fitLightContrast(l, c, oklch.h, bg, minContrast);
  };

  const liftNeutral = (
    hex: string,
    lMin: number,
    lMax: number,
    cMin: number,
    cMax: number,
    minContrast: number,
  ) => {
    const oklch = hexToOklch(hex, { l: 0.42, c: 0.02, h: 250 });
    const l = clampUnit(lMin + (oklch.l - 0.14) * 0.2, lMin, lMax);
    const c = clampUnit(oklch.c, cMin, cMax);
    return fitLightContrast(l, c, oklch.h, bg, minContrast);
  };

  return {
    ...palette,
    keyword: liftCore(palette.keyword, 0.45, 0.51, isBold ? 0.15 : 0.13, isBold ? 0.19 : 0.16, 4.7),
    function: liftCore(
      palette.function,
      0.45,
      0.51,
      isBold ? 0.14 : 0.12,
      isBold ? 0.18 : 0.16,
      4.7,
    ),
    string: liftCore(palette.string, 0.44, 0.5, isBold ? 0.14 : 0.12, isBold ? 0.17 : 0.15, 4.6),
    number: liftCore(palette.number, 0.45, 0.51, isBold ? 0.15 : 0.13, isBold ? 0.19 : 0.16, 4.7),
    type: liftCore(palette.type, 0.44, 0.5, isBold ? 0.14 : 0.12, isBold ? 0.18 : 0.16, 4.7),
    error: liftCore(palette.error, 0.46, 0.5, isBold ? 0.16 : 0.14, isBold ? 0.19 : 0.17, 4.8),
    comment: liftNeutral(palette.comment, 0.5, 0.54, 0.008, 0.032, 3.6),
    variable: liftNeutral(palette.variable, 0.24, 0.3, 0.01, 0.035, 10.0),
    operator: liftNeutral(palette.operator, 0.38, 0.44, 0.01, 0.04, 5.5),
    property: liftNeutral(palette.property, 0.35, 0.42, 0.04, 0.09, 6.5),
  };
};

export const generateComposerPalette = (
  hue: number,
  mood: "safe" | "bold",
  seed: number,
  targetAppearance: ThemeAppearance,
  surface: "default" | "harmonized" = "default",
) => {
  const generated = recipeToPalette({ schema: 1, hue, mood, seed, appearance: targetAppearance });
  // Cards and the appearance switch start from neutral surfaces. The All wheel
  // steers the editor surface as well as the syntax, before fitting contrast.
  const palette =
    surface === "harmonized" ? generated : { ...generated, ...SURFACE_DEFAULTS[targetAppearance] };
  return targetAppearance === "light" ? liftLightSyntaxPalette(palette, mood) : palette;
};

export const getCandidateDisplayName = (hue: number, appearance: ThemeAppearance): string => {
  const h = ((hue % 360) + 360) % 360;
  if (h < 22 || h >= 342) return "Rose";
  if (h < 48) return "Ember";
  if (h < 84) return "Amber";
  if (h < 132) return "Moss";
  if (h < 178) return "Mint";
  if (h < 224) return "Glacier";
  if (h < 274) return appearance === "light" ? "Mineral" : "Ice";
  if (h < 315) return "Violet";
  return "Plum";
};
