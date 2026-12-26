import type { ComposerPalette } from "@/shared/domain/composerPalette";
import { recipeToPalette, type ThemeRecipe } from "@/shared/domain/themeRecipe";
import {
  appearanceHint,
  defaultTheme,
  lockedRolesOf,
  tokenKeys,
  withLockedRoles,
  withPaletteBase,
  withoutPortableSource,
  type Theme,
  type ThemeRole,
} from "@/shared/model/models";

export const buildPreviewPaletteThemePatch = (theme: Theme, palette: ComposerPalette): Theme => {
  const locked = new Set(lockedRolesOf(theme));
  return {
    ...theme,
    ui: {
      background: locked.has("background") ? theme.ui.background : palette.background,
      foreground: locked.has("foreground") ? theme.ui.foreground : palette.foreground,
      selection: locked.has("selection") ? theme.ui.selection : palette.selection,
      activeLine: locked.has("activeLine") ? theme.ui.activeLine : palette.activeLine,
    },
    tokens: tokenKeys.reduce(
      (acc, key) => {
        acc[key] = { color: locked.has(key) ? theme.tokens[key].color : palette[key] };
        return acc;
      },
      {} as Theme["tokens"],
    ),
  };
};

// The link replaces the source, not the user's typography. Keep the previous
// draft (including locks) untouched in the existing Undo transaction.
export const buildPreviewRemixThemePatch = (
  draft: Theme,
  palette: ComposerPalette,
  source: ThemeRecipe,
  lockedRoles: readonly ThemeRole[] = [],
): Theme => {
  const clean = withLockedRoles(withoutPortableSource(draft), []);
  delete clean.meta.pinId;
  clean.name = source.name?.trim() || defaultTheme.name;
  const sourcePalette = recipeToPalette(source);
  clean.appearanceHint = appearanceHint(source.appearance, sourcePalette.background);
  const original = buildPreviewPaletteThemePatch(clean, sourcePalette);
  return withLockedRoles(
    withPaletteBase(buildPreviewPaletteThemePatch(clean, palette), original),
    lockedRoles,
  );
};
