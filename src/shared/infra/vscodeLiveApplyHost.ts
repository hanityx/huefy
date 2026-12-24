import { parseEncodedRecipe, recipeToSlice } from "@/shared/domain/themeRecipe";
import { defaultTheme, type Theme } from "@/shared/model/models";
import { buildSettingsPayload } from "@/shared/infra/vscode";
import { postApplyThemeToVsCode, type ApplyThemeMessageOptions } from "@/shared/infra/vscodeBridge";

export const applyThemeToVsCodeHost = (
  theme: Theme,
  requestId?: string,
  options?: ApplyThemeMessageOptions,
): boolean => postApplyThemeToVsCode(buildSettingsPayload(theme), requestId, options);

/** Derive a Theme from a base64-encoded recipe (deeplink) and apply it. */
export const themeFromEncodedRecipe = (recipeBase64: string): Theme | null => {
  const recipe = parseEncodedRecipe(recipeBase64);
  if (!recipe) return null;
  const { ui, tokens } = recipeToSlice(recipe);
  return { ...defaultTheme, ui, tokens };
};

export const applyEncodedRecipeToVsCodeHost = (recipeBase64: string): boolean => {
  const theme = themeFromEncodedRecipe(recipeBase64);
  if (!theme) return false;
  applyThemeToVsCodeHost(theme);
  return true;
};
