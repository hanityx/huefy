import type { ExtensionDisplayLocale } from "@/shared/model/i18n/types";
import en, { type ExtensionStudioCopyKey } from "./studio-locales/en";
import zhCN from "./studio-locales/zh-CN";
import es from "./studio-locales/es";
import ptBR from "./studio-locales/pt-BR";
import ja from "./studio-locales/ja";
import ko from "./studio-locales/ko";
import { loadDisplayLocale } from "@/shared/infra/storage";
import { type Locale } from "@/shared/model/i18n";

export type { ExtensionStudioCopyKey } from "./studio-locales/en";

type ExtensionStudioCopyParams = Record<string, string | number>;

export const EXTENSION_STUDIO_COPY = {
  en,
  "zh-CN": zhCN,
  es,
  "pt-BR": ptBR,
  ja,
  ko,
} as const satisfies Record<ExtensionDisplayLocale, Record<ExtensionStudioCopyKey, string>>;

export const loadExtensionStudioLocale = loadDisplayLocale;

export const translateExtensionStudio = (
  locale: Locale,
  key: ExtensionStudioCopyKey,
  params: ExtensionStudioCopyParams = {},
) => {
  const template = Object.hasOwn(EXTENSION_STUDIO_COPY, locale)
    ? EXTENSION_STUDIO_COPY[locale as ExtensionDisplayLocale][key]
    : en[key];
  return template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(params[name] ?? ""));
};
