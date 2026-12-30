import {
  lockedRolesOf,
  tokenKeys,
  type Theme,
  type ThemeAppearance,
  type ThemeRole,
  type TokenKey,
} from "../model/models.js";
import {
  enforceContrast,
  getContrastRatio,
  hexToOklch,
  normalizeHex,
  oklchToHex,
  randomWithin,
  adjustOklch,
  clampHue,
  type RandomSource,
} from "./colorMath.js";

// Random theme generation is kept pure and host-agnostic so browser preview and
// VS Code apply flows can share the same palette logic without extra coupling.
type Palette = {
  accent: number;
  secondary: number;
  warm: number;
  cool: number;
  neutral: number;
  error: number;
};

type RandomizedThemeSlice = {
  ui: Theme["ui"];
  tokens: Theme["tokens"];
};

const randomDirection = (rng: RandomSource) => (rng() < 0.5 ? -1 : 1);

const isWarmEditorHue = (hue: number) => {
  const normalized = clampHue(hue);
  return normalized <= 70 || normalized >= 330;
};

const pickBackgroundChroma = (
  hue: number,
  lightAppearance: boolean,
  vivid: boolean,
  rng: RandomSource,
) => {
  const warmHue = isWarmEditorHue(hue);

  // Red and amber read louder on large editor canvases than cool hues. Keep
  // the background calm and let syntax tokens carry the hue identity.
  if (lightAppearance) {
    if (warmHue) {
      return randomWithin(vivid ? 0.012 : 0.006, vivid ? 0.04 : 0.024, rng);
    }
    return vivid ? randomWithin(0.025, 0.075, rng) : randomWithin(0.015, 0.045, rng);
  }

  if (warmHue) {
    return randomWithin(vivid ? 0.024 : 0.014, vivid ? 0.07 : 0.04, rng);
  }

  return vivid ? randomWithin(0.05, 0.13, rng) : randomWithin(0.03, 0.08, rng);
};

// Deterministic PRNG (mulberry32) so the composer orb can steer the harmony
// engine reproducibly: the same seed + hue always derives the same theme, which
// makes dragging the orb a smooth rotation of one structure rather than noise.
export const createSeededRng = (seed: number): RandomSource => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const buildPalette = (background: string, mode: "safe" | "bold", rng: RandomSource): Palette => {
  const baseHue = clampHue(
    hexToOklch(background, { l: 0.12, c: 0.03, h: randomWithin(0, 360, rng) }).h,
  );
  const spread = mode === "safe" ? randomWithin(28, 56, rng) : randomWithin(18, 92, rng);
  const direction = randomDirection(rng);
  const accent = clampHue(baseHue + direction * spread);
  const secondary = clampHue(accent + randomWithin(20, 44, rng) * randomDirection(rng));

  return {
    accent,
    secondary,
    warm: clampHue(accent + randomWithin(34, 72, rng)),
    cool: clampHue(accent - randomWithin(30, 68, rng)),
    neutral: clampHue(baseHue + randomWithin(-10, 10, rng)),
    error: clampHue(randomWithin(8, 28, rng)),
  };
};

const tokenHueFamily: Record<TokenKey, keyof Palette> = {
  keyword: "accent",
  string: "warm",
  number: "secondary",
  comment: "neutral",
  type: "cool",
  function: "accent",
  variable: "neutral",
  operator: "neutral",
  property: "cool",
  error: "error",
};

const pickTokenChroma = (key: TokenKey, mode: "safe" | "bold", rng: RandomSource) => {
  const vivid = mode === "bold";
  switch (key) {
    case "comment":
      return randomWithin(vivid ? 0.02 : 0.015, vivid ? 0.07 : 0.045, rng);
    case "variable":
    case "operator":
      return randomWithin(vivid ? 0.035 : 0.02, vivid ? 0.1 : 0.06, rng);
    case "error":
      return randomWithin(vivid ? 0.16 : 0.12, vivid ? 0.26 : 0.18, rng);
    default:
      return randomWithin(vivid ? 0.11 : 0.07, vivid ? 0.22 : 0.15, rng);
  }
};

const pickTokenLightness = (
  backgroundL: number,
  key: TokenKey,
  mode: "safe" | "bold",
  rng: RandomSource,
) => {
  const darkBg = backgroundL < 0.5;
  const vivid = mode === "bold";

  if (darkBg) {
    switch (key) {
      case "comment":
        return randomWithin(vivid ? 0.5 : 0.54, vivid ? 0.72 : 0.68, rng);
      case "variable":
      case "operator":
        return randomWithin(vivid ? 0.72 : 0.78, 0.9, rng);
      case "error":
        return randomWithin(vivid ? 0.62 : 0.68, vivid ? 0.84 : 0.8, rng);
      default:
        return randomWithin(vivid ? 0.64 : 0.7, vivid ? 0.88 : 0.86, rng);
    }
  }

  switch (key) {
    case "comment":
      return randomWithin(vivid ? 0.3 : 0.34, vivid ? 0.54 : 0.5, rng);
    case "variable":
    case "operator":
      return randomWithin(vivid ? 0.12 : 0.14, vivid ? 0.3 : 0.28, rng);
    case "error":
      return randomWithin(vivid ? 0.18 : 0.22, vivid ? 0.42 : 0.38, rng);
    default:
      return randomWithin(vivid ? 0.14 : 0.16, vivid ? 0.38 : 0.34, rng);
  }
};

