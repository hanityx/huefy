/**
 * ANSI 16-color palette derivation from Theme.
 *
 * Maps editor theme tokens → standard ANSI terminal colors with:
 * - Semantic hue fidelity (red/green/yellow/blue/magenta/cyan stay recognizable)
 * - Dark & Light appearance branching (bright variants punchier/deeper on Light, never washed out)
 * - WCAG contrast floors (>= 4.5:1 for ANSI 1–6 & 9–14, >= 3.0:1 for brightBlack)
 *   so Huefy preview matches VS Code integrated terminal (`minimumContrastRatio: 4.5`),
 *   Ghostty, cmux, iTerm2, Alacritty, kitty, and Windows Terminal.
 *
 * This module is PURE — no side effects, no DOM access.
 *
 * @see docs/ARCHITECTURE.md for target mapping notes.
 */
import {
  adjustOklch,
  clampHue,
  hexToOklch,
  normalizeHex,
  oklchToGamutHex,
  type OklchColor,
} from "@/shared/domain/colorMath";
import { findMinimalContrastHex } from "@/shared/domain/wcagAutoFix";
import { mutedForeground, type Theme, type TokenKey } from "@/shared/model/models";

/**
 * Standard ANSI 16-color indices.
 *
 * 0–7: Normal colors (Black, Red, Green, Yellow, Blue, Magenta, Cyan, White)
 * 8–15: Bright variants of the above
 */
export type AnsiPalette = {
  /** 0  Black        — darkened surface (dark) / deep ink (light) */
  black: string;
  /** 1  Red          — semantic red harmonized with theme */
  red: string;
  /** 2  Green        — semantic green harmonized with theme */
  green: string;
  /** 3  Yellow       — semantic yellow/amber harmonized with theme */
  yellow: string;
  /** 4  Blue         — semantic blue harmonized with theme */
  blue: string;
  /** 5  Magenta      — semantic magenta/purple harmonized with theme */
  magenta: string;
  /** 6  Cyan         — semantic cyan/teal harmonized with theme */
  cyan: string;
  /** 7  White        — foreground (dark) / subtle light surface tint (light) */
  white: string;
  /** 8  Bright Black — muted comment color (>= 3.0:1) */
  brightBlack: string;
  /** 9  Bright Red   — brighter (dark) / deeper & punchier (light) */
  brightRed: string;
  /** 10 Bright Green — brighter (dark) / deeper & punchier (light) */
  brightGreen: string;
  /** 11 Bright Yellow — brighter (dark) / deeper & punchier (light) */
  brightYellow: string;
  /** 12 Bright Blue  — brighter (dark) / deeper & punchier (light) */
  brightBlue: string;
  /** 13 Bright Magenta — brighter (dark) / deeper & punchier (light) */
  brightMagenta: string;
  /** 14 Bright Cyan  — brighter (dark) / deeper & punchier (light) */
  brightCyan: string;
  /** 15 Bright White — lifted foreground (dark) / crisp secondary ink (light) */
  brightWhite: string;
  /** Terminal background */
  background: string;
  /** Terminal foreground (cursor text) */
  foreground: string;
  /** Cursor color */
  cursor: string;
};

export const ANSI_CHROMATIC_MIN_CONTRAST = 4.5;
export const ANSI_MUTED_MIN_CONTRAST = 3.0;

type ChromaticSlot = "red" | "green" | "yellow" | "blue" | "magenta" | "cyan";

type HueSlotSpec = {
  targetHue: number;
  minHue: number;
  maxHue: number;
  preferredRoles: readonly TokenKey[];
  darkLOffset: number;
  lightLMax: number;
  chromaScale: number;
  lightMinChroma: number;
};

const CHROMATIC_TOKEN_KEYS: readonly TokenKey[] = [
  "error",
  "string",
  "function",
  "keyword",
  "type",
  "property",
  "number",
  "operator",
  "variable",
];

