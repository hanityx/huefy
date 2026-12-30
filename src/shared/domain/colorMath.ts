import { converter, formatHex, parse } from "culori";
import { defaultTheme, type Theme } from "../model/models.js";

const toOklch = converter("oklch");
const toRgb = converter("rgb");

const clamp01 = (value: number) => Math.min(Math.max(value, 0), 1);
export const clampHue = (value: number | undefined) => {
  if (value === undefined || Number.isNaN(value)) return 0;
  const wrapped = value % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
};
const clampChroma = (value: number) => Math.min(Math.max(value, 0), 0.4);

export type OklchColor = {
  l: number;
  c: number;
  h: number;
};

export type Rgb01Color = {
  r: number;
  g: number;
  b: number;
};

export type RandomSource = () => number;

// Low-level color math stays here so random generation and suggestion builders
// can reuse the same normalization and contrast rules.
export const randomWithin = (min: number, max: number, rng: RandomSource = Math.random) =>
  min + rng() * (max - min);

export const normalizeHex = (input: string, fallback: string): string => {
  const parsed = parse(input);
  if (!parsed) return fallback;
  return formatHex(parsed);
};

export const hexToRgb01 = (input: string): Rgb01Color | null => {
  const rgb = toRgb(parse(input));
  if (!rgb) return null;
  return {
    r: clamp01(rgb.r ?? 0),
    g: clamp01(rgb.g ?? 0),
    b: clamp01(rgb.b ?? 0),
  };
};

export const rgb01ToHex = ({ r, g, b }: Rgb01Color): string => {
  const toByte = (channel: number) =>
    Math.round(clamp01(channel) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
};

export const oklchToHex = ({ l, c, h }: OklchColor) =>
  formatHex({
    mode: "oklch",
    l: clamp01(l),
    c: clampChroma(c),
    h: clampHue(h),
  });

// Find the edge before quantizing to HEX. The wheel and color edits need the
// same continuous chroma limit, even on nearly black or white slices.
export const fitSrgbChroma = (l: number, h: number, c = 0.4, tolerance = 0): number => {
  const fits = (chroma: number) => {
    const { r, g, b } = toRgb({ mode: "oklch", l, c: chroma, h });
    return Math.min(r, g, b) >= -tolerance && Math.max(r, g, b) <= 1 + tolerance;
  };
  if (fits(c)) return c;

  let low = 0;
  let high = c;
  for (let step = 0; step < 12; step += 1) {
    const mid = (low + high) / 2;
    if (fits(mid)) {
      low = mid;
    } else {
      high = mid;
    }
  }

  return low;
};

export const oklchToGamutHex = (color: OklchColor): string => {
  const l = clamp01(color.l);
  const h = clampHue(color.h);
  // Retain the existing sub-byte rounding allowance for HEX exports.
  const c = fitSrgbChroma(l, h, clampChroma(color.c), 0.0005);
  return formatHex({ mode: "oklch", l, c, h });
};

export const hexToOklch = (input: string, fallback: OklchColor = { l: 0.7, c: 0.08, h: 220 }) => {
  const converted = toOklch(parse(input));
  if (!converted) return fallback;

  return {
    l: clamp01(converted.l ?? fallback.l),
    c: clampChroma(converted.c ?? fallback.c),
    h: clampHue(converted.h ?? fallback.h),
  };
};

export const oklchDistance = (colorA: string, colorB: string): number => {
  const a = hexToOklch(colorA, { l: 0.5, c: 0, h: 0 });
  const b = hexToOklch(colorB, { l: 0.5, c: 0, h: 0 });
  const radA = (a.h * Math.PI) / 180;
  const radB = (b.h * Math.PI) / 180;
  const dl = a.l - b.l;
  const da = a.c * Math.cos(radA) - b.c * Math.cos(radB);
  const db = a.c * Math.sin(radA) - b.c * Math.sin(radB);
  return Math.sqrt(dl * dl + da * da + db * db);
};

export const adjustOklch = (input: string, options: { dl?: number; dc?: number; dh?: number }) => {
  const { dl = 0, dc = 0, dh = 0 } = options;
  const oklch = toOklch(parse(input));
  if (!oklch) return input;

  return formatHex({
    ...oklch,
    l: clamp01((oklch.l ?? 0.5) + dl),
    c: clampChroma((oklch.c ?? 0.06) + dc),
    h: clampHue((oklch.h ?? 0) + dh),
  });
};

export const getRelativeLuminance = (input: string) => {
  const rgb = toRgb(parse(input));
  if (!rgb) return 0;

  const linearize = (channel: number) => {
    if (channel <= 0.04045) return channel / 12.92;
    return Math.pow((channel + 0.055) / 1.055, 2.4);
  };

  const r = linearize(rgb.r ?? 0);
  const g = linearize(rgb.g ?? 0);
  const b = linearize(rgb.b ?? 0);

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

// Keep the established export threshold for appearance, not for text contrast.
export const isDarkColor = (input: string): boolean => getRelativeLuminance(input) <= 0.4;

export const getContrastRatio = (foreground: string, background: string) => {
  const fg = getRelativeLuminance(foreground);
  const bg = getRelativeLuminance(background);
  const lighter = Math.max(fg, bg);
  const darker = Math.min(fg, bg);
  return (lighter + 0.05) / (darker + 0.05);
};

const BINARY_SEARCH_STEPS = 24;

type DirectionSolution = {
  hex: string;
  deltaL: number;
  chromaLoss: number;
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

  for (let step = 0; step < BINARY_SEARCH_STEPS; step += 1) {
    const mid = (low + high) / 2;
    const candidateL = startL + (endL - startL) * mid;
    const candidateHex = oklchToHex({ l: candidateL, c: chroma, h: hue });
    const candidateRatio = getContrastRatio(candidateHex, background);

    if (candidateRatio >= targetRatio) {
      bestHex = candidateHex;
      bestL = candidateL;
      high = mid;
    } else {
      low = mid;
    }
  }

  return {
    hex: bestHex,
    deltaL: Math.abs(bestL - startL),
    chromaLoss: 0,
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

  for (let step = 0; step < BINARY_SEARCH_STEPS; step += 1) {
    const mid = (low + high) / 2;
    const candidateC = chroma * (1 - mid);
    const candidateHex = oklchToHex({ l: endL, c: candidateC, h: hue });
    const candidateRatio = getContrastRatio(candidateHex, background);

    if (candidateRatio >= targetRatio) {
      bestChroma = candidateC;
      bestHex = candidateHex;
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

export const enforceContrast = (
  color: string,
  background: string,
  minimumContrast = 4.5,
  allowSofter = false,
) => {
  let candidate = normalizeHex(color, "#ffffff");
  const bgL = hexToOklch(background, { l: 0.5, c: 0.03, h: 0 }).l;

  // Preserve the established v1 generation steps for palettes that already
  // pass. A fixed direction can hit black even when only white is legible.
  const direction = (bgL < 0.5 ? 1 : -1) * (allowSofter ? 0.03 : 0.05);
  for (let i = 0; i < 10; i += 1) {
    if (getContrastRatio(candidate, background) >= minimumContrast) {
      return candidate;
    }

    candidate = adjustOklch(candidate, { dl: direction });
  }

  return getContrastRatio(candidate, background) >= minimumContrast
    ? candidate
    : findMinimalContrastHex(color, background, minimumContrast);
};

// Draft history isn't part of a shared recipe. Keep UI neutrals independent of syntax edits.
export const mutedForeground = (theme: Theme) =>
  enforceContrast(defaultTheme.tokens.comment.color, theme.ui.background, 4.5, true);