const randomizeTokensFromPalette = (
  tokens: Theme["tokens"],
  background: string,
  mode: "safe" | "bold",
  palette: Palette,
  allowLowerContrastFor?: (key: TokenKey) => boolean,
  rng: RandomSource = Math.random,
  lockedRoles?: ReadonlySet<ThemeRole>,
): Theme["tokens"] => {
  const bgL = hexToOklch(background, { l: 0.12, c: 0.03, h: 0 }).l;
  const next = { ...tokens };

  tokenKeys.forEach((key) => {
    const current = tokens[key];
    if (lockedRoles?.has(key)) {
      next[key] = { ...current };
      return;
    }

    const hueBase = palette[tokenHueFamily[key]];
    const hueJitter = mode === "safe" ? randomWithin(-8, 8, rng) : randomWithin(-16, 16, rng);
    const candidate = oklchToHex({
      l: pickTokenLightness(bgL, key, mode, rng),
      c: pickTokenChroma(key, mode, rng),
      h: hueBase + hueJitter,
    });
    const allowLower = allowLowerContrastFor ? allowLowerContrastFor(key) : key === "comment";

    next[key] = {
      ...current,
      color: enforceContrast(candidate, background, allowLower ? 3.2 : 4.5, allowLower),
    };
  });

  return next;
};

const harmonizeUiFromPalette = (
  ui: Theme["ui"],
  background: string,
  mode: "safe" | "bold",
  palette: Palette,
  rng: RandomSource,
): Theme["ui"] => {
  const backgroundOklch = hexToOklch(background, { l: 0.12, c: 0.03, h: 0 });
  const bgL = backgroundOklch.l;
  const bgC = backgroundOklch.c;
  const darkBg = bgL < 0.5;
  const vivid = mode === "bold";

  const activeLine = oklchToHex({
    l: darkBg
      ? bgL + randomWithin(vivid ? 0.06 : 0.04, vivid ? 0.1 : 0.07, rng)
      : bgL - randomWithin(0.05, 0.08, rng),
    c: bgC + (vivid ? randomWithin(0.025, 0.05, rng) : randomWithin(0.012, 0.03, rng)),
    h: palette.neutral,
  });

  const selection = oklchToHex({
    l: darkBg
      ? bgL + randomWithin(vivid ? 0.12 : 0.09, vivid ? 0.2 : 0.15, rng)
      : bgL - randomWithin(0.12, 0.2, rng),
    c: bgC + (vivid ? randomWithin(0.05, 0.08, rng) : randomWithin(0.03, 0.055, rng)),
    h: palette.secondary,
  });

  const fgSeed = oklchToHex({
    l: darkBg ? randomWithin(0.84, 0.93, rng) : randomWithin(0.1, 0.2, rng),
    c: randomWithin(0.01, 0.035, rng),
    h: palette.neutral,
  });

  return {
    ...ui,
    foreground: enforceContrast(normalizeHex(ui.foreground, fgSeed), background, 7),
    activeLine,
    selection,
  };
};

const hueDistance = (a: number, b: number) => {
  const diff = Math.abs(clampHue(a) - clampHue(b));
  return Math.min(diff, 360 - diff);
};

const SCORE_WEIGHTS = {
  contrast: {
    foreground: 2.6,
    selection: 1.4,
    activeLine: 1.2,
    keyword: 1.2,
    string: 1.1,
    number: 1,
    property: 1,
    error: 1.2,
    comment: 0.7,
  },
  // Larger hue spread keeps core syntax families visually distinct.
  hueSpreadDivisor: 55,
  vividness: {
    reward: 10,
    keywordFloor: 0.06,
    stringFloor: 0.05,
    propertyFloor: 0.05,
    keywordPenalty: 20,
    stringPenalty: 18,
    propertyPenalty: 18,
  },
  penalties: {
    commentContrastFloor: 3,
    commentContrastPenalty: 1.8,
    selectionContrastFloor: 1.35,
    selectionContrastPenalty: 4,
    selectionDistanceFloor: 0.08,
    selectionDistancePenalty: 28,
    activeLineContrastFloor: 1.1,
    activeLineContrastPenalty: 3,
    activeLineDistanceFloor: 0.04,
    activeLineDistancePenalty: 24,
  },
} as const;

