import { clampHue, getContrastRatio, hexToOklch, oklchToGamutHex } from "./colorMath.js";
import type { RecipeRole, ThemeRecipe } from "./themeRecipe.js";
import {
  SURFACE_DEFAULTS,
  type SurfaceAppearance,
  type SurfaceUiPalette,
} from "../model/surfaceDefaults.js";

export const OFFICIAL_CATALOG_HANDLE = "huefy";

export type FeedHueTag = "ice" | "blue" | "mint" | "violet" | "amber" | "ember" | "mono";

export type FeedSpecimenKey =
  "ts" | "rs" | "py" | "css" | "tsx" | "go" | "sql" | "toml" | "sh" | "json";

export type CatalogThemeItem = {
  id: string;
  hueTag: FeedHueTag;
  specimen: FeedSpecimenKey;
  trendingRank: number;
  popularRank: number;
  recentRank: number;
  recipe: ThemeRecipe;
  handle: string;
  likes: number;
  installs: number;
};

type DarkSurfaceKey =
  | "titanium"
  | "oled"
  | "midnight"
  | "indigoNight"
  | "nordicSlate"
  | "abyssTeal"
  | "pineForest"
  | "mossSlate"
  | "espresso"
  | "hearth"
  | "aubergine"
  | "velvetPlum"
  | "oxblood"
  | "smokedBronze"
  | "graphite"
  | "ashInk";

type LightSurfaceKey =
  | "pure"
  | "mineral"
  | "nordicMist"
  | "washi"
  | "linen"
  | "oatParchment"
  | "celadon"
  | "lavenderMist"
  | "roseVellum"
  | "stonePaper";

type SurfaceKey = DarkSurfaceKey | LightSurfaceKey;

type SyntaxStyle =
  | "minimalAccent"
  | "duotone"
  | "botanical"
  | "pastel"
  | "jewel"
  | "vividSignal"
  | "warmVintage"
  | "editorial"
  | "split"
  | "monoPure"
  | "monoTint";

type CatalogSeedSpec = readonly [
  id: string,
  name: string,
  hueTag: FeedHueTag,
  hue: number,
  appearance: SurfaceAppearance,
  mood: "safe" | "bold",
  surface: SurfaceKey,
  style: SyntaxStyle,
  specimen: FeedSpecimenKey,
];

// 26 curated atmospheric coding surfaces (16 Dark / 10 Light) spanning temperature,
// material character, and contrast depth while anchoring flagship defaults.
const SURFACES: Readonly<Record<SurfaceKey, Readonly<SurfaceUiPalette>>> = Object.freeze({
  // ── Dark Surfaces (16) ──
  titanium: SURFACE_DEFAULTS.dark,
  oled: Object.freeze({
    background: "#08090c",
    foreground: "#edf0f5",
    selection: "#1d2330",
    activeLine: "#101218",
  }),
  midnight: Object.freeze({
    background: "#0e1322",
    foreground: "#dce5f7",
    selection: "#212c47",
    activeLine: "#151c31",
  }),
  indigoNight: Object.freeze({
    background: "#161b2e",
    foreground: "#dfe4f6",
    selection: "#283150",
    activeLine: "#1d243c",
  }),
  nordicSlate: Object.freeze({
    background: "#1d2432",
    foreground: "#e3eaf4",
    selection: "#2d384c",
    activeLine: "#232b3c",
  }),
  abyssTeal: Object.freeze({
    background: "#0b161b",
    foreground: "#d8ecef",
    selection: "#1a313a",
    activeLine: "#112027",
  }),
  pineForest: Object.freeze({
    background: "#0f1915",
    foreground: "#dceae2",
    selection: "#20342c",
    activeLine: "#15231e",
  }),
  mossSlate: Object.freeze({
    background: "#1b211c",
    foreground: "#e2e8dd",
    selection: "#2c362d",
    activeLine: "#222923",
  }),
  espresso: Object.freeze({
    background: "#171210",
    foreground: "#eae0d5",
    selection: "#302621",
    activeLine: "#201916",
  }),
  hearth: Object.freeze({
    background: "#211b17",
    foreground: "#efe4d6",
    selection: "#362c25",
    activeLine: "#29211c",
  }),
  aubergine: Object.freeze({
    background: "#160f1e",
    foreground: "#ebe2f5",
    selection: "#2c1f3c",
    activeLine: "#1f152a",
  }),
  velvetPlum: Object.freeze({
    background: "#1e1828",
    foreground: "#e8e0f0",
    selection: "#322843",
    activeLine: "#261f33",
  }),
  oxblood: Object.freeze({
    background: "#1a1014",
    foreground: "#f0e2e6",
    selection: "#341f27",
    activeLine: "#24161b",
  }),
  smokedBronze: Object.freeze({
    background: "#1a1712",
    foreground: "#ece5d9",
    selection: "#302a20",
    activeLine: "#231f18",
  }),
  graphite: Object.freeze({
    background: "#1b1c20",
    foreground: "#e5e7ec",
    selection: "#2e3038",
    activeLine: "#222429",
  }),
  ashInk: Object.freeze({
    background: "#202228",
    foreground: "#e7e9ef",
    selection: "#323640",
    activeLine: "#272a32",
  }),

  // ── Light Surfaces (10) ──
  pure: SURFACE_DEFAULTS.light,
  mineral: Object.freeze({
    background: "#f4f8fc",
    foreground: "#151e28",
    selection: "#d7e6f5",
    activeLine: "#e9f1f9",
  }),
  nordicMist: Object.freeze({
    background: "#ebf1f7",
    foreground: "#18222e",
    selection: "#d1dfed",
    activeLine: "#e0e9f2",
  }),
  washi: Object.freeze({
    background: "#faf6ee",
    foreground: "#231f1a",
    selection: "#e8dec9",
    activeLine: "#f2ecdf",
  }),
  linen: Object.freeze({
    background: "#f5efe2",
    foreground: "#262019",
    selection: "#e2d6be",
    activeLine: "#ece4d3",
  }),
  oatParchment: Object.freeze({
    background: "#efe8d8",
    foreground: "#272118",
    selection: "#dad0b8",
    activeLine: "#e6decb",
  }),
  celadon: Object.freeze({
    background: "#eff6f2",
    foreground: "#17241e",
    selection: "#d4e6dc",
    activeLine: "#e4efe9",
  }),
  lavenderMist: Object.freeze({
    background: "#f5f2fb",
    foreground: "#1e1929",
    selection: "#e0d8f2",
    activeLine: "#ece7f7",
  }),
  roseVellum: Object.freeze({
    background: "#faf2f4",
    foreground: "#281a1f",
    selection: "#eed9df",
    activeLine: "#f3e7ea",
  }),
  stonePaper: Object.freeze({
    background: "#f2f2ef",
    foreground: "#1d1e1c",
    selection: "#dcdcd6",
    activeLine: "#e8e8e3",
  }),
});

// Temperature-matched neutral hue for each surface so comments, operators, and variables
// harmonize with the canvas instead of clashing with a fixed cool steel grey.
const SURFACE_NEUTRAL_HUE: Readonly<Record<SurfaceKey, number>> = Object.freeze({
  titanium: 235,
  oled: 235,
  midnight: 245,
  indigoNight: 255,
  nordicSlate: 230,
  abyssTeal: 202,
  pineForest: 152,
  mossSlate: 132,
  espresso: 58,
  hearth: 56,
  aubergine: 296,
  velvetPlum: 292,
  oxblood: 8,
  smokedBronze: 72,
  graphite: 240,
  ashInk: 236,
  pure: 235,
  mineral: 222,
  nordicMist: 226,
  washi: 66,
  linen: 64,
  oatParchment: 68,
  celadon: 152,
  lavenderMist: 286,
  roseVellum: 356,
  stonePaper: 88,
});

