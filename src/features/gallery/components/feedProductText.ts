import { translate, type Locale, type MessageKey } from "@/shared/model/i18n";
import type { ThemeRecipe } from "@/shared/domain/themeRecipe";

export type ProductTranslator = (
  key: MessageKey,
  params?: Record<string, string | number>,
) => string;

export const createProductTranslator =
  (locale: Locale): ProductTranslator =>
  (key, params) =>
    translate(locale, key, params);

export const defaultProductTranslator = createProductTranslator("en");

export const moodLabel = (mood: ThemeRecipe["mood"], t: ProductTranslator) =>
  mood === "bold" ? t("feed.mood.bold") : t("feed.mood.safe");