// Score candidates after generation so we can keep the exported API simple
// without leaking palette heuristics into the app layer.
const scoreRandomizedTheme = (themeSlice: RandomizedThemeSlice) => {
  const bg = themeSlice.ui.background;
  const fgContrast = getContrastRatio(themeSlice.ui.foreground, bg);
  const selectionContrast = getContrastRatio(themeSlice.ui.selection, bg);
  const activeLineContrast = getContrastRatio(themeSlice.ui.activeLine, bg);
  const commentContrast = getContrastRatio(themeSlice.tokens.comment.color, bg);
  const keywordContrast = getContrastRatio(themeSlice.tokens.keyword.color, bg);
  const stringContrast = getContrastRatio(themeSlice.tokens.string.color, bg);
  const numberContrast = getContrastRatio(themeSlice.tokens.number.color, bg);
  const propertyContrast = getContrastRatio(themeSlice.tokens.property.color, bg);
  const errorContrast = getContrastRatio(themeSlice.tokens.error.color, bg);

  const backgroundOklch = hexToOklch(bg);
  const keywordOklch = hexToOklch(themeSlice.tokens.keyword.color);
  const stringOklch = hexToOklch(themeSlice.tokens.string.color);
  const numberOklch = hexToOklch(themeSlice.tokens.number.color);
  const propertyOklch = hexToOklch(themeSlice.tokens.property.color);
  const selectionOklch = hexToOklch(themeSlice.ui.selection);
  const activeLineOklch = hexToOklch(themeSlice.ui.activeLine);

  const hueSpread =
    hueDistance(keywordOklch.h, stringOklch.h) +
    hueDistance(keywordOklch.h, propertyOklch.h) +
    hueDistance(stringOklch.h, numberOklch.h);

  const commentPenalty =
    Math.max(0, SCORE_WEIGHTS.penalties.commentContrastFloor - commentContrast) *
    SCORE_WEIGHTS.penalties.commentContrastPenalty;
  const selectionPenalty =
    Math.max(0, SCORE_WEIGHTS.penalties.selectionContrastFloor - selectionContrast) *
      SCORE_WEIGHTS.penalties.selectionContrastPenalty +
    Math.max(
      0,
      SCORE_WEIGHTS.penalties.selectionDistanceFloor -
        Math.abs(selectionOklch.l - backgroundOklch.l),
    ) *
      SCORE_WEIGHTS.penalties.selectionDistancePenalty;
  const activeLinePenalty =
    Math.max(0, SCORE_WEIGHTS.penalties.activeLineContrastFloor - activeLineContrast) *
      SCORE_WEIGHTS.penalties.activeLineContrastPenalty +
    Math.max(
      0,
      SCORE_WEIGHTS.penalties.activeLineDistanceFloor -
        Math.abs(activeLineOklch.l - backgroundOklch.l),
    ) *
      SCORE_WEIGHTS.penalties.activeLineDistancePenalty;
  const lowVividPenalty =
    Math.max(0, SCORE_WEIGHTS.vividness.keywordFloor - keywordOklch.c) *
      SCORE_WEIGHTS.vividness.keywordPenalty +
    Math.max(0, SCORE_WEIGHTS.vividness.stringFloor - stringOklch.c) *
      SCORE_WEIGHTS.vividness.stringPenalty +
    Math.max(0, SCORE_WEIGHTS.vividness.propertyFloor - propertyOklch.c) *
      SCORE_WEIGHTS.vividness.propertyPenalty;

  return (
    fgContrast * SCORE_WEIGHTS.contrast.foreground +
    selectionContrast * SCORE_WEIGHTS.contrast.selection +
    activeLineContrast * SCORE_WEIGHTS.contrast.activeLine +
    keywordContrast * SCORE_WEIGHTS.contrast.keyword +
    stringContrast * SCORE_WEIGHTS.contrast.string +
    numberContrast * SCORE_WEIGHTS.contrast.number +
    propertyContrast * SCORE_WEIGHTS.contrast.property +
    errorContrast * SCORE_WEIGHTS.contrast.error +
    commentContrast * SCORE_WEIGHTS.contrast.comment +
    hueSpread / SCORE_WEIGHTS.hueSpreadDivisor +
    (keywordOklch.c + stringOklch.c + propertyOklch.c + numberOklch.c) *
      SCORE_WEIGHTS.vividness.reward -
    commentPenalty -
    selectionPenalty -
    activeLinePenalty -
    lowVividPenalty
  );
};

