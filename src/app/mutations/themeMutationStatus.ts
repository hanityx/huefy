import type { MessageKey } from "@/shared/model/i18n";

export type ThemeMutationTranslator = (
  key: MessageKey,
  params?: Record<string, string | number>,
) => string;

export const getPopularThemeAppliedStatus = (t: ThemeMutationTranslator, label: string) =>
  t("status.popularThemeApplied", { label });
