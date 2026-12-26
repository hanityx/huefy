import { useMemo, type RefObject } from "react";
import { detectThemeAppearance } from "@/shared/domain/colorEngine";
import { themeToComposerPalette, type ComposerPalette } from "@/shared/domain/composerPalette";
import type { RecipeRole } from "@/shared/domain/themeRecipe";
import { lockedRolesOf, MAX_PIN_COUNT } from "@/shared/model/models";
import type { BuilderPanelProps } from "./BuilderPanel.types";
import { BuilderPinTray } from "./BuilderPinTray";
import { ColorComposer } from "./composer/ColorComposer";
import type { ColorComposerProps } from "./composer/ColorComposer.types";
import type { BuilderSources } from "./useBuilderSources";

type Props = Pick<
  BuilderPanelProps,
  | "t"
  | "theme"
  | "reference"
  | "pins"
  | "mutations"
  | "previewSession"
  | "portableSource"
  | "comparingOriginal"
  | "onAppearanceChange"
  | "onPreviewActiveChange"
> &
  Pick<ColorComposerProps, "publish" | "publishRef" | "copyRecipeRef" | "portableSourceName"> & {
    sources: BuilderSources;
    editedCount: number;
    activeRoleKey: RecipeRole | null;
    onSelectRole: (role: RecipeRole | null) => void;
    applyPaletteRef: RefObject<((palette: ComposerPalette) => void) | null>;
    floating: boolean;
    onCloseFloating: () => void;
  };

/** Binds the color picker, which the extension also uses, to the web Studio. */
export function BuilderComposer({
  t,
  theme,
  reference,
  pins,
  mutations,
  previewSession,
  portableSource,
  comparingOriginal,
  onAppearanceChange,
  onPreviewActiveChange,
  publish,
  publishRef,
  copyRecipeRef,
  portableSourceName,
  sources,
  editedCount,
  activeRoleKey,
  onSelectRole,
  applyPaletteRef,
  floating,
  onCloseFloating,
}: Props) {
  const palette = useMemo(() => themeToComposerPalette(theme), [theme]);
  const basePalette = useMemo(() => themeToComposerPalette(reference.theme), [reference.theme]);
  const { name } = reference.theme;
  const canDiscard = editedCount > 0 || Object.keys(portableSource.edits).length > 0;
  // Leaving a shared link starts a new session: its parent and locks must not
  // follow a newly imported file, sample or pin until the next reload.
  const inRemix =
    typeof window !== "undefined" && new URLSearchParams(window.location.search).has("recipe");
  const editedKey = editedCount === 1 ? "composer.fromBaseEditedOne" : "composer.fromBaseEdited";

  return (
    <ColorComposer
      key={inRemix ? "remix" : "local"}
      t={t}
      items={sources.quickItems}
      displayNameOverride={sources.activeLabel ?? (theme.name || name)}
      subtitle={
        editedCount > 0
          ? t(editedKey, { name, count: editedCount })
          : t("composer.fromBase", { name })
      }
      portableSourceName={portableSourceName}
      paletteOverride={palette}
      sourceAppearance={detectThemeAppearance(theme)}
      originalPalette={comparingOriginal ? basePalette : undefined}
      discardTarget={
        canDiscard ? { name, palette: basePalette, restore: reference.discardPalette } : undefined
      }
      activeRoleKey={activeRoleKey}
      onSelectRole={onSelectRole}
      lockedRoles={lockedRolesOf(theme)}
      onLockedRolesChange={mutations.setLockedRoles}
      onAppearanceChange={onAppearanceChange}
      onPreviewPalette={previewSession.previewPalette}
      onCommitThemePreview={previewSession.commitThemePreview}
      onPreviewActiveChange={onPreviewActiveChange}
      onPinCurrent={pins.pinCurrent}
      pinDisabled={pins.items.length >= MAX_PIN_COUNT}
      dockPinsSlot={<BuilderPinTray t={t} pins={sources.pins} />}
      publish={publish}
      publishRef={publishRef}
      copyRecipeRef={copyRecipeRef}
      applyExternalPaletteRef={applyPaletteRef}
      floatingControlsOpen={floating}
      onCloseFloatingControls={onCloseFloating}
    />
  );
}