const hashSeed = (id: string, index: number): number => {
  let h = 0x811c9dc5 ^ (index * 0x9e3779b1);
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0 || 0x1a2b3c;
};

const blendHue = (fromHue: number, toHue: number, weight: number): number => {
  const a = clampHue(fromHue);
  const b = clampHue(toHue);
  const delta = ((b - a + 540) % 360) - 180;
  return clampHue(a + delta * weight);
};

// Yellow / amber / lime hues read richer and cleaner on light papers when slightly deeper in L.
const lightL = (hue: number, targetL: number): number => {
  const h = clampHue(hue);
  if (h >= 62 && h <= 122) return Math.min(targetL, 0.41);
  if (h >= 42 && h < 62) return Math.min(targetL, 0.44);
  return targetL;
};

// Deep blue / indigo hues have lower sRGB relative luminance, so lift L subtly on dark surfaces.
const darkL = (hue: number, targetL: number): number => {
  const h = clampHue(hue);
  if (h >= 245 && h <= 295) return Math.max(targetL, 0.77);
  return targetL;
};

const minSurfaceContrast = (color: string, surfaces: readonly string[]): number =>
  Math.min(...surfaces.map((surfaceBg) => getContrastRatio(color, surfaceBg)));

const ensureAa = (
  color: string,
  surfaces: readonly string[],
  minRatio: number,
  isLight: boolean,
  maxChroma?: number,
): string => {
  const passes = (hex: string): boolean => {
    if (minSurfaceContrast(hex, surfaces) < minRatio) return false;
    if (maxChroma !== undefined && hexToOklch(hex).c > maxChroma) return false;
    return true;
  };

  const normalized = color.toLowerCase();
  if (passes(normalized)) {
    return normalized;
  }

  const origin = hexToOklch(normalized, { l: isLight ? 0.42 : 0.78, c: 0.04, h: 220 });
  const startC = maxChroma !== undefined ? Math.min(origin.c, maxChroma) : origin.c;

  // Phase 1: fine luminance walk preserving hue and gamut-clamped chroma.
  for (let step = 1; step <= 40; step += 1) {
    const progress = step / 40;
    const nextL = isLight
      ? Math.max(0.08, origin.l * (1 - progress * 0.85))
      : Math.min(0.985, origin.l + (0.985 - origin.l) * progress);
    const candidate = oklchToGamutHex({ l: nextL, c: startC, h: origin.h }).toLowerCase();
    if (passes(candidate)) {
      return candidate;
    }
  }

  // Phase 2: gently relax chroma only if extreme gamut edges block contrast.
  for (let step = 1; step <= 24; step += 1) {
    const progress = step / 24;
    const nextL = isLight
      ? Math.max(0.06, 0.32 * (1 - progress * 0.8))
      : Math.min(0.99, 0.86 + 0.13 * progress);
    const nextC = startC * (1 - progress * 0.7);
    const candidate = oklchToGamutHex({ l: nextL, c: nextC, h: origin.h }).toLowerCase();
    if (passes(candidate)) {
      return candidate;
    }
  }

  return oklchToGamutHex({
    l: isLight ? 0.12 : 0.96,
    c: 0,
    h: origin.h,
  }).toLowerCase();
};

type TokenSpec = {
  l: number;
  c: number;
  h: number;
  minRatio: number;
  maxChroma?: number;
};

type SyntaxTokenMap = Record<
  | "keyword"
  | "function"
  | "string"
  | "number"
  | "comment"
  | "type"
  | "variable"
  | "operator"
  | "property"
  | "error",
  TokenSpec
>;

