import { cloneTheme } from "@/shared/model/models";
import type {
  BridgeResultMessage,
  CurrentThemeSnapshotMessage,
  InstalledThemesMessage,
  StudioDraftVariant,
} from "@/shared/infra/vscodeBridge";
import { MAX_STUDIO_SAVED_VARIANTS } from "@/extension/drafts/studioDraftPayload";
import { createStudioDraftPersistence } from "@/extension/drafts/studioDraftPersistence";
import { createStudioHostApply } from "@/extension/drafts/studioHostApply";
import {
  persistChangedDraft,
  type StudioDraftPersistenceController,
  type StudioDraftStoreContext,
  type StudioDraftStoreRuntime,
  type StudioHostApplyController,
} from "@/extension/drafts/studioDraftStoreContext";

export type StudioDraftPersistenceHooks = {
  applyLiveSyncSnapshotIfClean: (message: CurrentThemeSnapshotMessage) => void;
  flushPendingPreHydrationDeeplink: () => boolean;
};

export type StudioDraftReceiveHandlers = {
  onBridgeResult: (message: BridgeResultMessage) => void;
  onCurrentThemeSnapshot: (message: CurrentThemeSnapshotMessage) => void;
  onInstalledThemes: (message: InstalledThemesMessage) => void;
};

// The store holds the sole observable state. The two protocol controllers
// own only their private timers and request/receipt bookkeeping.
export const createStoreControllers = (
  runtime: StudioDraftStoreRuntime,
  hooks: StudioDraftPersistenceHooks,
): {
  hostApply: StudioHostApplyController;
  persistence: StudioDraftPersistenceController;
} => {
  const hostApply = createStudioHostApply({
    getState: runtime.getState,
    isDisposed: runtime.isDisposed,
    nextRequestId: runtime.nextRequestId,
    transport: runtime.transport,
    timeoutMs: runtime.timeoutMs,
    now: runtime.now,
    updateHostApply: (patch, hostActiveUpdate) => {
      const state = runtime.getState();
      runtime.setState({
        ...state,
        hostApply: { ...state.hostApply, ...patch },
        ...(hostActiveUpdate
          ? {
              hostActiveTheme: {
                id:
                  hostActiveUpdate.id !== undefined
                    ? hostActiveUpdate.id
                    : state.hostActiveTheme.id,
                label:
                  hostActiveUpdate.label !== undefined
                    ? hostActiveUpdate.label
                    : state.hostActiveTheme.label,
              },
            }
          : {}),
      });
    },
  });

  const persistence = createStudioDraftPersistence({
    getState: runtime.getState,
    setState: runtime.setState,
    isDisposed: runtime.isDisposed,
    nextRequestId: runtime.nextRequestId,
    transport: runtime.transport,
    timeoutMs: runtime.timeoutMs,
    now: runtime.now,
    makeEmptyDraft: () => ({
      source: { theme: runtime.initialSource, kind: "default" },
      editing: {
        theme: runtime.initialEditing,
        changedRoles: [],
        updatedAt: runtime.initialTimestamp,
        hasChangesFromSource: false,
      },
      savedVariants: [],
    }),
    cancelHostApplyTimeout: hostApply.cancelTimeout,
    notifyRestoreFailure: (reason) => {
      runtime.pendingPreHydrationDeeplink?.onDispatched?.({ sent: false, queued: true, reason });
    },
    takeBufferedLiveSync: (policy) => {
      const buffered = runtime.pendingPreHydrationLiveSync;
      runtime.pendingPreHydrationLiveSync = null;
      if (
        !buffered ||
        policy === "discard" ||
        (policy === "if-no-deeplink" && runtime.pendingPreHydrationDeeplink)
      ) {
        return null;
      }
      return () => hooks.applyLiveSyncSnapshotIfClean(buffered);
    },
    flushPendingDeeplink: () => hooks.flushPendingPreHydrationDeeplink(),
  });

  return { hostApply, persistence };
};

export const saveVariant = (ctx: StudioDraftStoreContext, name: string): StudioDraftVariant => {
  const state = ctx.getState();
  const timestamp = ctx.now();
  const entropy =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`;
  const seq = ctx.nextRequestSeq();
  const variant: StudioDraftVariant = {
    id: `variant-${timestamp}-${seq}-${entropy}`,
    name: name.trim() || state.editing.theme.name,
    theme: cloneTheme(state.editing.theme),
    sourceTheme: cloneTheme(state.source.theme),
    ...(state.source.label ? { sourceLabel: state.source.label } : {}),
    ...(state.source.id ? { sourceId: state.source.id } : {}),
    ...(state.source.kind ? { sourceKind: state.source.kind } : {}),
    updatedAt: timestamp,
  };

  const nextVariants = [variant, ...state.savedVariants].slice(0, MAX_STUDIO_SAVED_VARIANTS);
  const nextEditGeneration = state.editGeneration + 1;
  ctx.persistence.recordVariantAdded(variant, nextEditGeneration);

  ctx.setState({
    ...state,
    editing: {
      ...state.editing,
      updatedAt: timestamp,
    },
    savedVariants: nextVariants,
    editGeneration: nextEditGeneration,
  });

  persistChangedDraft(ctx);

  return variant;
};

export const removeVariant = (ctx: StudioDraftStoreContext, variantId: string): boolean => {
  const state = ctx.getState();
  const nextVariants = state.savedVariants.filter((variant) => variant.id !== variantId);
  if (nextVariants.length === state.savedVariants.length) return false;

  const timestamp = ctx.now();
  const nextEditGeneration = state.editGeneration + 1;
  ctx.persistence.recordVariantDeleted(variantId, nextEditGeneration);
  ctx.setState({
    ...state,
    editing: {
      ...state.editing,
      updatedAt: timestamp,
    },
    savedVariants: nextVariants,
    editGeneration: nextEditGeneration,
  });

  persistChangedDraft(ctx);
  return true;
};

export const startStudioDraftStore = (
  ctx: StudioDraftStoreContext,
  handlers: StudioDraftReceiveHandlers,
) => {
  if (ctx.started || ctx.disposed) return;
  ctx.started = true;
  const cached = ctx.persistence.readCachedState();
  if (cached) ctx.setState(cached);

  ctx.unsubscribers = [
    ctx.transport.subscribeResults(handlers.onBridgeResult),
    ctx.transport.subscribeDraftState(ctx.persistence.handleStudioDraftState),
    ctx.transport.subscribeSnapshot(handlers.onCurrentThemeSnapshot),
    ctx.transport.subscribeInstalledThemes(handlers.onInstalledThemes),
    ...(ctx.transport.subscribeHostReverted
      ? [ctx.transport.subscribeHostReverted(() => ctx.hostApply.handleHostReverted())]
      : []),
  ];

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    const onPageHide = () => {
      ctx.persistence.persistDraftOnPageHide();
    };
    window.addEventListener("pagehide", onPageHide);
    ctx.unsubscribers.push(() => window.removeEventListener("pagehide", onPageHide));
  }

  ctx.persistence.requestHostRestore();
};

export const disposeStudioDraftStore = (ctx: StudioDraftStoreContext) => {
  ctx.disposed = true;
  ctx.pendingPreHydrationLiveSync = null;
  ctx.pendingPreHydrationDeeplink = null;
  ctx.hostApply.dispose();
  ctx.persistence.cancelTimeout();
  ctx.clearSnapshotImportTimer();
  ctx.clearInstalledThemesTimer();
  for (const unsubscribe of ctx.unsubscribers.splice(0)) {
    unsubscribe();
  }
  ctx.listeners.clear();
};
