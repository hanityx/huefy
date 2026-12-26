import { cloneTheme, defaultTheme, tokenKeys } from "@/shared/model/models";
import type { FineTuneRoleKey } from "@/shared/infra/vscode";
import type { StudioDraftPayload, StudioDraftVariant } from "@/shared/infra/vscodeBridge";
import {
  isPlainObject,
  UI_KEYS,
  validateStudioDraft,
} from "../../../extensions/vscode/src/protocol/studioDraft";

export {
  isPlainObject,
  MAX_STUDIO_SAVED_VARIANTS,
  validateSavedVariant,
  UI_KEYS as UI_ROLES,
} from "../../../extensions/vscode/src/protocol/studioDraft";

export const ALL_FINE_TUNE_ROLES: readonly FineTuneRoleKey[] = [
  ...UI_KEYS.map((role): FineTuneRoleKey => `ui.${role}`),
  ...tokenKeys.map((key): FineTuneRoleKey => `token.${key}`),
];

export const validateStudioDraftPayload = (raw: unknown): StudioDraftPayload | null => {
  const result = validateStudioDraft(raw);
  return result.ok ? result.draft : null;
};

// Only old webview caches may omit non-color fields. Never repair a host response
// (or invent a new revision) before the user has had a chance to retry the read.
export function readCachedDraft(raw: unknown): StudioDraftPayload | null {
  if (!isPlainObject(raw) || raw.version !== 1) return null;
  const saved = validateStudioDraftPayload(raw);
  if (saved) return saved;

  const time = Date.now();
  const restoreTheme = (theme: unknown) => {
    if (!isPlainObject(theme)) return theme;
    const meta = isPlainObject(theme.meta) ? theme.meta : {};
    const createdAt = meta.createdAt ?? time;
    return {
      ...theme,
      typography: {
        ...defaultTheme.typography,
        ...(isPlainObject(theme.typography) ? theme.typography : {}),
      },
      meta: { createdAt, updatedAt: meta.updatedAt ?? createdAt },
    };
  };
  const editing = raw.editingTheme;
  const meta = isPlainObject(editing) && isPlainObject(editing.meta) ? editing.meta : {};
  return validateStudioDraftPayload({
    ...raw,
    sourceTheme: restoreTheme(raw.sourceTheme),
    editingTheme: restoreTheme(editing),
    updatedAt: raw.updatedAt === undefined ? (meta.updatedAt ?? time) : raw.updatedAt,
    savedVariants: Array.isArray(raw.savedVariants)
      ? raw.savedVariants.map((v: unknown) =>
          isPlainObject(v)
            ? {
                ...v,
                theme: restoreTheme(v.theme),
                sourceTheme: restoreTheme(v.sourceTheme),
                updatedAt: v.updatedAt ?? time,
              }
            : v,
        )
      : raw.savedVariants,
  });
}

export const serializeStudioDraftExport = (draft: StudioDraftPayload): string =>
  JSON.stringify(draft, null, 2);

export const cloneVariant = (variant: StudioDraftVariant): StudioDraftVariant => ({
  ...variant,
  theme: cloneTheme(variant.theme),
  ...(variant.sourceTheme ? { sourceTheme: cloneTheme(variant.sourceTheme) } : {}),
});

export const cloneVariants = (variants: StudioDraftVariant[]): StudioDraftVariant[] =>
  variants.map(cloneVariant);
