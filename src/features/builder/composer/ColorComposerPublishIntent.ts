import { clampRecipe, type ThemeRecipe } from "@/shared/domain/themeRecipe";
import { readStorageItem, removeStorageItem, writeStorageItem } from "@/shared/infra/storage";

export const PENDING_PUBLISH_RECIPE_KEY = "huefy.pendingPublishRecipe";

export const savePendingPublishRecipe = (recipe: ThemeRecipe) => {
  writeStorageItem(PENDING_PUBLISH_RECIPE_KEY, JSON.stringify(recipe), "session");
};

export const takePendingPublishRecipe = (): ThemeRecipe | null => {
  const raw = readStorageItem(PENDING_PUBLISH_RECIPE_KEY, "session");
  if (!raw) return null;
  removeStorageItem(PENDING_PUBLISH_RECIPE_KEY, "session");
  try {
    return clampRecipe(JSON.parse(raw) as Partial<ThemeRecipe>);
  } catch {
    return null;
  }
};
