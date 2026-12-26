import { clampRecipe, type ThemeRecipe } from "@/shared/domain/themeRecipe";

export const PENDING_PUBLISH_RECIPE_KEY = "huefy.pendingPublishRecipe";

export const savePendingPublishRecipe = (recipe: ThemeRecipe) => {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage?.setItem(PENDING_PUBLISH_RECIPE_KEY, JSON.stringify(recipe));
  } catch {
    // Auth still works; the user can click publish again if storage is unavailable.
  }
};

export const takePendingPublishRecipe = (): ThemeRecipe | null => {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage?.getItem(PENDING_PUBLISH_RECIPE_KEY);
    if (!raw) return null;
    window.sessionStorage?.removeItem(PENDING_PUBLISH_RECIPE_KEY);
    return clampRecipe(JSON.parse(raw) as Partial<ThemeRecipe>);
  } catch {
    try {
      window.sessionStorage?.removeItem(PENDING_PUBLISH_RECIPE_KEY);
    } catch {
      // Ignore storage cleanup failures.
    }
    return null;
  }
};
