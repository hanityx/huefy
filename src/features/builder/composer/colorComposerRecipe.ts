import type { ComposerPalette } from "@/shared/domain/composerPalette";
import {
  clampRecipe,
  parseEncodedRecipe,
  recipeToPalette,
  type ThemeRecipe,
} from "@/shared/domain/themeRecipe";
import type { ThemeAppearance } from "@/shared/model/models";
import { moodFromRadius } from "@/features/builder/composer/colorComposerLogic";

// Old recipes used sparse overrides as locks; Feed and Share now send a complete
// color snapshot for exact first paint. Only explicit locks should freeze that snapshot.
const remixLocks = (
  recipe: ThemeRecipe,
  palette: ComposerPalette,
  lockedRoles: string | null,
): Partial<ComposerPalette> => {
  const overrides = recipe.overrides ?? {};
  if (Object.keys(overrides).length < Object.keys(palette).length) return overrides;
  const roles = new Set(lockedRoles?.split(","));
  return Object.fromEntries(Object.entries(overrides).filter(([role]) => roles.has(role)));
};

type SavedRemix = { source?: unknown; recipe?: unknown; locks?: unknown };

export function restoreComposerRemix(search: string, saved?: SavedRemix | null) {
  const params = new URLSearchParams(search);
  const source = params.get("recipe");
  if (!source) return null;
  const sourceRecipe = parseEncodedRecipe(source.trim());
  if (!sourceRecipe) return null;
  const restored =
    saved?.source === source && typeof saved.recipe === "string"
      ? parseEncodedRecipe(saved.recipe)
      : null;
  const recipe = restored ?? sourceRecipe;
  const palette = recipeToPalette(recipe);
  const roles = restored && typeof saved?.locks === "string" ? saved.locks : params.get("locks");
  return {
    source,
    sourceRecipe,
    recipe,
    palette,
    locks: remixLocks(recipe, palette, roles),
    resumed: !!restored,
  };
}

// A successful source change ends this URL's Remix session, not unrelated route state.
export function clearActiveRemixFromLocation() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has("recipe")) return;
  url.searchParams.delete("recipe");
  url.searchParams.delete("locks");
  try {
    const state = { ...window.history.state };
    delete state.huefyRemix;
    window.history.replaceState(state, "", url);
  } catch {
    // Restricted history must not prevent local editing.
  }
}

type BuildComposerRecipeInput = {
  hue: number;
  radius: number;
  seed: number;
  name: string;
  parentId: string | null;
  appearance: ThemeAppearance;
  palette: ComposerPalette;
};

export const buildComposerRecipe = ({
  hue,
  radius,
  seed,
  name,
  parentId,
  appearance,
  palette,
}: BuildComposerRecipeInput): ThemeRecipe =>
  clampRecipe({
    schema: 1,
    hue: Math.round(hue),
    mood: moodFromRadius(radius),
    seed,
    name,
    parentId,
    appearance,
    overrides: palette,
  });