const buildSyntaxTokens = (
  hueTag: FeedHueTag,
  hue: number,
  isLight: boolean,
  vivid: boolean,
  neutralHue: number,
  style: SyntaxStyle,
  microShift: number,
): SyntaxTokenMap => {
  const anchor = clampHue(hue);
  const L = (h: number, target: number) => (isLight ? lightL(h, target) : darkL(h, target));

  // ── 1 & 2. Architectural Monochrome (monoPure & monoTint) ──
  if (hueTag === "mono" || style === "monoPure" || style === "monoTint") {
    const tinted = style === "monoTint";
    const accentHue = clampHue(hue + microShift);
    const coreMaxC = tinted ? 0.058 : 0.012;
    const errMaxC = tinted ? 0.1 : 0.085;
    const kwC = tinted ? (vivid ? 0.048 : 0.038) : 0.006;
    const fnC = tinted ? (vivid ? 0.036 : 0.028) : 0.005;
    const typC = tinted ? 0.032 : 0.006;
    const numC = tinted ? 0.034 : 0.005;
    const strC = tinted ? 0.024 : 0.005;
    const propC = tinted ? 0.022 : 0.006;
    const opC = tinted ? 0.016 : 0.006;
    const cmtC = tinted ? 0.016 : 0.006;
    const varC = tinted ? 0.012 : 0.005;
    const errC = tinted ? 0.09 : 0.072;

    if (isLight) {
      return {
        keyword: { l: 0.15, c: kwC, h: accentHue, minRatio: 6.5, maxChroma: coreMaxC },
        variable: { l: 0.24, c: varC, h: neutralHue, minRatio: 7.0, maxChroma: coreMaxC },
        function: {
          l: 0.3,
          c: fnC,
          h: clampHue(accentHue + 14),
          minRatio: 5.8,
          maxChroma: coreMaxC,
        },
        type: {
          l: 0.35,
          c: typC,
          h: clampHue(accentHue - 10),
          minRatio: 5.5,
          maxChroma: coreMaxC,
        },
        number: {
          l: 0.38,
          c: numC,
          h: clampHue(accentHue + 22),
          minRatio: 5.3,
          maxChroma: coreMaxC,
        },
        property: { l: 0.41, c: propC, h: accentHue, minRatio: 5.2, maxChroma: coreMaxC },
        string: {
          l: 0.45,
          c: strC,
          h: clampHue(accentHue - 18),
          minRatio: 5.0,
          maxChroma: coreMaxC,
        },
        operator: { l: 0.47, c: opC, h: neutralHue, minRatio: 4.85, maxChroma: coreMaxC },
        comment: { l: 0.5, c: cmtC, h: neutralHue, minRatio: 4.65, maxChroma: coreMaxC },
        error: { l: 0.44, c: errC, h: 20, minRatio: 5.2, maxChroma: errMaxC },
      };
    }

    return {
      keyword: { l: 0.96, c: kwC, h: accentHue, minRatio: 7.0, maxChroma: coreMaxC },
      variable: { l: 0.89, c: varC, h: neutralHue, minRatio: 7.0, maxChroma: coreMaxC },
      function: {
        l: 0.84,
        c: fnC,
        h: clampHue(accentHue + 14),
        minRatio: 6.2,
        maxChroma: coreMaxC,
      },
      number: {
        l: 0.81,
        c: numC,
        h: clampHue(accentHue + 22),
        minRatio: 6.0,
        maxChroma: coreMaxC,
      },
      type: { l: 0.77, c: typC, h: clampHue(accentHue - 10), minRatio: 5.6, maxChroma: coreMaxC },
      property: { l: 0.74, c: propC, h: accentHue, minRatio: 5.4, maxChroma: coreMaxC },
      string: {
        l: 0.7,
        c: strC,
        h: clampHue(accentHue - 18),
        minRatio: 5.1,
        maxChroma: coreMaxC,
      },
      operator: { l: 0.66, c: opC, h: neutralHue, minRatio: 4.85, maxChroma: coreMaxC },
      comment: { l: 0.6, c: cmtC, h: neutralHue, minRatio: 4.65, maxChroma: coreMaxC },
      error: { l: 0.74, c: errC, h: 18, minRatio: 5.2, maxChroma: errMaxC },
    };
  }

  // ── 3. Minimal Accent: quiet ink body; only keyword + string carry real color ──
  if (style === "minimalAccent") {
    const strHue = clampHue(anchor + (anchor >= 165 && anchor <= 240 ? 76 : 128) + microShift);
    const fnHue = clampHue(anchor - 18);
    if (isLight) {
      const kwC = vivid ? 0.185 : 0.155;
      const strC = vivid ? 0.135 : 0.11;
      return {
        keyword: { l: L(anchor, 0.42), c: kwC, h: anchor, minRatio: 5.4 },
        string: { l: L(strHue, 0.44), c: strC, h: strHue, minRatio: 5.2 },
        function: { l: 0.28, c: 0.048, h: fnHue, minRatio: 6.2 },
        type: { l: 0.34, c: 0.024, h: anchor, minRatio: 5.8 },
        number: { l: 0.36, c: 0.02, h: strHue, minRatio: 5.6 },
        property: { l: 0.32, c: 0.015, h: neutralHue, minRatio: 6.0 },
        variable: { l: 0.2, c: 0.01, h: neutralHue, minRatio: 8.0 },
        operator: { l: 0.44, c: 0.012, h: neutralHue, minRatio: 5.0 },
        comment: { l: 0.5, c: 0.01, h: neutralHue, minRatio: 4.65 },
        error: { l: 0.46, c: 0.165, h: 22, minRatio: 5.2 },
      };
    }

    const kwC = vivid ? 0.155 : 0.128;
    const strC = vivid ? 0.115 : 0.094;
    return {
      keyword: { l: L(anchor, 0.8), c: kwC, h: anchor, minRatio: 5.6 },
      string: { l: L(strHue, 0.82), c: strC, h: strHue, minRatio: 5.5 },
      function: { l: 0.89, c: 0.038, h: fnHue, minRatio: 6.5 },
      type: { l: 0.81, c: 0.024, h: anchor, minRatio: 5.8 },
      number: { l: 0.84, c: 0.02, h: strHue, minRatio: 6.0 },
      property: { l: 0.85, c: 0.014, h: neutralHue, minRatio: 6.2 },
      variable: { l: 0.92, c: 0.01, h: neutralHue, minRatio: 8.0 },
      operator: { l: 0.7, c: 0.012, h: neutralHue, minRatio: 5.0 },
      comment: { l: 0.61, c: 0.01, h: neutralHue, minRatio: 4.65 },
      error: { l: 0.74, c: 0.155, h: 20, minRatio: 5.2 },
    };
  }

  // ── 4. Duotone: strict 2-pole chromatic dialogue on neutral ink ──
  if (style === "duotone") {
    const poleA = anchor;
    const poleB = clampHue(anchor + 158 + microShift);
    const typHue = clampHue(poleA - 12);
    const fnHue = clampHue(poleB + 12);
    const numHue = clampHue(poleB - 10);
    const cmtHue = blendHue(neutralHue, poleA, 0.45);
    if (isLight) {
      const cA = vivid ? 0.185 : 0.158;
      const cB = vivid ? 0.178 : 0.148;
      return {
        keyword: { l: L(poleA, 0.42), c: cA, h: poleA, minRatio: 5.3 },
        type: { l: L(typHue, 0.44), c: cA * 0.76, h: typHue, minRatio: 5.2 },
        property: { l: L(poleA, 0.36), c: cA * 0.5, h: poleA, minRatio: 5.8 },
        string: { l: L(poleB, 0.43), c: cB, h: poleB, minRatio: 5.2 },
        function: { l: L(fnHue, 0.42), c: cB * 0.88, h: fnHue, minRatio: 5.2 },
        number: { l: L(numHue, 0.44), c: cB * 0.82, h: numHue, minRatio: 5.2 },
        variable: { l: 0.22, c: 0.014, h: neutralHue, minRatio: 8.0 },
        operator: { l: 0.42, c: 0.022, h: neutralHue, minRatio: 5.2 },
        comment: { l: 0.49, c: 0.028, h: cmtHue, minRatio: 4.65 },
        error: { l: 0.46, c: 0.18, h: 20, minRatio: 5.2 },
      };
    }

    const cA = vivid ? 0.158 : 0.132;
    const cB = vivid ? 0.148 : 0.122;
    return {
      keyword: { l: L(poleA, 0.79), c: cA, h: poleA, minRatio: 5.5 },
      type: { l: L(typHue, 0.84), c: cA * 0.74, h: typHue, minRatio: 5.5 },
      property: { l: L(poleA, 0.83), c: cA * 0.48, h: poleA, minRatio: 5.8 },
      string: { l: L(poleB, 0.81), c: cB, h: poleB, minRatio: 5.5 },
      function: { l: L(fnHue, 0.83), c: cB * 0.88, h: fnHue, minRatio: 5.5 },
      number: { l: L(numHue, 0.82), c: cB * 0.82, h: numHue, minRatio: 5.5 },
      variable: { l: 0.91, c: 0.014, h: neutralHue, minRatio: 8.0 },
      operator: { l: 0.73, c: 0.022, h: neutralHue, minRatio: 5.1 },
      comment: { l: 0.62, c: 0.028, h: cmtHue, minRatio: 4.65 },
      error: { l: 0.73, c: 0.165, h: 18, minRatio: 5.2 },
    };
  }

  // ── 5. Botanical: restrained organic earth & flora pigments ──
  if (style === "botanical") {
    const fnHue = clampHue(anchor - 34 + microShift);
    const strHue = clampHue(anchor - 78 - microShift);
    const numHue = clampHue(anchor + 42 + microShift * 0.5);
    const typHue = clampHue(anchor + 24 - microShift * 0.5);
    const propHue = clampHue(anchor - 14);
    const cmtHue = blendHue(neutralHue, anchor, 0.35);
    if (isLight) {
      const baseC = vivid ? 0.14 : 0.118;
      return {
        keyword: { l: L(anchor, 0.42), c: baseC, h: anchor, minRatio: 5.2 },
        function: { l: L(fnHue, 0.44), c: baseC * 0.92, h: fnHue, minRatio: 5.2 },
        string: { l: L(strHue, 0.44), c: baseC * 0.9, h: strHue, minRatio: 5.2 },
        number: { l: L(numHue, 0.43), c: baseC * 0.94, h: numHue, minRatio: 5.2 },
        type: { l: L(typHue, 0.43), c: baseC * 0.86, h: typHue, minRatio: 5.2 },
        property: { l: L(propHue, 0.36), c: 0.068, h: propHue, minRatio: 5.8 },
        variable: { l: 0.25, c: 0.024, h: neutralHue, minRatio: 7.8 },
        operator: { l: 0.41, c: 0.036, h: clampHue(anchor + 18), minRatio: 5.2 },
        comment: { l: 0.49, c: 0.032, h: cmtHue, minRatio: 4.65 },
        error: { l: 0.46, c: 0.155, h: 24, minRatio: 5.2 },
      };
    }

    const baseC = vivid ? 0.114 : 0.096;
    return {
      keyword: { l: L(anchor, 0.78), c: baseC, h: anchor, minRatio: 5.4 },
      function: { l: L(fnHue, 0.81), c: baseC * 0.92, h: fnHue, minRatio: 5.4 },
      string: { l: L(strHue, 0.82), c: baseC * 0.9, h: strHue, minRatio: 5.4 },
      number: { l: L(numHue, 0.8), c: baseC * 0.94, h: numHue, minRatio: 5.4 },
      type: { l: L(typHue, 0.83), c: baseC * 0.86, h: typHue, minRatio: 5.4 },
      property: { l: L(propHue, 0.83), c: 0.066, h: propHue, minRatio: 5.8 },
      variable: { l: 0.88, c: 0.022, h: neutralHue, minRatio: 7.8 },
      operator: { l: 0.74, c: 0.034, h: clampHue(anchor + 18), minRatio: 5.1 },
      comment: { l: 0.63, c: 0.03, h: cmtHue, minRatio: 4.65 },
      error: { l: 0.73, c: 0.142, h: 22, minRatio: 5.2 },
    };
  }

  // ── 6. Pastel: powdery, lifted, dreamy low-glare tones ──
  if (style === "pastel") {
    const fnHue = clampHue(anchor + 34 + microShift);
    const strHue = clampHue(anchor - 64 - microShift);
    const numHue = clampHue(anchor + 76 + microShift * 0.5);
    const typHue = clampHue(anchor - 38 - microShift * 0.5);
    const propHue = clampHue(anchor + 16);
    const cmtHue = blendHue(neutralHue, anchor, 0.4);
    if (isLight) {
      const baseC = vivid ? 0.128 : 0.108;
      return {
        keyword: { l: L(anchor, 0.45), c: baseC, h: anchor, minRatio: 5.0 },
        function: { l: L(fnHue, 0.47), c: baseC * 0.94, h: fnHue, minRatio: 5.0 },
        string: { l: L(strHue, 0.47), c: baseC * 0.9, h: strHue, minRatio: 5.0 },
        number: { l: L(numHue, 0.46), c: baseC * 0.92, h: numHue, minRatio: 5.0 },
        type: { l: L(typHue, 0.46), c: baseC * 0.88, h: typHue, minRatio: 5.0 },
        property: { l: L(propHue, 0.4), c: 0.072, h: propHue, minRatio: 5.5 },
        variable: { l: 0.27, c: 0.024, h: neutralHue, minRatio: 7.5 },
        operator: { l: 0.44, c: 0.032, h: anchor, minRatio: 5.0 },
        comment: { l: 0.5, c: 0.024, h: cmtHue, minRatio: 4.65 },
        error: { l: 0.48, c: 0.145, h: 14, minRatio: 5.0 },
      };
    }

    const baseC = vivid ? 0.096 : 0.084;
    return {
      keyword: { l: 0.85, c: baseC, h: anchor, minRatio: 5.6 },
      function: { l: 0.87, c: baseC * 0.94, h: fnHue, minRatio: 5.6 },
      string: { l: 0.88, c: baseC * 0.9, h: strHue, minRatio: 5.6 },
      number: { l: 0.86, c: baseC * 0.92, h: numHue, minRatio: 5.6 },
      type: { l: 0.87, c: baseC * 0.88, h: typHue, minRatio: 5.6 },
      property: { l: 0.86, c: 0.062, h: propHue, minRatio: 5.8 },
      variable: { l: 0.91, c: 0.02, h: neutralHue, minRatio: 8.0 },
      operator: { l: 0.77, c: 0.03, h: anchor, minRatio: 5.2 },
      comment: { l: 0.66, c: 0.028, h: cmtHue, minRatio: 4.65 },
      error: { l: 0.8, c: 0.125, h: 12, minRatio: 5.2 },
    };
  }

  // ── 7. Jewel: rich modern studio gemstones with crisp role separation ──
  if (style === "jewel") {
    const fnHue = clampHue(anchor + 34 + microShift);
    const strHue = clampHue(anchor - 96 - microShift);
    const numHue = clampHue(anchor + 62 + microShift * 0.5);
    const typHue = clampHue(anchor - 44 - microShift * 0.5);
    const propHue = clampHue(anchor - 18);
    const cmtHue = blendHue(neutralHue, anchor, 0.3);
    if (isLight) {
      const baseC = vivid ? 0.186 : 0.158;
      return {
        keyword: { l: L(anchor, 0.42), c: baseC, h: anchor, minRatio: 5.2 },
        function: { l: L(fnHue, 0.44), c: baseC * 0.94, h: fnHue, minRatio: 5.2 },
        string: { l: L(strHue, 0.43), c: baseC * 0.9, h: strHue, minRatio: 5.2 },
        number: { l: L(numHue, 0.44), c: baseC * 0.92, h: numHue, minRatio: 5.2 },
        type: { l: L(typHue, 0.42), c: baseC * 0.88, h: typHue, minRatio: 5.2 },
        property: { l: L(propHue, 0.35), c: 0.095, h: propHue, minRatio: 5.8 },
        variable: { l: 0.22, c: 0.02, h: neutralHue, minRatio: 8.0 },
        operator: { l: 0.4, c: 0.058, h: anchor, minRatio: 5.4 },
        comment: { l: 0.49, c: 0.022, h: cmtHue, minRatio: 4.65 },
        error: { l: 0.46, c: 0.195, h: 20, minRatio: 5.2 },
      };
    }

    const baseC = vivid ? 0.158 : 0.135;
    return {
      keyword: { l: L(anchor, 0.78), c: baseC, h: anchor, minRatio: 5.5 },
      function: { l: L(fnHue, 0.8), c: baseC * 0.94, h: fnHue, minRatio: 5.5 },
      string: { l: L(strHue, 0.81), c: baseC * 0.9, h: strHue, minRatio: 5.5 },
      number: { l: L(numHue, 0.8), c: baseC * 0.94, h: numHue, minRatio: 5.5 },
      type: { l: L(typHue, 0.82), c: baseC * 0.88, h: typHue, minRatio: 5.5 },
      property: { l: L(propHue, 0.83), c: 0.088, h: propHue, minRatio: 6.0 },
      variable: { l: 0.91, c: 0.018, h: neutralHue, minRatio: 8.0 },
      operator: { l: 0.75, c: 0.055, h: anchor, minRatio: 5.2 },
      comment: { l: 0.62, c: 0.024, h: cmtHue, minRatio: 4.65 },
      error: { l: 0.73, c: 0.18, h: 18, minRatio: 5.2 },
    };
  }

  // ── 8. Vivid Signal: electric precision against deep OLED or pure white ──
  if (style === "vividSignal") {
    const fnHue = clampHue(anchor + 46 + microShift);
    const strHue = clampHue(anchor + 132 - microShift);
    const numHue = clampHue(anchor - 54 + microShift * 0.5);
    const typHue = clampHue(anchor - 102 - microShift * 0.5);
    const propHue = clampHue(anchor + 22);
    if (isLight) {
      const baseC = vivid ? 0.228 : 0.195;
      return {
        keyword: { l: L(anchor, 0.42), c: baseC, h: anchor, minRatio: 5.2 },
        function: { l: L(fnHue, 0.43), c: baseC * 0.94, h: fnHue, minRatio: 5.2 },
        string: { l: L(strHue, 0.42), c: baseC * 0.92, h: strHue, minRatio: 5.2 },
        number: { l: L(numHue, 0.43), c: baseC * 0.94, h: numHue, minRatio: 5.2 },
        type: { l: L(typHue, 0.41), c: baseC * 0.9, h: typHue, minRatio: 5.2 },
        property: { l: L(propHue, 0.34), c: 0.125, h: propHue, minRatio: 5.8 },
        variable: { l: 0.18, c: 0.01, h: neutralHue, minRatio: 8.5 },
        operator: { l: 0.38, c: 0.055, h: anchor, minRatio: 5.4 },
        comment: { l: 0.49, c: 0.018, h: neutralHue, minRatio: 4.65 },
        error: { l: 0.47, c: 0.22, h: 22, minRatio: 5.2 },
      };
    }

    const baseC = vivid ? 0.208 : 0.176;
    return {
      keyword: { l: L(anchor, 0.8), c: baseC, h: anchor, minRatio: 5.6 },
      function: { l: L(fnHue, 0.82), c: baseC * 0.94, h: fnHue, minRatio: 5.6 },
      string: { l: L(strHue, 0.83), c: baseC * 0.92, h: strHue, minRatio: 5.6 },
      number: { l: L(numHue, 0.82), c: baseC * 0.94, h: numHue, minRatio: 5.6 },
      type: { l: L(typHue, 0.84), c: baseC * 0.9, h: typHue, minRatio: 5.6 },
      property: { l: L(propHue, 0.84), c: 0.115, h: propHue, minRatio: 6.0 },
      variable: { l: 0.95, c: 0.008, h: neutralHue, minRatio: 8.5 },
      operator: { l: 0.76, c: 0.045, h: anchor, minRatio: 5.2 },
      comment: { l: 0.62, c: 0.016, h: neutralHue, minRatio: 4.65 },
      error: { l: 0.72, c: 0.21, h: 18, minRatio: 5.2 },
    };
  }

  // ── 9. Warm Vintage: analog print pigments, sepia comments & cozy warmth ──
  if (style === "warmVintage") {
    const fnHue = clampHue(anchor + 28 + microShift);
    const strHue = clampHue(anchor + 92 - microShift);
    const numHue = clampHue(anchor - 32 + microShift * 0.5);
    const typHue = clampHue(anchor - 68 - microShift * 0.5);
    const propHue = clampHue(anchor + 14);
    if (isLight) {
      const baseC = vivid ? 0.156 : 0.132;
      return {
        keyword: { l: L(anchor, 0.41), c: baseC, h: anchor, minRatio: 5.2 },
        function: { l: L(fnHue, 0.43), c: baseC * 0.92, h: fnHue, minRatio: 5.2 },
        string: { l: L(strHue, 0.42), c: baseC * 0.9, h: strHue, minRatio: 5.2 },
        number: { l: L(numHue, 0.43), c: baseC * 0.94, h: numHue, minRatio: 5.2 },
        type: { l: L(typHue, 0.42), c: baseC * 0.88, h: typHue, minRatio: 5.2 },
        property: { l: L(propHue, 0.35), c: 0.078, h: propHue, minRatio: 5.8 },
        variable: { l: 0.23, c: 0.026, h: 72, minRatio: 8.0 },
        operator: { l: 0.4, c: 0.046, h: 58, minRatio: 5.3 },
        comment: { l: 0.48, c: 0.036, h: 68, minRatio: 4.65 },
        error: { l: 0.45, c: 0.175, h: 26, minRatio: 5.2 },
      };
    }

    const baseC = vivid ? 0.136 : 0.112;
    return {
      keyword: { l: L(anchor, 0.79), c: baseC, h: anchor, minRatio: 5.4 },
      function: { l: L(fnHue, 0.81), c: baseC * 0.92, h: fnHue, minRatio: 5.4 },
      string: { l: L(strHue, 0.82), c: baseC * 0.9, h: strHue, minRatio: 5.4 },
      number: { l: L(numHue, 0.81), c: baseC * 0.94, h: numHue, minRatio: 5.4 },
      type: { l: L(typHue, 0.82), c: baseC * 0.88, h: typHue, minRatio: 5.4 },
      property: { l: L(propHue, 0.83), c: 0.074, h: propHue, minRatio: 5.8 },
      variable: { l: 0.9, c: 0.026, h: 72, minRatio: 8.0 },
      operator: { l: 0.75, c: 0.044, h: 58, minRatio: 5.1 },
      comment: { l: 0.63, c: 0.036, h: 68, minRatio: 4.65 },
      error: { l: 0.73, c: 0.165, h: 25, minRatio: 5.2 },
    };
  }

  // ── 10. Editorial: Swiss typographic hierarchy (authoritative keyword/type, calm string) ──
  if (style === "editorial") {
    const fnHue = clampHue(anchor - 38 + microShift);
    const strHue = clampHue(anchor + 84 - microShift);
    const numHue = clampHue(anchor + 32 + microShift * 0.5);
    const typHue = clampHue(anchor - 18 - microShift * 0.5);
    const propHue = clampHue(anchor + 16);
    const cmtHue = blendHue(neutralHue, anchor, 0.2);
    if (isLight) {
      const baseC = vivid ? 0.165 : 0.135;
      return {
        keyword: { l: L(anchor, 0.41), c: baseC, h: anchor, minRatio: 5.4 },
        type: { l: L(typHue, 0.42), c: baseC * 0.9, h: typHue, minRatio: 5.3 },
        function: { l: L(fnHue, 0.44), c: baseC * 0.84, h: fnHue, minRatio: 5.2 },
        number: { l: L(numHue, 0.43), c: baseC * 0.8, h: numHue, minRatio: 5.2 },
        string: { l: L(strHue, 0.46), c: baseC * 0.6, h: strHue, minRatio: 5.1 },
        property: { l: L(propHue, 0.36), c: 0.048, h: propHue, minRatio: 5.8 },
        variable: { l: 0.21, c: 0.014, h: neutralHue, minRatio: 8.2 },
        operator: { l: 0.42, c: 0.022, h: neutralHue, minRatio: 5.2 },
        comment: { l: 0.49, c: 0.014, h: cmtHue, minRatio: 4.65 },
        error: { l: 0.46, c: 0.175, h: 22, minRatio: 5.2 },
      };
    }

    // Preserves Slate Studio's crisp architectural keyword (#81c1e6 on titanium dark)
    // while stepping string & property intentionally quieter for Swiss hierarchy.
    const baseC = vivid ? 0.112 : 0.08428;
    return {
      keyword: { l: vivid ? 0.8 : 0.78, c: baseC, h: anchor, minRatio: 5.5 },
      type: { l: L(typHue, 0.82), c: baseC * 0.94, h: typHue, minRatio: 5.5 },
      function: { l: L(fnHue, 0.83), c: baseC * 0.88, h: fnHue, minRatio: 5.5 },
      number: { l: L(numHue, 0.81), c: baseC * 0.84, h: numHue, minRatio: 5.5 },
      string: { l: L(strHue, 0.77), c: baseC * 0.62, h: strHue, minRatio: 5.2 },
      property: { l: L(propHue, 0.82), c: 0.044, h: propHue, minRatio: 5.8 },
      variable: { l: 0.91, c: 0.012, h: neutralHue, minRatio: 8.2 },
      operator: { l: 0.72, c: 0.02, h: neutralHue, minRatio: 5.1 },
      comment: { l: 0.62, c: 0.014, h: cmtHue, minRatio: 4.65 },
      error: { l: 0.73, c: 0.165, h: 18, minRatio: 5.2 },
    };
  }

  // ── 11. Split: structured 3-pole split-complementary triad ──
  const strHue = clampHue(anchor + 145 - microShift);
  const numHue = clampHue(anchor + 124 + microShift * 0.5);
  const fnHue = clampHue(anchor - 140 + microShift);
  const typHue = clampHue(anchor - 118 - microShift * 0.5);
  const propHue = clampHue(anchor + 14);
  const cmtHue = blendHue(neutralHue, anchor, 0.25);

  if (isLight) {
    const baseC = vivid ? 0.178 : 0.15;
    return {
      keyword: { l: L(anchor, 0.42), c: baseC, h: anchor, minRatio: 5.2 },
      function: { l: L(fnHue, 0.44), c: baseC * 0.94, h: fnHue, minRatio: 5.2 },
      string: { l: L(strHue, 0.43), c: baseC * 0.92, h: strHue, minRatio: 5.2 },
      number: { l: L(numHue, 0.44), c: baseC * 0.88, h: numHue, minRatio: 5.2 },
      type: { l: L(typHue, 0.42), c: baseC * 0.86, h: typHue, minRatio: 5.2 },
      property: { l: L(propHue, 0.35), c: 0.082, h: propHue, minRatio: 5.8 },
      variable: { l: 0.22, c: 0.018, h: neutralHue, minRatio: 8.0 },
      operator: { l: 0.4, c: 0.052, h: anchor, minRatio: 5.3 },
      comment: { l: 0.49, c: 0.02, h: cmtHue, minRatio: 4.65 },
      error: { l: 0.46, c: 0.185, h: 20, minRatio: 5.2 },
    };
  }

  const baseC = vivid ? 0.152 : 0.128;
  return {
    keyword: { l: L(anchor, 0.79), c: baseC, h: anchor, minRatio: 5.5 },
    function: { l: L(fnHue, 0.81), c: baseC * 0.94, h: fnHue, minRatio: 5.5 },
    string: { l: L(strHue, 0.82), c: baseC * 0.92, h: strHue, minRatio: 5.5 },
    number: { l: L(numHue, 0.81), c: baseC * 0.88, h: numHue, minRatio: 5.5 },
    type: { l: L(typHue, 0.83), c: baseC * 0.86, h: typHue, minRatio: 5.5 },
    property: { l: L(propHue, 0.83), c: 0.076, h: propHue, minRatio: 6.0 },
    variable: { l: 0.91, c: 0.016, h: neutralHue, minRatio: 8.0 },
    operator: { l: 0.74, c: 0.048, h: anchor, minRatio: 5.2 },
    comment: { l: 0.62, c: 0.02, h: cmtHue, minRatio: 4.65 },
    error: { l: 0.73, c: 0.175, h: 18, minRatio: 5.2 },
  };
};

