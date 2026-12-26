import { useCallback, useEffect, useId, useRef, type ReactNode } from "react";
import { parseEncodedRecipe, recipeToTheme } from "@/shared/domain/themeRecipe";
import type { StudioDraftStore } from "@/extension/drafts/studioDraftStore";
import { Toast } from "@/shared/ui";
import { useDockSheet } from "@/shared/ui/useDockSheet";
import { useUndoRedoHotkeys } from "@/shared/ui/useUndoRedoHotkeys";
import { CodePreviewCanvas } from "./CodePreviewCanvas";
import { ExtensionFontSwitcher } from "./ExtensionFontSwitcher";
import { ExtensionSourcePicker } from "./ExtensionSourcePicker";
import { ExtensionStudioDock } from "./studio/ExtensionStudioDock";
import { ExtensionStudioDockTools } from "./studio/ExtensionStudioDockTools";
import { ExtensionStudioBanners, ExtensionStudioHeader } from "./studio/ExtensionStudioHeader";
import { sheetInitialFocus, type DeeplinkRecipe, type ExtSheet } from "./studio/studioConstants";
import { useExtensionHostBridge } from "./studio/useExtensionHostBridge";
import {
  useDeeplinkAckSync,
  useExtensionEscapeKey,
  useExtensionFloatingComposer,
  usePauseOnViewSwitch,
  useStatusFeedbackTimer,
  useToolbarSheetOffset,
} from "./studio/useExtensionStudioEffects";
import {
  buildExportHandlers,
  useExtensionSourcePicker,
  useExtensionStudioState,
} from "./studio/useExtensionStudioState";
import styles from "./ExtensionStudio.module.css";

type ExtensionStudioProps = {
  isActive?: boolean;
  deeplinkRecipe?: DeeplinkRecipe | null;
  onConsumeDeeplinkRecipe?: (commandId: string, hostCommandId?: string) => void;
  navigation?: ReactNode;
  draftStore?: StudioDraftStore;
};

