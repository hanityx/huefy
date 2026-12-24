import { themeToComposerPalette } from "./composerPalette.js";
import {
  appearanceHint,
  defaultTheme,
  tokenKeys,
  type Theme,
  type ThemeAppearance,
  type TokenKey,
} from "../model/models.js";
import { createSeededRng, generateAnchoredThemes } from "./colorRandom.js";

/**
 * Canonical, versioned, serializable theme recipe — the single source of truth
 * for sharing, backend persistence, remix lineage, and multi-editor export.
 *
 * Everything (web composer, VS Code extension, terminal export, future feed)
 * should derive a Theme/palette FROM a recipe, never the reverse, so the same
 * bytes always reproduce the same theme. This is the one shape that is cheap to
 * lock now and expensive to retrofit later — keep it minimal and additive.
 *
 * Generation: hue + mood + seed feed the contrast-guarded harmony engine
 * (`generateAnchoredThemes`); `overrides` layer explicit per-role colours on
 * top (user locks / manual edits). Bump `schema` and add a migration when the
 * shape changes.
 */
export interface ThemeRecipe {
  schema: 1;
  /** Stable id once published (backend). */
  id?: string;
  /** Parent recipe id for remix lineage. */
  parentId?: string | null;
  /** Display name. */
  name?: string;
  /** Base hue 0..360 — the orb angle. */
  hue: number;
  /** Vividness / energy — the orb radius bucket. */
  mood: "safe" | "bold";
  /** Omitted v1 modes still generate dark colors, then infer the mode after overrides. */
  appearance?: ThemeAppearance;
  /** Structure seed — drives spread / per-role L,C variation deterministically. */
  seed: number;
  /** Explicit per-role overrides (locked or hand-edited colours) layered on top. */
  overrides?: Partial<Record<RecipeRole, string>>;
}

export type RecipeRole = "background" | "foreground" | "selection" | "activeLine" | TokenKey;

export type ThemeSlice = Pick<Theme, "ui" | "tokens" | "appearanceHint">;

export const DEFAULT_RECIPE: ThemeRecipe = {
  schema: 1,
  hue: 156,
  mood: "safe",
  appearance: "dark",
  seed: 0x1a2b3c,
};

const UI_ROLES: ReadonlySet<string> = new Set([
  "background",
  "foreground",
  "selection",
  "activeLine",
]);
const RECIPE_ROLE_SET: ReadonlySet<string> = new Set([...UI_ROLES, ...tokenKeys]);
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const MAX_RECIPE_TEXT_CHARS = 96;

const BASE_THEME = {
  tokens: tokenKeys.reduce(
    (acc, key) => {
      acc[key] = { color: "#808080", locked: false };
      return acc;
    },
    {} as Theme["tokens"],
  ),
} as Theme;

const wrapHue = (hue: number) => ((hue % 360) + 360) % 360;

const sanitizeRecipeText = (input: unknown): string | undefined => {
  if (typeof input !== "string") return undefined;
  const normalized = input.trim().slice(0, MAX_RECIPE_TEXT_CHARS);
  return normalized.length > 0 ? normalized : undefined;
};

const sanitizeRecipeParentId = (input: unknown): string | null => {
  if (input === null) return null;
  return sanitizeRecipeText(input) ?? null;
};

export const sanitizeRecipeOverrides = (
  input: unknown,
): Partial<Record<RecipeRole, string>> | undefined => {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;

  const overrides: Partial<Record<RecipeRole, string>> = {};
  for (const [role, value] of Object.entries(input)) {
    if (!RECIPE_ROLE_SET.has(role)) continue;
    if (typeof value !== "string" || !HEX_COLOR_PATTERN.test(value)) continue;
    overrides[role as RecipeRole] = value.toLowerCase();
  }

  return Object.keys(overrides).length > 0 ? overrides : undefined;
};

/** Coerce arbitrary input into a valid recipe (used after parse). */
export const clampRecipe = (input: Partial<ThemeRecipe>): ThemeRecipe => ({
  schema: 1,
  id: sanitizeRecipeText(input.id),
  parentId: sanitizeRecipeParentId(input.parentId),
  name: sanitizeRecipeText(input.name),
  hue: wrapHue(typeof input.hue === "number" ? input.hue : DEFAULT_RECIPE.hue),
  mood: input.mood === "bold" ? "bold" : "safe",
  appearance:
    input.appearance === "light" || input.appearance === "dark" ? input.appearance : undefined,
  seed: (typeof input.seed === "number" ? input.seed : DEFAULT_RECIPE.seed) >>> 0,
  overrides: sanitizeRecipeOverrides(input.overrides),
});

/** Derive the full theme slice (ui + tokens) a recipe describes. */
export const recipeToSlice = (recipe: ThemeRecipe): ThemeSlice => {
  const hue = wrapHue(recipe.hue);
  const { ui, tokens } = generateAnchoredThemes(
    BASE_THEME,
    hue,
    1,
    recipe.mood,
    createSeededRng(recipe.seed >>> 0),
    recipe.appearance ?? DEFAULT_RECIPE.appearance,
  )[0];

  for (const [role, color] of Object.entries(recipe.overrides ?? {})) {
    if (!color) continue;
    if (UI_ROLES.has(role)) {
      ui[role as keyof Theme["ui"]] = color;
    } else if (role in tokens) {
      const key = role as TokenKey;
      tokens[key] = { ...tokens[key], color };
    }
  }
  return { ui, tokens, appearanceHint: appearanceHint(recipe.appearance, ui.background) };
};

export const recipeToTheme = (recipe: ThemeRecipe): Theme => ({
  ...defaultTheme,
  name: recipe.name ?? "Huefy Theme",
  ...recipeToSlice(recipe),
});

/** Flat 14-key palette (the shape the composer chips / CSS vars consume). */
export const recipeToPalette = (recipe: ThemeRecipe) =>
  themeToComposerPalette(recipeToSlice(recipe));

export const serializeRecipe = (recipe: ThemeRecipe): string => JSON.stringify(clampRecipe(recipe));

const encodeUtf8Base64 = (raw: string): string => {
  const bytes = new TextEncoder().encode(raw);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};

const decodeUtf8Base64 = (encoded: string): string => {
  const binary = atob(encoded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
};

export const encodeRecipeParam = (recipe: ThemeRecipe): string =>
  encodeUtf8Base64(serializeRecipe(recipe));

export const parseRecipe = (raw: string): ThemeRecipe | null => {
  try {
    const parsed = JSON.parse(raw) as Partial<ThemeRecipe>;
    if (!parsed || parsed.schema !== 1 || typeof parsed.hue !== "number") {
      return null;
    }
    return clampRecipe(parsed);
  } catch {
    return null;
  }
};

export const parseEncodedRecipe = (encoded: string): ThemeRecipe | null => {
  try {
    return parseRecipe(decodeUtf8Base64(encoded));
  } catch {
    return null;
  }
};