const HUE_SLOTS: Readonly<Record<ChromaticSlot, HueSlotSpec>> = {
  red: {
    targetHue: 22,
    minHue: 352,
    maxHue: 44,
    preferredRoles: ["error", "keyword", "operator"],
    darkLOffset: -0.01,
    lightLMax: 0.54,
    chromaScale: 1.05,
    lightMinChroma: 0.15,
  },
  yellow: {
    targetHue: 84,
    minHue: 55,
    maxHue: 112,
    preferredRoles: ["function", "type", "number", "string"],
    darkLOffset: 0.06,
    lightLMax: 0.58,
    chromaScale: 0.94,
    lightMinChroma: 0.13,
  },
  green: {
    targetHue: 148,
    minHue: 118,
    maxHue: 174,
    preferredRoles: ["string", "number", "function"],
    darkLOffset: 0.02,
    lightLMax: 0.54,
    chromaScale: 1.0,
    lightMinChroma: 0.13,
  },
  cyan: {
    targetHue: 196,
    minHue: 175,
    maxHue: 224,
    preferredRoles: ["property", "type", "function", "string"],
    darkLOffset: 0.02,
    lightLMax: 0.54,
    chromaScale: 0.96,
    lightMinChroma: 0.12,
  },
  blue: {
    targetHue: 248,
    minHue: 225,
    maxHue: 278,
    preferredRoles: ["keyword", "function", "property", "type"],
    darkLOffset: -0.01,
    lightLMax: 0.52,
    chromaScale: 1.04,
    lightMinChroma: 0.15,
  },
  magenta: {
    targetHue: 318,
    minHue: 282,
    maxHue: 350,
    preferredRoles: ["type", "keyword", "number", "error"],
    darkLOffset: 0,
    lightLMax: 0.52,
    chromaScale: 1.02,
    lightMinChroma: 0.15,
  },
};

const MIN_TOKEN_CHROMA = 0.045;
const DARKEN_BG_DELTA = -0.04;
const DARK_BRIGHT_L_DELTA = 0.095;
const DARK_BRIGHT_C_DELTA = 0.016;
const LIGHT_BRIGHT_L_DELTA = -0.075;
const LIGHT_BRIGHT_C_DELTA = 0.024;
const DARK_BRIGHT_FG_DELTA = 0.07;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const hueDistance = (a: number, b: number): number => {
  const diff = Math.abs(clampHue(a) - clampHue(b));
  return diff > 180 ? 360 - diff : diff;
};

const isHueInRange = (hue: number, minHue: number, maxHue: number): boolean => {
  const h = clampHue(hue);
  if (minHue <= maxHue) {
    return h >= minHue && h <= maxHue;
  }
  // Wrap-around window (e.g. red: 352..360 U 0..44)
  return h >= minHue || h <= maxHue;
};

