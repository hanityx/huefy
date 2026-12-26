import {
  lockedRolesOf,
  withLockedRoles,
  type Theme,
  type ThemeRole,
  type TokenKey,
} from "@/shared/model/models";
import { getChangedFineTuneRoles, type FineTuneUiRole } from "@/shared/infra/vscode";
import type { StudioDraftVariant } from "@/shared/infra/vscodeBridge";
import type {
  CreateStudioDraftStoreOptions,
  StudioSourceKind,
} from "@/extension/drafts/studioDraftTypes";
import {
  createStoreContext,
  type DeeplinkApplyResult,
  type PaletteColorPatch,
} from "@/extension/drafts/studioDraftStoreContext";
import {
  applyDeeplinkTheme,
  applyImportedSourceTheme,
  applyPalettePatch,
  commitEditingThemeChange,
  commitPalettePreview,
  flushPendingPreHydrationDeeplink,
  loadVariant,
  stepHistory,
} from "@/extension/drafts/studioDraftApply";
import {
  applyLiveSyncSnapshotIfClean,
  handleBridgeResult,
  handleCurrentThemeSnapshot,
  handleInstalledThemes,
  requestInstalledThemes,
  requestSourceSnapshot,
} from "@/extension/drafts/studioDraftReceive";
import {
  createStoreControllers,
  disposeStudioDraftStore,
  removeVariant,
  saveVariant,
  startStudioDraftStore,
} from "@/extension/drafts/studioDraftSave";

export type { StudioDraftState, StudioDraftTransport } from "@/extension/drafts/studioDraftTypes";
export { MAX_STUDIO_SAVED_VARIANTS } from "@/extension/drafts/studioDraftPayload";
export {
  STUDIO_DRAFT_CACHE_NAMESPACE,
  STUDIO_HOST_TIMEOUT_MS,
} from "@/extension/drafts/studioDraftStoreContext";

export const createStudioDraftStore = (options: CreateStudioDraftStoreOptions = {}) => {
  const ctx = createStoreContext(options, (runtime, getContext) =>
    createStoreControllers(runtime, {
      applyLiveSyncSnapshotIfClean: (message) =>
        applyLiveSyncSnapshotIfClean(getContext(), message),
      flushPendingPreHydrationDeeplink: () => flushPendingPreHydrationDeeplink(getContext()),
    }),
  );

  const onImportedSourceTheme = (
    importedTheme: Theme,
    meta?: { label?: string; id?: string; kind?: StudioSourceKind },
  ) => applyImportedSourceTheme(ctx, importedTheme, meta);

  const start = () =>
    startStudioDraftStore(ctx, {
      onBridgeResult: (message) => handleBridgeResult(ctx, message),
      onCurrentThemeSnapshot: (message) =>
        handleCurrentThemeSnapshot(ctx, message, onImportedSourceTheme),
      onInstalledThemes: (message) => handleInstalledThemes(ctx, message),
    });

  const dispose = () => disposeStudioDraftStore(ctx);

  return {
    getState: ctx.getState,

    subscribe(listener: () => void) {
      ctx.listeners.add(listener);
      return () => {
        ctx.listeners.delete(listener);
      };
    },

    start,
    dispose,

    setUiColor: (role: FineTuneUiRole, rawColor: string) =>
      applyPalettePatch(ctx, { [role]: rawColor }, "edit"),
    setTokenColor: (role: TokenKey, rawColor: string) =>
      applyPalettePatch(ctx, { [role]: rawColor }, "edit"),
    setLockedRoles: (roles: readonly ThemeRole[]) =>
      commitEditingThemeChange(ctx, withLockedRoles(ctx.getState().editing.theme, roles), []),

    updatePalette: (patch: PaletteColorPatch) => applyPalettePatch(ctx, patch, "edit"),
    previewPalette: (patch: PaletteColorPatch) => applyPalettePatch(ctx, patch, "preview"),
    commitPalettePreview: () => commitPalettePreview(ctx),
    undo: () => stepHistory(ctx, "undo"),
    redo: () => stepHistory(ctx, "redo"),

    setEditingTheme: (nextTheme: Theme) =>
      commitEditingThemeChange(
        ctx,
        nextTheme,
        getChangedFineTuneRoles(ctx.getState().editing.theme, nextTheme),
      ),

    // As on the web, a reset restores the colors and keeps the locks.
    resetEditingToSource: () => {
      const current = ctx.getState();
      return commitEditingThemeChange(
        ctx,
        withLockedRoles(current.source.theme, lockedRolesOf(current.editing.theme)),
        getChangedFineTuneRoles(current.editing.theme, current.source.theme),
      );
    },

    applyExplicit: (applyOptions?: { forceFullPreview?: boolean }) =>
      ctx.hostApply.dispatchApply(false, applyOptions),
    setLiveEnabled: ctx.hostApply.setLiveEnabled,
    revertHostTheme: () => ctx.hostApply.revertHostTheme(),
    retryHostAction: ctx.hostApply.retryHostAction,
    pauseForViewSwitch: ctx.hostApply.pauseForViewSwitch,

    saveVariant: (name: string): StudioDraftVariant => saveVariant(ctx, name),
    loadVariant: (variantId: string): boolean => loadVariant(ctx, variantId),
    removeVariant: (variantId: string): boolean => removeVariant(ctx, variantId),

    retryPersistence: ctx.persistence.retryPersistence,
    dismissPersistenceError: ctx.persistence.dismissPersistenceError,
    clearDraft: ctx.persistence.clearDraft,
    exportDraftJson: ctx.persistence.exportDraftJson,
    persistDraftOnPageHide: ctx.persistence.persistDraftOnPageHide,

    requestActiveThemeSnapshot: () => requestSourceSnapshot(ctx, null),
    requestInstalledThemes: (): { sent: boolean; requestId?: string } =>
      requestInstalledThemes(ctx),
    requestLoadInstalledTheme: (themeId: string) => requestSourceSnapshot(ctx, themeId),

    applyDeeplinkTheme: (
      incomingTheme: Theme,
      deeplinkOptions?: { onDispatched?: (result: DeeplinkApplyResult) => void },
    ): DeeplinkApplyResult => applyDeeplinkTheme(ctx, incomingTheme, deeplinkOptions),

    applyImportedSourceTheme: (
      importedTheme: Theme,
      meta?: { label?: string; id?: string; kind?: StudioSourceKind },
    ) => {
      // The sample picker uses this entry point. Hydration and live snapshots do not.
      ctx.pendingPreHydrationDeeplink = null;
      applyImportedSourceTheme(ctx, importedTheme, meta);
    },
  };
};

export type StudioDraftStore = ReturnType<typeof createStudioDraftStore>;
