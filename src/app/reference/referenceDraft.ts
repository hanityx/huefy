import { parseVsCodeJsonc, parseVsCodeThemeValue } from "@/shared/infra/vscode";
import { tokenKeys, withLockedRoles, type Theme } from "@/shared/model/models";

export const parseReferenceTheme = (raw: string, fallback: Theme): Theme | null => {
  let parsedRaw: unknown;
  try {
    parsedRaw = parseVsCodeJsonc(raw);
  } catch {
    return null;
  }
  if (!parsedRaw || typeof parsedRaw !== "object" || Array.isArray(parsedRaw)) {
    return null;
  }
  return parseVsCodeThemeValue(parsedRaw, withLockedRoles(fallback, []));
};

// A valid import can still be a no-op. Preserve the current Original in that case.
export const parseChangedReferenceTheme = (raw: string, current: Theme): Theme | null => {
  const parsed = parseReferenceTheme(raw, current);
  if (!parsed || parsed.name !== current.name) return parsed;

  const uiChanged = (Object.keys(current.ui) as Array<keyof Theme["ui"]>).some(
    (key) => parsed.ui[key].toLowerCase() !== current.ui[key].toLowerCase(),
  );
  const tokenChanged = tokenKeys.some(
    (key) => parsed.tokens[key].color.toLowerCase() !== current.tokens[key].color.toLowerCase(),
  );
  return uiChanged || tokenChanged ? parsed : null;
};