const buildEditorialOverrides = (
  hueTag: FeedHueTag,
  hue: number,
  appearance: SurfaceAppearance,
  mood: "safe" | "bold",
  surfaceKey: SurfaceKey,
  style: SyntaxStyle,
  variantIndex: number,
): Record<RecipeRole, string> => {
  const surface = SURFACES[surfaceKey];
  const neutralHue = SURFACE_NEUTRAL_HUE[surfaceKey];
  const bg: readonly string[] = [surface.selection, surface.activeLine, surface.background];
  const isLight = appearance === "light";
  const vivid = mood === "bold";
  const microShift = ((variantIndex % 5) - 2) * 5;

  const fg = ensureAa(surface.foreground, bg, 8.0, isLight);
  const tokens = buildSyntaxTokens(hueTag, hue, isLight, vivid, neutralHue, style, microShift);

  const resolve = (spec: TokenSpec): string =>
    ensureAa(
      oklchToGamutHex({ l: spec.l, c: spec.c, h: spec.h }),
      bg,
      spec.minRatio,
      isLight,
      spec.maxChroma,
    );

  return {
    background: surface.background,
    foreground: fg,
    selection: surface.selection,
    activeLine: surface.activeLine,
    keyword: resolve(tokens.keyword),
    function: resolve(tokens.function),
    string: resolve(tokens.string),
    number: resolve(tokens.number),
    comment: resolve(tokens.comment),
    type: resolve(tokens.type),
    variable: resolve(tokens.variable),
    operator: resolve(tokens.operator),
    property: resolve(tokens.property),
    error: resolve(tokens.error),
  };
};

