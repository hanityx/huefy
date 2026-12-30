import { useMemo, type RefObject } from "react";
import { ColorComposer } from "@/features/builder/composer/ColorComposer";
import { detectThemeAppearance } from "@/shared/domain/colorEngine";
import { themeToComposerPalette } from "@/shared/domain/composerPalette";
import type { RecipeRole } from "@/shared/domain/themeRecipe";
import { lockedRolesOf, type Theme } from "@/shared/model/models";
import { Button, cn } from "@/shared/ui";
import type { StudioDraftStore } from "@/extension/drafts/studioDraftStore";
import type { SharedTranslate, StudioStatusModel, StudioTranslate } from "./studioConstants";
import dockStyles from "./ExtensionStudioDock.module.css";
import dockSideStyles from "./ExtensionStudioDockSide.module.css";
import dockResponsiveStyles from "./ExtensionStudioDockResponsive.module.css";

type ExtensionStudioDockProps = {
  dockMountRef: RefObject<HTMLDivElement | null>;
  composerFloating: boolean;
  onCloseFloatingComposer: () => void;
  shortcutsEnabled: boolean;
  editingTheme: Theme;
  sourceTheme: Theme;
  sourceLabel: string;
  changedRoleCount: number;
  compareMode: "edited" | "original";
  activeRoleKey: RecipeRole | null;
  onSelectRole: (role: RecipeRole | null) => void;
  liveEnabled: boolean;
  studioStatus: StudioStatusModel;
  store: StudioDraftStore;
  tx: StudioTranslate;
  sharedT: SharedTranslate;
  onStatusFeedback: (message: string) => void;
};

export function ExtensionStudioDock({
  dockMountRef,
  composerFloating,
  onCloseFloatingComposer,
  shortcutsEnabled,
  editingTheme,
  sourceTheme,
  sourceLabel,
  changedRoleCount,
  compareMode,
  activeRoleKey,
  onSelectRole,
  liveEnabled,
  studioStatus,
  store,
  tx,
  sharedT,
  onStatusFeedback,
}: ExtensionStudioDockProps) {
  const composerPalette = useMemo(() => themeToComposerPalette(editingTheme), [editingTheme]);

  const dockActionButtons = (
    <>
      <Button
        variant="secondary"
        size="sm"
        className={cn(
          dockStyles.liveFixedBtn,
          dockResponsiveStyles.liveFixedBtn,
          liveEnabled && dockStyles.liveFixedBtnOn,
        )}
        aria-pressed={liveEnabled}
        disabled={studioStatus.busy}
        onClick={() => store.setLiveEnabled(!liveEnabled)}
      >
        <span
          className={cn(dockStyles.liveSwitchTrack, liveEnabled && dockStyles.liveSwitchTrackOn)}
          aria-hidden="true"
        >
          <span className={dockStyles.liveSwitchThumb} />
        </span>
        <span>{studioStatus.live.actionLabel}</span>
      </Button>
      <Button
        variant="secondary"
        size="sm"
        className={cn(
          dockStyles.secondaryAction,
          dockSideStyles.secondaryAction,
          dockResponsiveStyles.secondaryAction,
        )}
        disabled={studioStatus.busy}
        title={tx("action.revertHint")}
        onClick={() => store.revertHostTheme()}
      >
        {studioStatus.revertLabel}
      </Button>
      <Button
        variant="primary"
        size="sm"
        className={cn(
          dockStyles.primaryAction,
          dockSideStyles.primaryAction,
          dockResponsiveStyles.primaryAction,
        )}
        disabled={studioStatus.busy}
        onClick={() => {
          const result = store.applyExplicit();
          if (!result.sent && result.reason === "no-changes") {
            onStatusFeedback(tx("status.noChangesToApply"));
          }
        }}
      >
        <span>{studioStatus.applyLabel}</span>
      </Button>
    </>
  );

  return (
    <div
      ref={dockMountRef}
      className={cn(dockStyles.dockMount, dockSideStyles.dockMount, dockResponsiveStyles.dockMount)}
      aria-busy={studioStatus.busy}
    >
      <ColorComposer
        variant="extension"
        floatingControlsOpen={composerFloating}
        onCloseFloatingControls={onCloseFloatingComposer}
        shortcutsEnabled={shortcutsEnabled}
        displayNameOverride={editingTheme.name}
        subtitle={
          changedRoleCount > 0
            ? sharedT(
                changedRoleCount === 1 ? "composer.fromBaseEditedOne" : "composer.fromBaseEdited",
                {
                  name: sourceLabel,
                  count: changedRoleCount,
                },
              )
            : sharedT("composer.fromBase", { name: sourceLabel })
        }
        items={[]}
        paletteOverride={composerPalette}
        sourceAppearance={detectThemeAppearance(editingTheme)}
        originalPalette={
          compareMode === "original" ? themeToComposerPalette(sourceTheme) : undefined
        }
        activeRoleKey={activeRoleKey}
        onSelectRole={onSelectRole}
        lockedRoles={lockedRolesOf(editingTheme)}
        onLockedRolesChange={store.setLockedRoles}
        onPreviewPalette={store.previewPalette}
        onCommitThemePreview={store.commitPalettePreview}
        customActionsSlot={dockActionButtons}
        showShowcaseActions={false}
        t={sharedT}
      />
    </div>
  );
}
