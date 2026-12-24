import { converter, formatHex, parse } from "culori";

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

export const getWcagLevel = (ratio: number): "AAA" | "AA" | "Fail" => {
  if (ratio >= 7) return "AAA";
  if (ratio >= 4.5) return "AA";
  return "Fail";
};

const getContrastAdjustmentDirection = (backgroundLightness: number) =>
  backgroundLightness < 0.5 ? 1 : -1;

export const enforceContrast = (
  color: string,
  background: string,
  minimumContrast = 4.5,
  allowSofter = false,
) => {
  let candidate = normalizeHex(color, "#ffffff");
  const bgL = hexToOklch(background, { l: 0.5, c: 0.03, h: 0 }).l;

  for (let i = 0; i < 10; i += 1) {
    if (getContrastRatio(candidate, background) >= minimumContrast) {
      return candidate;
    }

    const delta = allowSofter ? 0.03 : 0.05;
    const direction = getContrastAdjustmentDirection(bgL) * delta;
    candidate = adjustOklch(candidate, { dl: direction });
  }

  return candidate;
};