// 108 Official Curated Huefy Themes (70 Dark / 38 Light) — all published under @huefy.
// Interleaved into 6 editorial pages of 18 themes so every page (and top-12 Extension Packs)
// spans distinct surfaces, color temperatures, syntax grammars, hue families, and code specimens.
// Hue counts: ice=16 (10D/6L), blue=16 (10D/6L), mint=16 (10D/6L), violet=16 (10D/6L),
//             amber=15 (10D/5L), ember=15 (10D/5L), mono=14 (10D/4L) -> Total = 108 (70D/38L).
const CATALOG_SPECS: readonly CatalogSeedSpec[] = [
  // ── Page 1 Flagships (1..18): 12 Dark / 6 Light — 18 unique surfaces, 10 styles ──
  ["slate-studio", "Slate Studio", "blue", 235, "dark", "safe", "titanium", "editorial", "ts"],
  ["mineral-paper", "Mineral Paper", "ice", 202, "light", "safe", "mineral", "minimalAccent", "rs"],
  ["titanium-ice", "Titanium Ice", "ice", 190, "dark", "bold", "oled", "vividSignal", "py"],
  ["fern-hollow", "Fern Hollow", "mint", 148, "dark", "safe", "pineForest", "botanical", "go"],
  ["kyoto-washi", "Kyoto Washi", "amber", 48, "light", "safe", "washi", "warmVintage", "toml"],
  ["plum-velvet", "Plum Velvet", "violet", 296, "dark", "safe", "aubergine", "pastel", "tsx"],
  ["roasted-amber", "Roasted Amber", "amber", 38, "dark", "bold", "espresso", "warmVintage", "sh"],
  ["celadon-tea", "Celadon Tea", "mint", 154, "light", "safe", "celadon", "botanical", "css"],
  ["cobalt-midnight", "Cobalt Midnight", "blue", 244, "dark", "bold", "midnight", "jewel", "sql"],
  [
    "camellia-blush",
    "Camellia Blush",
    "ember",
    348,
    "light",
    "safe",
    "roseVellum",
    "editorial",
    "json",
  ],
  ["abyssal-teal", "Abyssal Teal", "ice", 182, "dark", "safe", "abyssTeal", "duotone", "ts"],
  ["carbon-zero", "Carbon Zero", "mono", 225, "dark", "safe", "graphite", "monoPure", "rs"],
  ["hearth-copper", "Hearth Copper", "ember", 24, "dark", "bold", "hearth", "duotone", "py"],
  [
    "lilac-daylight",
    "Lilac Daylight",
    "violet",
    276,
    "light",
    "safe",
    "lavenderMist",
    "pastel",
    "tsx",
  ],
  ["fjord-calm", "Fjord Calm", "blue", 218, "dark", "safe", "nordicSlate", "minimalAccent", "go"],
  ["oxblood-noir", "Oxblood Noir", "ember", 354, "dark", "bold", "oxblood", "split", "sh"],
  [
    "moss-atelier",
    "Moss Atelier",
    "mint",
    118,
    "dark",
    "safe",
    "mossSlate",
    "minimalAccent",
    "sql",
  ],
  ["azure-mark", "Azure Mark", "blue", 252, "light", "bold", "pure", "jewel", "css"],

  // ── Page 2 (19..36): 12 Dark / 6 Light ──
  ["sepia-darkroom", "Sepia Darkroom", "mono", 58, "dark", "safe", "espresso", "monoTint", "py"],
  ["olive-folio", "Olive Folio", "mint", 108, "light", "safe", "oatParchment", "warmVintage", "ts"],
  ["amethyst-arc", "Amethyst Arc", "violet", 286, "dark", "bold", "oled", "vividSignal", "go"],
  ["glacier-drift", "Glacier Drift", "ice", 198, "dark", "safe", "nordicSlate", "pastel", "rs"],
  ["delft-washi", "Delft Washi", "blue", 232, "light", "safe", "washi", "editorial", "tsx"],
  ["brass-study", "Brass Study", "amber", 74, "dark", "safe", "smokedBronze", "editorial", "sql"],
  ["vermilion-pulse", "Vermilion Pulse", "ember", 20, "dark", "bold", "oled", "vividSignal", "sh"],
  ["aegean-linen", "Aegean Linen", "ice", 188, "light", "safe", "linen", "warmVintage", "toml"],
  ["twilight-iris", "Twilight Iris", "violet", 268, "dark", "safe", "indigoNight", "jewel", "css"],
  ["jade-nocturne", "Jade Nocturne", "mint", 164, "dark", "safe", "abyssTeal", "jewel", "json"],
  ["saffron-stone", "Saffron Stone", "amber", 72, "light", "bold", "stonePaper", "duotone", "ts"],
  ["garnet-velvet", "Garnet Velvet", "ember", 334, "dark", "safe", "aubergine", "jewel", "py"],
  ["denim-atelier", "Denim Atelier", "blue", 230, "dark", "safe", "ashInk", "duotone", "rs"],
  ["coral-ceramic", "Coral Ceramic", "ember", 12, "light", "bold", "roseVellum", "duotone", "go"],
  ["saffron-kiln", "Saffron Kiln", "amber", 62, "dark", "safe", "hearth", "botanical", "tsx"],
  ["emerald-circuit", "Emerald Circuit", "mint", 156, "dark", "bold", "oled", "vividSignal", "sh"],
  ["newsprint-mono", "Newsprint Mono", "mono", 62, "light", "safe", "washi", "monoTint", "sql"],
  [
    "quiet-wisteria",
    "Quiet Wisteria",
    "violet",
    278,
    "dark",
    "safe",
    "velvetPlum",
    "minimalAccent",
    "toml",
  ],

  // ── Page 3 (37..54): 12 Dark / 6 Light ──
  ["petrol-harbor", "Petrol Harbor", "ice", 186, "dark", "safe", "midnight", "editorial", "css"],
  [
    "harbor-daylight",
    "Harbor Daylight",
    "blue",
    212,
    "light",
    "safe",
    "nordicMist",
    "duotone",
    "ts",
  ],
  ["rosewood-dusk", "Rosewood Dusk", "ember", 342, "dark", "safe", "espresso", "pastel", "rs"],
  [
    "cypress-smoke",
    "Cypress Smoke",
    "mint",
    136,
    "dark",
    "safe",
    "smokedBronze",
    "warmVintage",
    "py",
  ],
  ["iris-print", "Iris Print", "violet", 264, "light", "safe", "pure", "editorial", "go"],
  ["marigold-neon", "Marigold Neon", "amber", 52, "dark", "bold", "oled", "vividSignal", "tsx"],
  ["cyanotype-mono", "Cyanotype Mono", "mono", 212, "dark", "safe", "midnight", "monoTint", "sh"],
  ["eucalyptus-milk", "Eucalyptus Milk", "mint", 162, "light", "safe", "celadon", "pastel", "json"],
  ["indigo-sonar", "Indigo Sonar", "blue", 252, "dark", "bold", "oled", "vividSignal", "sql"],
  [
    "terracotta-moss",
    "Terracotta Moss",
    "amber",
    30,
    "dark",
    "safe",
    "mossSlate",
    "botanical",
    "toml",
  ],
  ["cerulean-mist", "Cerulean Mist", "ice", 200, "light", "safe", "nordicMist", "pastel", "ts"],
  ["mulberry-ink", "Mulberry Ink", "violet", 310, "dark", "bold", "oxblood", "duotone", "rs"],
  ["sea-glass", "Sea Glass", "ice", 174, "dark", "safe", "pineForest", "botanical", "go"],
  [
    "vermilion-washi",
    "Vermilion Washi",
    "ember",
    18,
    "light",
    "bold",
    "washi",
    "warmVintage",
    "css",
  ],
  ["citrine-tide", "Citrine Tide", "amber", 84, "dark", "bold", "abyssTeal", "duotone", "py"],
  ["obsidian-noir", "Obsidian Noir", "mono", 220, "dark", "bold", "oled", "monoPure", "tsx"],
  ["plum-linen", "Plum Linen", "violet", 304, "light", "safe", "linen", "warmVintage", "sh"],
  [
    "atlantic-velvet",
    "Atlantic Velvet",
    "blue",
    224,
    "dark",
    "safe",
    "indigoNight",
    "pastel",
    "json",
  ],

  // ── Page 4 (55..72): 12 Dark / 6 Light ──
  [
    "persimmon-pine",
    "Persimmon Pine",
    "ember",
    24,
    "dark",
    "safe",
    "pineForest",
    "botanical",
    "sql",
  ],
  ["amber-studio", "Amber Studio", "amber", 42, "light", "bold", "pure", "minimalAccent", "toml"],
  ["arctic-beam", "Arctic Beam", "ice", 195, "dark", "bold", "indigoNight", "vividSignal", "ts"],
  ["sage-graphite", "Sage Graphite", "mono", 152, "dark", "safe", "pineForest", "monoTint", "rs"],
  ["cobalt-draft", "Cobalt Draft", "blue", 246, "light", "bold", "mineral", "vividSignal", "py"],
  ["honey-dusk", "Honey Dusk", "amber", 68, "dark", "safe", "velvetPlum", "pastel", "go"],
  ["chartreuse-ink", "Chartreuse Ink", "mint", 96, "dark", "bold", "graphite", "duotone", "css"],
  ["orchid-blush", "Orchid Blush", "violet", 314, "light", "bold", "roseVellum", "jewel", "tsx"],
  ["sapphire-press", "Sapphire Press", "blue", 238, "dark", "bold", "abyssTeal", "split", "sh"],
  ["carmine-ash", "Carmine Ash", "ember", 358, "dark", "safe", "ashInk", "minimalAccent", "json"],
  ["lichen-stone", "Lichen Stone", "mint", 124, "light", "safe", "stonePaper", "editorial", "sql"],
  [
    "fig-espresso",
    "Fig Espresso",
    "violet",
    312,
    "dark",
    "safe",
    "espresso",
    "warmVintage",
    "toml",
  ],
  ["kyanite-night", "Kyanite Night", "ice", 202, "dark", "safe", "titanium", "minimalAccent", "ts"],
  [
    "arctic-blueprint",
    "Arctic Blueprint",
    "mono",
    208,
    "light",
    "safe",
    "mineral",
    "monoTint",
    "rs",
  ],
  [
    "ochre-console",
    "Ochre Console",
    "amber",
    44,
    "dark",
    "safe",
    "graphite",
    "minimalAccent",
    "py",
  ],
  ["matcha-hearth", "Matcha Hearth", "mint", 106, "dark", "safe", "hearth", "botanical", "go"],
  ["apricot-oat", "Apricot Oat", "amber", 36, "light", "safe", "oatParchment", "botanical", "css"],
  ["lapis-vault", "Lapis Vault", "blue", 248, "dark", "bold", "aubergine", "jewel", "tsx"],

  // ── Page 5 (73..90): 11 Dark / 7 Light ──
  [
    "magenta-signal",
    "Magenta Signal",
    "ember",
    322,
    "dark",
    "bold",
    "indigoNight",
    "vividSignal",
    "sh",
  ],
  ["porcelain-tide", "Porcelain Tide", "ice", 184, "light", "bold", "pure", "vividSignal", "json"],
  ["silver-halide", "Silver Halide", "mono", 282, "dark", "safe", "velvetPlum", "monoTint", "sql"],
  ["sage-breeze", "Sage Breeze", "mint", 144, "dark", "safe", "nordicSlate", "pastel", "toml"],
  ["ochre-linen", "Ochre Linen", "amber", 54, "light", "safe", "linen", "editorial", "ts"],
  ["heliotrope-grid", "Heliotrope Grid", "violet", 290, "dark", "bold", "midnight", "split", "rs"],
  ["bering-tide", "Bering Tide", "ice", 178, "dark", "bold", "ashInk", "split", "py"],
  ["peony-mist", "Peony Mist", "ember", 336, "light", "safe", "lavenderMist", "pastel", "go"],
  ["delft-walnut", "Delft Walnut", "blue", 228, "dark", "safe", "espresso", "warmVintage", "css"],
  ["indigo-oat", "Indigo Oat", "blue", 250, "light", "safe", "oatParchment", "warmVintage", "tsx"],
  ["rust-patina", "Rust Patina", "ember", 14, "dark", "safe", "smokedBronze", "warmVintage", "sh"],
  ["mint-draft", "Mint Draft", "mint", 150, "light", "bold", "mineral", "minimalAccent", "json"],
  ["pewter-frame", "Pewter Frame", "mono", 230, "dark", "safe", "ashInk", "monoPure", "sql"],
  ["topaz-midnight", "Topaz Midnight", "amber", 58, "dark", "bold", "midnight", "split", "toml"],
  [
    "wisteria-mist",
    "Wisteria Mist",
    "violet",
    282,
    "light",
    "safe",
    "nordicMist",
    "minimalAccent",
    "ts",
  ],
  ["spruce-ledger", "Spruce Ledger", "mint", 152, "dark", "safe", "titanium", "editorial", "rs"],
  ["gallery-mono", "Gallery Mono", "mono", 225, "light", "safe", "pure", "monoPure", "py"],
  ["orchid-slate", "Orchid Slate", "violet", 300, "dark", "safe", "velvetPlum", "editorial", "go"],

  // ── Page 6 (91..108): 11 Dark / 7 Light ──
  [
    "verdigris-loom",
    "Verdigris Loom",
    "ice",
    172,
    "dark",
    "safe",
    "mossSlate",
    "warmVintage",
    "css",
  ],
  [
    "cinnabar-oat",
    "Cinnabar Oat",
    "ember",
    22,
    "light",
    "safe",
    "oatParchment",
    "minimalAccent",
    "tsx",
  ],
  [
    "blueprint-smoke",
    "Blueprint Smoke",
    "blue",
    214,
    "dark",
    "safe",
    "graphite",
    "minimalAccent",
    "sh",
  ],
  [
    "bronze-monolith",
    "Bronze Monolith",
    "mono",
    68,
    "dark",
    "safe",
    "smokedBronze",
    "monoTint",
    "json",
  ],
  ["lagoon-glaze", "Lagoon Glaze", "ice", 175, "light", "safe", "celadon", "botanical", "sql"],
  [
    "cloud-lavender",
    "Cloud Lavender",
    "violet",
    262,
    "dark",
    "safe",
    "nordicSlate",
    "pastel",
    "toml",
  ],
  ["crimson-ledger", "Crimson Ledger", "ember", 4, "dark", "safe", "titanium", "editorial", "ts"],
  ["clover-press", "Clover Press", "mint", 138, "light", "bold", "washi", "split", "rs"],
  ["burnished-gold", "Burnished Gold", "amber", 78, "dark", "safe", "hearth", "jewel", "py"],
  ["thistle-stone", "Thistle Stone", "violet", 294, "light", "bold", "stonePaper", "split", "go"],
  ["viridian-spark", "Viridian Spark", "mint", 168, "dark", "bold", "midnight", "split", "css"],
  ["stone-draft", "Stone Draft", "mono", 85, "light", "safe", "stonePaper", "monoPure", "tsx"],
  ["violet-foundry", "Violet Foundry", "violet", 272, "dark", "safe", "aubergine", "duotone", "sh"],
  [
    "periwinkle-fog",
    "Periwinkle Fog",
    "blue",
    254,
    "light",
    "safe",
    "lavenderMist",
    "pastel",
    "json",
  ],
  ["frozen-lagoon", "Frozen Lagoon", "ice", 192, "dark", "bold", "graphite", "jewel", "sql"],
  [
    "steel-monochrome",
    "Steel Monochrome",
    "mono",
    218,
    "dark",
    "safe",
    "nordicSlate",
    "monoPure",
    "toml",
  ],
  ["winter-salt", "Winter Salt", "ice", 204, "light", "bold", "stonePaper", "duotone", "ts"],
  ["rose-pewter", "Rose Pewter", "mono", 352, "dark", "bold", "oxblood", "monoTint", "rs"],
];