export const buildRandomUi = (
  mode: "safe" | "bold" = "safe",
  rng: RandomSource = Math.random,
  anchorHue?: number,
  appearance: ThemeAppearance = "dark",
): Theme["ui"] => {
  const vivid = mode === "bold";
  const lightAppearance = appearance === "light";
  // When an anchor hue is supplied (composer orb), keep the dominant background
  // hue in that family with only a small jitter; harmony spread still varies the
  // accent so candidates differ in structure, not in the colour you steered to.
  const baseHue =
    anchorHue == null ? randomWithin(0, 360, rng) : clampHue(anchorHue + randomWithin(-7, 7, rng));
  const baseLight = lightAppearance
    ? vivid
      ? randomWithin(0.84, 0.92, rng)
      : randomWithin(0.9, 0.96, rng)
    : vivid
      ? randomWithin(0.08, 0.18, rng)
      : randomWithin(0.1, 0.16, rng);
  const baseChroma = pickBackgroundChroma(baseHue, lightAppearance, vivid, rng);

  const background = oklchToHex({ l: baseLight, c: baseChroma, h: baseHue });
  const selection = oklchToHex({
    l:
      baseLight +
      (lightAppearance
        ? -randomWithin(vivid ? 0.14 : 0.1, vivid ? 0.22 : 0.16, rng)
        : randomWithin(vivid ? 0.12 : 0.08, vivid ? 0.2 : 0.13, rng)),
    c: baseChroma + randomWithin(vivid ? 0.04 : 0.02, vivid ? 0.09 : 0.05, rng),
    h: baseHue + randomWithin(vivid ? -18 : -10, vivid ? 18 : 10, rng),
  });
  const activeLine = oklchToHex({
    l:
      baseLight +
      (lightAppearance
        ? -randomWithin(vivid ? 0.06 : 0.04, vivid ? 0.1 : 0.07, rng)
        : randomWithin(vivid ? 0.05 : 0.03, vivid ? 0.09 : 0.06, rng)),
    c: baseChroma + randomWithin(0, vivid ? 0.02 : 0.01, rng),
    h: baseHue + randomWithin(-8, 8, rng),
  });
  const fgSeed = oklchToHex({
    l: lightAppearance ? randomWithin(0.1, 0.2, rng) : randomWithin(0.82, 0.92, rng),
    c: randomWithin(0.01, vivid ? 0.05 : 0.035, rng),
    h: baseHue + randomWithin(vivid ? -18 : -12, vivid ? 18 : 12, rng),
  });

  return {
    background,
    foreground: enforceContrast(fgSeed, background, 7),
    selection,
    activeLine,
  };
};

/**
 * Generate `count` harmonious theme candidates anchored to a hue (the composer
 * orb's angle). Each candidate shares the steered hue family but varies in
 * spread / lightness / chroma, so they read as distinct-but-related options.
 * Sorted best-first by the same scorer the random button uses, and every
 * candidate is contrast-guarded via randomizeTokensFromPalette → enforceContrast.
 */
export const generateAnchoredThemes = (
  theme: Theme,
  anchorHue: number,
  count: number,
  mode: "safe" | "bold",
  rng: RandomSource = Math.random,
  appearance: ThemeAppearance = "dark",
): RandomizedThemeSlice[] => {
  const locked = new Set(lockedRolesOf(theme));
  const out: RandomizedThemeSlice[] = [];
  for (let i = 0; i < count; i += 1) {
    const ui = buildRandomUi(mode, rng, anchorHue, appearance);
    const palette = buildPalette(ui.background, mode, rng);
    const harmonizedUi = harmonizeUiFromPalette(ui, ui.background, mode, palette, rng);
    const tokens = randomizeTokensFromPalette(
      theme.tokens,
      harmonizedUi.background,
      mode,
      palette,
      undefined,
      rng,
      locked,
    );
    out.push({ ui: harmonizedUi, tokens });
  }
  out.sort((a, b) => scoreRandomizedTheme(b) - scoreRandomizedTheme(a));
  return out;
};

export const applyGlobalAdjust = (
  tokens: Theme["tokens"],
  background: string,
  mode: "vivid" | "soft",
  lockedRoles?: Iterable<ThemeRole>,
): Theme["tokens"] => {
  const locked = lockedRoles ? new Set(lockedRoles) : null;
  const next = { ...tokens };

  tokenKeys.forEach((key) => {
    const current = tokens[key];
    if (locked?.has(key)) {
      next[key] = { ...current };
      return;
    }

    const vivid = mode === "vivid";
    const adjusted = adjustOklch(current.color, {
      dl: vivid ? -0.02 : 0.02,
      dc: vivid ? 0.05 : -0.05,
    });

    next[key] = {
      ...current,
      color: enforceContrast(
        adjusted,
        background,
        key === "comment" ? 3.2 : 4.5,
        key === "comment",
      ),
    };
  });

  return next;
};