export function ExtensionStudio({
  isActive = true,
  deeplinkRecipe = null,
  onConsumeDeeplinkRecipe,
  navigation,
  draftStore,
}: ExtensionStudioProps = {}) {
  const studio = useExtensionStudioState(draftStore);
  const { store, state, tx, sharedT, statusFeedback, setStatusFeedback } = studio;

  const {
    activeSheet,
    bodyRef: sheetBodyRef,
    regionRef: sheetRegionRef,
    openSheet,
    closeSheet,
  } = useDockSheet<ExtSheet>(sheetInitialFocus);
  const sheetId = useId();

  const toolbarRef = useRef<HTMLElement | null>(null);
  const sourceRegionRef = useRef<HTMLDivElement | null>(null);
  const dockRailRef = useRef<HTMLDivElement | null>(null);
  const dockMountRef = useRef<HTMLDivElement | null>(null);
  const pendingDeeplinkRef = useRef<{ requestId: string; name: string } | null>(null);

  const picker = useExtensionSourcePicker({
    store,
    snapshotStatus: state.snapshotImport.status,
    editingTheme: studio.editingTheme,
    sourceRegionRef,
    tx,
    setStatusFeedback,
  });

  useUndoRedoHotkeys({
    enabled: isActive && !picker.pickerOpen,
    onUndo: studio.undo,
    onRedo: studio.redo,
  });

  const { setPickerOpen } = picker;
  const handleOpenFloatingComposer = useCallback(() => {
    closeSheet();
    setPickerOpen(false);
  }, [closeSheet, setPickerOpen]);

  const { composerFloating, closeFloatingComposer, dismissFloatingComposer } =
    useExtensionFloatingComposer({
      isActive,
      dockMountRef,
      onOpenFloating: handleOpenFloatingComposer,
    });

  const hostBridge = useExtensionHostBridge({ store, tx, setStatusFeedback });

  useToolbarSheetOffset(activeSheet, toolbarRef, sheetRegionRef);
  useStatusFeedbackTimer(statusFeedback, setStatusFeedback);
  usePauseOnViewSwitch(isActive, store);
  useExtensionEscapeKey({
    isActive,
    activeSheet,
    pickerOpen: picker.pickerOpen,
    composerFloating,
    closeSourcePicker: picker.closeSourcePicker,
    closeSheet,
    closeFloatingComposer,
  });
  useDeeplinkAckSync({ store, pendingDeeplinkRef, tx, setStatusFeedback });

  const applyIncomingRecipe = useCallback(
    (recipeParam: string, commandId?: string, hostCommandId?: string) => {
      const markConsumed = () => commandId && onConsumeDeeplinkRecipe?.(commandId, hostCommandId);
      const next = parseEncodedRecipe(recipeParam);
      if (!next) {
        pendingDeeplinkRef.current = null;
        markConsumed();
        setStatusFeedback(tx("status.invalidRecipe"));
        return;
      }
      const nextTheme = recipeToTheme(next);
      const result = store.applyDeeplinkTheme(nextTheme, {
        onDispatched: (dispatched) => {
          if (!dispatched.queued) {
            markConsumed();
          }
          if (!hostBridge.mountedRef.current) return;
          if (dispatched.sent && dispatched.requestId) {
            pendingDeeplinkRef.current = {
              requestId: dispatched.requestId,
              name: nextTheme.name,
            };
            setStatusFeedback(tx("action.applying"));
          } else {
            pendingDeeplinkRef.current = null;
            setStatusFeedback(tx("state.hostUnknown"));
          }
        },
      });
      if (result.queued) setStatusFeedback(tx("action.applying"));
    },
    [hostBridge.mountedRef, onConsumeDeeplinkRecipe, setStatusFeedback, store, tx],
  );

  useEffect(() => {
    if (!deeplinkRecipe) return;
    let active = true;
    queueMicrotask(() => {
      if (active) {
        applyIncomingRecipe(
          deeplinkRecipe.recipe,
          deeplinkRecipe.commandId,
          deeplinkRecipe.hostCommandId,
        );
      }
    });
    return () => {
      active = false;
    };
  }, [applyIncomingRecipe, deeplinkRecipe]);

  const exportHandlers = buildExportHandlers({
    store,
    editingTheme: studio.editingTheme,
    tx,
    sharedT,
    copyWithHostAck: hostBridge.copyWithHostAck,
  });

  return (
    <div
      className={`${styles.studio} ${composerFloating ? styles.studioComposerFloating : ""}`}
      data-route="extension-studio"
      data-composer-layout={composerFloating ? "side" : "dock"}
      data-dock-sheet={activeSheet ? "open" : undefined}
    >
      <ExtensionStudioHeader
        toolbarRef={toolbarRef}
        sourceRegionRef={sourceRegionRef}
        navigation={navigation}
        sourceLabel={studio.sourceLabel}
        pickerOpen={picker.pickerOpen}
        isSnapshotLoading={state.snapshotImport.status === "loading"}
        studioStatus={studio.studioStatus}
        liveEnabled={state.hostApply.liveEnabled}
        canUndo={state.canUndo}
        canRedo={state.canRedo}
        compareMode={studio.compareMode}
        changedCount={studio.changedCount}
        tx={tx}
        sharedT={sharedT}
        onTogglePicker={picker.togglePicker}
        onUndo={studio.undo}
        onRedo={studio.redo}
        onCompareModeChange={studio.setCompareMode}
        onResetDraft={() => store.resetEditingToSource()}
      />

      {picker.pickerOpen ? (
        <ExtensionSourcePicker
          isActive={isActive}
          installedThemes={state.installedThemes}
          sourceId={state.source.id}
          tab={picker.pickerTab}
          setTab={picker.setPickerTab}
          locale={studio.locale}
          tx={tx}
          onClose={picker.closeSourcePicker}
          onRequestThemes={picker.requestPickerThemes}
          onUseActive={() => picker.requestPickerSource(null)}
          onCommit={picker.commitPickerItem}
        />
      ) : null}

      <ExtensionStudioBanners
        failedSourceLoad={picker.failedSourceLoad}
        hostMismatch={state.hostApply.mismatch}
        recovery={studio.studioStatus.recovery}
        busy={studio.studioStatus.busy}
        tx={tx}
        onRetrySourceLoad={picker.requestPickerSource}
        onApplyFullPreview={() => store.applyExplicit({ forceFullPreview: true })}
        onUseActiveTheme={() => picker.requestPickerSource(null)}
        onRecover={studio.handleRecovery}
        onExportDraftJson={exportHandlers.handleExportDraftJson}
      />

      <div className={styles.stageArea}>
        <div className={styles.workspace}>
          <CodePreviewCanvas
            theme={studio.previewTheme}
            onSelectToken={studio.setActiveRoleKey}
            previewAriaLabel={tx("preview.aria")}
            terminalTabLabel={sharedT("export.category.terminal")}
            terminalPreviewAriaLabel={sharedT("preview.terminalTitle")}
            viewTabsAriaLabel={sharedT("preview.shell.viewTabsAria")}
            fontFamily={hostBridge.activeEditorFont}
            fontControl={
              hostBridge.showFontSwitcher ? (
                <ExtensionFontSwitcher
                  fonts={hostBridge.installedFonts}
                  activeFont={hostBridge.activeEditorFont}
                  loading={hostBridge.fontsLoading}
                  canRestoreOriginal={hostBridge.canRestoreEditorFont}
                  label={tx("font.switcherLabel")}
                  defaultLabel={tx("font.defaultLabel")}
                  loadingLabel={tx("font.loading")}
                  emptyLabel={tx("font.empty")}
                  searchPlaceholder={tx("font.searchPlaceholder")}
                  restoreLabel={tx("font.restoreOriginal")}
                  avoidBottomRef={composerFloating ? undefined : dockRailRef}
                  onOpen={hostBridge.handleOpenFontMenu}
                  onSelectFont={hostBridge.handleSelectEditorFont}
                  onRestoreOriginal={hostBridge.handleRestoreEditorFont}
                />
              ) : null
            }
          />
        </div>

        <ExtensionStudioDock
          dockMountRef={dockMountRef}
          composerFloating={composerFloating}
          onCloseFloatingComposer={closeFloatingComposer}
          shortcutsEnabled={isActive && !picker.pickerOpen}
          editingTheme={studio.editingTheme}
          sourceTheme={studio.sourceTheme}
          sourceLabel={studio.sourceLabel}
          changedRoleCount={studio.changedRoleSet.size}
          compareMode={studio.compareMode}
          activeRoleKey={studio.activeRoleKey}
          onSelectRole={studio.setActiveRoleKey}
          liveEnabled={state.hostApply.liveEnabled}
          studioStatus={studio.studioStatus}
          store={store}
          tx={tx}
          sharedT={sharedT}
          onStatusFeedback={setStatusFeedback}
        />
      </div>

      <ExtensionStudioDockTools
        activeSheet={activeSheet}
        sheetId={sheetId}
        sheetRegionRef={sheetRegionRef}
        sheetBodyRef={sheetBodyRef}
        dockRailRef={dockRailRef}
        changedCount={studio.changedCount}
        editingTheme={studio.editingTheme}
        sourceTheme={studio.sourceTheme}
        cvdSimulatedTheme={studio.cvdSimulatedTheme}
        changedRoleSet={studio.changedRoleSet}
        hasChangesFromSource={state.editing.hasChangesFromSource}
        savedVariants={state.savedVariants}
        activeRoleKey={studio.activeRoleKey}
        wcagTarget={studio.wcagTarget}
        colorBlindMode={studio.colorBlindMode}
        locale={studio.locale}
        tx={tx}
        sharedT={sharedT}
        onOpenSheet={openSheet}
        onCloseSheet={closeSheet}
        onDismissFloatingComposer={dismissFloatingComposer}
        onSelectRole={studio.setActiveRoleKey}
        onSetTokenColor={store.setTokenColor}
        onSetUiColor={store.setUiColor}
        onWcagTargetChange={studio.setWcagTarget}
        onColorBlindModeChange={studio.setColorBlindMode}
        onApplyTheme={store.setEditingTheme}
        onResetToSource={store.resetEditingToSource}
        onCopySettings={exportHandlers.handleCopySettings}
        onCopyThemeJson={exportHandlers.handleCopyThemeJson}
        onExportDraftJson={exportHandlers.handleExportDraftJson}
        onSaveVariant={store.saveVariant}
        onLoadVariant={store.loadVariant}
        onRemoveVariant={store.removeVariant}
      />

      <Toast
        message={statusFeedback ?? ""}
        visible={statusFeedback !== null}
        className={styles.srToast}
      />
    </div>
  );
}