// Deterministic editorial ordering permutations so Trending, Popular, and New feel distinct & curated.
const buildCatalogItems = (): CatalogThemeItem[] => {
  const total = CATALOG_SPECS.length;
  return CATALOG_SPECS.map((spec, index) => {
    const [id, name, hueTag, hue, appearance, mood, surface, style, specimen] = spec;
    const seed = hashSeed(id, index);
    const overrides = buildEditorialOverrides(hueTag, hue, appearance, mood, surface, style, index);

    // Popular is the default sort and preserves our hand-tuned editorial rhythm (top 18 flagship page-1 first).
    const popularRank = total - index;
    // Legacy Trending rank rotates cleanly by coprime stride (19).
    const trendingRank = total - ((index * 19 + 7) % total);
    // Recent (New) highlights newer wave themes via coprime stride (31).
    const recentRank = total - ((index * 31 + 13) % total);

    return {
      id,
      hueTag,
      specimen,
      trendingRank,
      popularRank,
      recentRank,
      recipe: {
        schema: 1,
        name,
        hue,
        mood,
        seed,
        appearance,
        overrides,
      },
      handle: OFFICIAL_CATALOG_HANDLE,
      likes: 0,
      installs: 0,
    };
  });
};

export const FEED_CATALOG_ITEMS: readonly CatalogThemeItem[] = Object.freeze(buildCatalogItems());

export const FEED_CATALOG_SIZE = FEED_CATALOG_ITEMS.length;

export const findCatalogThemeById = (id: string): CatalogThemeItem | undefined => {
  const target = id.trim().toLowerCase();
  if (!target) return undefined;
  return FEED_CATALOG_ITEMS.find((item) => item.id.toLowerCase() === target);
};

export const findCatalogThemesByHandle = (handle: string): CatalogThemeItem[] => {
  const target = handle.trim().toLowerCase();
  if (!target) return [];
  return FEED_CATALOG_ITEMS.filter((item) => item.handle.toLowerCase() === target);
};
