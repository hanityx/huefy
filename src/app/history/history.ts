import { isSameHexColor } from "@/shared/model/hexUtils";
import {
  defaultTheme,
  lockedRolesOf,
  sameLocks,
  tokenKeys,
  type PortableSourceRole,
  type Theme,
} from "@/shared/model/models";

export const PORTABLE_SOURCE_ROLES: readonly PortableSourceRole[] = [
  "background",
  "selection",
  "comment",
];

type PaletteBase = NonNullable<Theme["meta"]["paletteBase"]>;

export const samePaletteColor = (left?: string, right?: string) =>
  left === right || (left !== undefined && right !== undefined && isSameHexColor(left, right));

export const samePaletteBase = (left?: PaletteBase, right?: PaletteBase) => {
  if (left === right) return true;
  if (!left || !right) return false;
  if (left.name !== right.name) return false;
  if (
    left.appearanceHint?.mode !== right.appearanceHint?.mode ||
    left.appearanceHint?.background !== right.appearanceHint?.background
  )
    return false;
  if (!samePaletteColor(left.ui.background, right.ui.background)) return false;
  if (!samePaletteColor(left.ui.foreground, right.ui.foreground)) return false;
  if (!samePaletteColor(left.ui.selection, right.ui.selection)) return false;
  if (!samePaletteColor(left.ui.activeLine, right.ui.activeLine)) return false;
  for (const key of tokenKeys) {
    if (!samePaletteColor(left.tokens[key].color, right.tokens[key].color)) return false;
  }

  return true;
};

export const isThemeVisualEqual = (left: Theme, right: Theme) => {
  if (!samePaletteBase(left, right)) return false;
  if (!sameLocks(left, right)) return false;
  if (left.typography.editorFontFamily !== right.typography.editorFontFamily) return false;
  if (left.typography.editorFontSize !== right.typography.editorFontSize) return false;
  if (left.typography.editorLineHeight !== right.typography.editorLineHeight) return false;
  if (left.typography.editorLigatures !== right.typography.editorLigatures) return false;
  if (left.typography.terminalFontFamily !== right.typography.terminalFontFamily) return false;
  if (left.typography.terminalFontSize !== right.typography.terminalFontSize) return false;
  if (left.typography.terminalLineHeight !== right.typography.terminalLineHeight) return false;

  return true;
};

const isPortableSourceEqual = (
  left: Theme["meta"]["portableSource"],
  right: Theme["meta"]["portableSource"],
): boolean => {
  if (!left && !right) return true;
  if (!left || !right) return false;
  if (left.id !== right.id) return false;
  return PORTABLE_SOURCE_ROLES.every((role) =>
    samePaletteColor(left.edits[role], right.edits[role]),
  );
};

export const isThemeSnapshotEqual = (left: Theme, right: Theme): boolean =>
  isThemeVisualEqual(left, right) &&
  samePaletteBase(left.meta.paletteBase, right.meta.paletteBase) &&
  isPortableSourceEqual(left.meta.portableSource, right.meta.portableSource);

export const hasOwnEdits = (theme: Theme): boolean =>
  lockedRolesOf(theme).length > 0 ||
  !isThemeVisualEqual(theme, {
    ...theme,
    name: defaultTheme.name,
    appearanceHint: defaultTheme.appearanceHint,
    ui: defaultTheme.ui,
    tokens: defaultTheme.tokens,
    typography: defaultTheme.typography,
    ...theme.meta.paletteBase,
  }) ||
  Object.keys(theme.meta.portableSource?.edits ?? {}).length > 0;