const median = (values: number[], fallback: number): number => {
  if (values.length === 0) return fallback;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

type TokenSample = {
  key: TokenKey;
  hex: string;
  oklch: OklchColor;
};

const extractTokenSamples = (theme: Theme): TokenSample[] =>
  CHROMATIC_TOKEN_KEYS.map((key) => {
    const hex = normalizeHex(theme.tokens[key].color, theme.ui.foreground);
    return {
      key,
      hex,
      oklch: hexToOklch(hex, { l: 0.7, c: 0.08, h: 220 }),
    };
  });

const computeThemeVibe = (samples: TokenSample[], isDark: boolean) => {
  const chromatic = samples.filter((sample) => sample.oklch.c >= MIN_TOKEN_CHROMA);
  const baseC = clamp(
    median(
      chromatic.map((sample) => sample.oklch.c),
      isDark ? 0.135 : 0.15,
    ),
    isDark ? 0.095 : 0.11,
    isDark ? 0.19 : 0.21,
  );
  const baseL = isDark
    ? clamp(
        median(
          chromatic.map((sample) => sample.oklch.l),
          0.74,
        ),
        0.67,
        0.8,
      )
    : clamp(
        median(
          chromatic.map((sample) => sample.oklch.l),
          0.52,
        ),
        0.4,
        0.58,
      );

  return { baseL, baseC };
};

const pickSlotBaseHex = (
  slot: ChromaticSlot,
  samples: TokenSample[],
  vibe: { baseL: number; baseC: number },
  isDark: boolean,
): string => {
  const spec = HUE_SLOTS[slot];
  const byKey = new Map(samples.map((sample) => [sample.key, sample]));

  // 1. Prefer the theme's own semantic token if its hue naturally belongs to this ANSI family.
  for (const role of spec.preferredRoles) {
    const sample = byKey.get(role);
    if (
      sample &&
      sample.oklch.c >= MIN_TOKEN_CHROMA &&
      isHueInRange(sample.oklch.h, spec.minHue, spec.maxHue)
    ) {
      return sample.hex;
    }
  }

  // 2. Otherwise reuse any other chromatic token whose hue naturally falls in this ANSI family.
  let bestSample: TokenSample | null = null;
  let bestDist = Infinity;
  for (const sample of samples) {
    if (sample.oklch.c < MIN_TOKEN_CHROMA) continue;
    if (!isHueInRange(sample.oklch.h, spec.minHue, spec.maxHue)) continue;
    const dist = hueDistance(sample.oklch.h, spec.targetHue);
    if (dist < bestDist) {
      bestDist = dist;
      bestSample = sample;
    }
  }
  if (bestSample) {
    return bestSample.hex;
  }

  // 3. Synthesize a harmonized OKLCH color matching the theme's lightness & chroma signature.
  const synthL = isDark
    ? clamp(vibe.baseL + spec.darkLOffset, 0.66, 0.86)
    : clamp(Math.min(vibe.baseL, spec.lightLMax), 0.38, spec.lightLMax);
  const synthC = isDark
    ? clamp(vibe.baseC * spec.chromaScale, 0.095, 0.21)
    : clamp(Math.max(vibe.baseC * spec.chromaScale, spec.lightMinChroma), 0.11, 0.22);

  return oklchToGamutHex({ l: synthL, c: synthC, h: spec.targetHue });
};

const deriveBrightVariant = (normalHex: string, bg: string, isDark: boolean): string => {
  const normal = hexToOklch(normalHex, { l: isDark ? 0.74 : 0.48, c: 0.13, h: 220 });

  let brightCandidate: string;
  if (isDark) {
    // Dark theme: lift lightness & slightly punch chroma while preserving exact hue in sRGB gamut.
    const nextL =
      normal.l >= 0.88
        ? clamp(normal.l + 0.04, 0, 0.96)
        : clamp(normal.l + DARK_BRIGHT_L_DELTA, 0, 0.94);
    const nextC = clamp(normal.c + DARK_BRIGHT_C_DELTA, 0.05, 0.26);
    brightCandidate = oklchToGamutHex({ l: nextL, c: nextC, h: normal.h });
  } else {
    // Light theme: deepen lightness & boost chroma so bright variants feel punchier, never washed out.
    const nextL = clamp(normal.l + LIGHT_BRIGHT_L_DELTA, 0.18, 0.75);
    const nextC = clamp(normal.c + LIGHT_BRIGHT_C_DELTA, 0.06, 0.28);
    brightCandidate = oklchToGamutHex({ l: nextL, c: nextC, h: normal.h });
  }

  let brightHex = findMinimalContrastHex(brightCandidate, bg, ANSI_CHROMATIC_MIN_CONTRAST);

  // Guarantee bright stays visibly distinct from normal even near sRGB gamut boundaries.
  if (brightHex === normalHex) {
    const fallbackL = isDark ? clamp(normal.l + 0.05, 0, 0.98) : clamp(normal.l - 0.05, 0.12, 0.72);
    const fallbackC = isDark
      ? clamp(normal.c - 0.03, 0.03, 0.24)
      : clamp(normal.c + 0.03, 0.06, 0.28);
    brightHex = findMinimalContrastHex(
      oklchToGamutHex({ l: fallbackL, c: fallbackC, h: normal.h }),
      bg,
      ANSI_CHROMATIC_MIN_CONTRAST,
    );
  }

  return brightHex;
};

const deriveChromaticPair = (
  slot: ChromaticSlot,
  samples: TokenSample[],
  vibe: { baseL: number; baseC: number },
  bg: string,
  isDark: boolean,
): { normal: string; bright: string } => {
  const baseHex = pickSlotBaseHex(slot, samples, vibe, isDark);
  const normal = findMinimalContrastHex(baseHex, bg, ANSI_CHROMATIC_MIN_CONTRAST);
  const bright = deriveBrightVariant(normal, bg, isDark);
  return { normal, bright };
};

/**
 * Derive a full ANSI 16-color palette from a Huefy Theme.
 *
 * Mapping strategy:
 * - Semantic ANSI slots (red/green/yellow/blue/magenta/cyan) reuse matching theme tokens
 *   when their hue naturally fits the slot, or harmonize a semantic OKLCH hue to the theme's vibe.
 * - Dark themes brighten bright variants (+L); Light themes deepen & saturate bright variants (-L, +C)
 *   so light terminals never wash out into white.
 * - All chromatic ANSI colors (1–6, 9–14) meet >= 4.5:1 contrast against background;
 *   brightBlack meets >= 3.0:1.
 */
export const deriveAnsiPalette = (theme: Theme): AnsiPalette => {
  const { ui } = theme;
  const bg = normalizeHex(ui.background, "#121418");
  const fg = normalizeHex(ui.foreground, "#dde1e7");
  // Keep the original OKLCH split for palette synthesis, independent of host appearance.
  const isDark = hexToOklch(bg).l < 0.5;

  const samples = extractTokenSamples(theme);
  const vibe = computeThemeVibe(samples, isDark);

  const red = deriveChromaticPair("red", samples, vibe, bg, isDark);
  const green = deriveChromaticPair("green", samples, vibe, bg, isDark);
  const yellow = deriveChromaticPair("yellow", samples, vibe, bg, isDark);
  const blue = deriveChromaticPair("blue", samples, vibe, bg, isDark);
  const magenta = deriveChromaticPair("magenta", samples, vibe, bg, isDark);
  const cyan = deriveChromaticPair("cyan", samples, vibe, bg, isDark);

  const muted = normalizeHex(mutedForeground(theme), fg);
  const brightBlack = findMinimalContrastHex(muted, bg, ANSI_MUTED_MIN_CONTRAST);

  // Neutral ANSI slots follow dark vs light terminal conventions.
  const black = isDark
    ? normalizeHex(adjustOklch(bg, { dl: DARKEN_BG_DELTA }), "#0b0d10")
    : findMinimalContrastHex(
        normalizeHex(adjustOklch(fg, { dl: -0.04 }), "#181a1f"),
        bg,
        ANSI_CHROMATIC_MIN_CONTRAST,
      );

  const white = isDark ? fg : normalizeHex(adjustOklch(bg, { dl: -0.08 }), "#e2e5eb");

  const brightWhite = isDark
    ? findMinimalContrastHex(
        normalizeHex(adjustOklch(fg, { dl: DARK_BRIGHT_FG_DELTA }), "#f4f6fa"),
        bg,
        ANSI_CHROMATIC_MIN_CONTRAST,
      )
    : findMinimalContrastHex(
        normalizeHex(adjustOklch(fg, { dl: 0.14 }), "#4a515c"),
        bg,
        ANSI_CHROMATIC_MIN_CONTRAST,
      );

  return {
    // Normal colors (0–7)
    black,
    red: red.normal,
    green: green.normal,
    yellow: yellow.normal,
    blue: blue.normal,
    magenta: magenta.normal,
    cyan: cyan.normal,
    white,

    // Bright colors (8–15)
    brightBlack,
    brightRed: red.bright,
    brightGreen: green.bright,
    brightYellow: yellow.bright,
    brightBlue: blue.bright,
    brightMagenta: magenta.bright,
    brightCyan: cyan.bright,
    brightWhite,

    // Terminal chrome
    background: bg,
    foreground: fg,
    cursor: fg,
  };
};
