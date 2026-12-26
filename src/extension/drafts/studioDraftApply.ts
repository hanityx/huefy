import type { EditHistory } from "@/shared/domain/editHistory";
import { isSameHexColor, normalizeHexStrict } from "@/shared/model/hexUtils";
import {
  cloneTheme,
  sameLocks,
  tokenKeys,
  touchTheme,
  withLockedRoles,
  type Theme,
} from "@/shared/model/models";
import {
  areThemesColorEqual,
  getChangedFineTuneRoles,
  type FineTuneRoleKey,
} from "@/shared/infra/vscode";
import { ALL_FINE_TUNE_ROLES, UI_ROLES } from "@/extension/drafts/studioDraftPayload";
import type {
  HostApplyStatus,
  StudioDraftState,
  StudioSourceKind,
} from "@/extension/drafts/studioDraftTypes";
import {
  IDLE_SNAPSHOT_IMPORT,
  isSameSource,
  persistChangedDraft,
  studioHistory,
  type DeeplinkApplyResult,
  type PaletteColorPatch,
  type StudioDraftStoreContext,
  type StudioSnapshot,
} from "@/extension/drafts/studioDraftStoreContext";

const normalizeStudioHex = (value: string): string | null => normalizeHexStrict(value);

const paletteHostStatus = (ctx: StudioDraftStoreContext): HostApplyStatus => {
  const status = ctx.getState().hostApply.status;
  return status === "applied" || status === "unchanged" || status === "idle" ? "unapplied" : status;
};

export const applySnapshot = (
  ctx: StudioDraftStoreContext,
  nextSource: StudioDraftState["source"],
  updatedEditing: Theme,
  nextHistory: EditHistory<StudioSnapshot>,
  options: {
    sourceChanged: boolean;
    editedRoles?: readonly FineTuneRoleKey[];
    hostStatus: (changedRoles: FineTuneRoleKey[]) => HostApplyStatus;
    clearHostReceipt?: boolean;
    clearSnapshotImport?: boolean;
  },
) => {
  const state = ctx.getState();
  const changedRoles = getChangedFineTuneRoles(nextSource.theme, updatedEditing);
  const nextEditGeneration = state.editGeneration + 1;
  if (options.sourceChanged) ctx.persistence.recordSourceReplacement(nextEditGeneration);
  else
    ctx.persistence.recordRoleEdits(
      state.editing.theme,
      updatedEditing,
      options.editedRoles ?? ALL_FINE_TUNE_ROLES,
      nextEditGeneration,
    );
  if (options.clearSnapshotImport) ctx.clearSnapshotImportTimer();

  ctx.setState(
    {
      ...state,
      source: nextSource,
      editing: {
        theme: updatedEditing,
        changedRoles,
        updatedAt: updatedEditing.meta.updatedAt,
        hasChangesFromSource: changedRoles.length > 0,
      },
      hostApply: {
        ...state.hostApply,
        status: options.hostStatus(changedRoles),
        ...(options.clearHostReceipt
          ? { lastAckedRequestId: null, lastAppliedSignature: null, mismatch: null }
          : {}),
      },
      ...(options.clearSnapshotImport ? { snapshotImport: IDLE_SNAPSHOT_IMPORT } : {}),
      editGeneration: nextEditGeneration,
    },
    nextHistory,
  );
};

export const commitPalettePreview = (ctx: StudioDraftStoreContext) => {
  const history = ctx.getHistory();
  const nextHistory = studioHistory.commit(history);
  if (nextHistory !== history) ctx.setState(ctx.getState(), nextHistory);
  ctx.hostApply.flushQueuedLivePreview();
};

export const commitEditingThemeChange = (
  ctx: StudioDraftStoreContext,
  nextEditing: Theme,
  newlyTouchedRoles: FineTuneRoleKey[],
  mode: "edit" | "preview" = "edit",
): { changed: boolean } => {
  const state = ctx.getState();
  const colorsChanged = !areThemesColorEqual(state.editing.theme, nextEditing);
  if (!colorsChanged && sameLocks(state.editing.theme, nextEditing)) return { changed: false };
  ctx.pendingPreHydrationDeeplink = null;
  const updatedEditing = touchTheme(nextEditing, ctx.now());
  const nextSnapshot: StudioSnapshot = { theme: updatedEditing, source: state.source };
  const history = ctx.getHistory();
  const nextHistory =
    mode === "preview"
      ? studioHistory.preview(history, nextSnapshot)
      : studioHistory.edit(history, nextSnapshot);
  applySnapshot(ctx, state.source, updatedEditing, nextHistory, {
    sourceChanged: false,
    editedRoles: newlyTouchedRoles,
    hostStatus: colorsChanged
      ? () => paletteHostStatus(ctx)
      : () => ctx.getState().hostApply.status,
  });
  persistChangedDraft(ctx, true);
  if (colorsChanged && ctx.getState().hostApply.liveEnabled) {
    ctx.hostApply.dispatchApply(true, { coalesce: mode === "preview" });
  }
  return { changed: true };
};

export const stepHistory = (
  ctx: StudioDraftStoreContext,
  direction: "undo" | "redo",
): { changed: boolean } => {
  const history = ctx.getHistory();
  const nextHistory =
    direction === "undo" ? studioHistory.undo(history) : studioHistory.redo(history);
  if (nextHistory === history) return { changed: false };
  const state = ctx.getState();
  const prevEditing = state.editing.theme;
  const target = nextHistory.present;
  const sourceChanged = !isSameSource(state.source, target.source);
  const colorsChanged = !areThemesColorEqual(prevEditing, target.theme);
  if (!sourceChanged && !colorsChanged && sameLocks(prevEditing, target.theme)) {
    ctx.setState(state, nextHistory);
    ctx.hostApply.flushQueuedLivePreview();
    return { changed: false };
  }
  ctx.pendingPreHydrationDeeplink = null;
  const nextSource = sourceChanged
    ? { ...target.source, theme: cloneTheme(target.source.theme) }
    : state.source;
  const updatedEditing = touchTheme(target.theme, ctx.now());
  applySnapshot(ctx, nextSource, updatedEditing, nextHistory, {
    sourceChanged,
    editedRoles: sourceChanged ? undefined : getChangedFineTuneRoles(prevEditing, updatedEditing),
    hostStatus: (changedRoles) => {
      const currentStatus = ctx.getState().hostApply.status;
      return currentStatus === "pending"
        ? "pending"
        : sourceChanged
          ? changedRoles.length > 0
            ? "unapplied"
            : "idle"
          : colorsChanged
            ? paletteHostStatus(ctx)
            : currentStatus;
    },
    clearHostReceipt: sourceChanged,
  });
  persistChangedDraft(ctx, true);
  if ((sourceChanged || colorsChanged) && ctx.getState().hostApply.liveEnabled) {
    ctx.hostApply.dispatchApply(true);
  }
  return { changed: true };
};

export const applyPalettePatch = (
  ctx: StudioDraftStoreContext,
  patch: PaletteColorPatch,
  mode: "edit" | "preview",
) => {
  const nextEditing = cloneTheme(ctx.getState().editing.theme);
  const touched: FineTuneRoleKey[] = [];

  for (const role of UI_ROLES) {
    const raw = patch[role];
    if (typeof raw !== "string") continue;
    const normalized = normalizeStudioHex(raw);
    if (!normalized || isSameHexColor(nextEditing.ui[role], normalized)) continue;
    nextEditing.ui[role] = normalized;
    touched.push(`ui.${role}`);
  }

  for (const key of tokenKeys) {
    const raw = patch[key];
    if (typeof raw !== "string") continue;
    const normalized = normalizeStudioHex(raw);
    if (!normalized || isSameHexColor(nextEditing.tokens[key].color, normalized)) continue;
    nextEditing.tokens[key] = {
      ...nextEditing.tokens[key],
      color: normalized,
    };
    touched.push(`token.${key}`);
  }

  if (touched.length === 0) {
    return { changed: false };
  }

  return commitEditingThemeChange(ctx, nextEditing, touched, mode);
};

export const replaceSource = (
  ctx: StudioDraftStoreContext,
  theme: Theme,
  meta: { label?: string; id?: string; kind?: StudioSourceKind } | undefined,
  hostStatus: HostApplyStatus,
) => {
  const clonedSource = touchTheme(withLockedRoles(cloneTheme(theme), []), ctx.now());
  const clonedEditing = cloneTheme(clonedSource);
  const nextSource: StudioDraftState["source"] = {
    theme: clonedSource,
    ...(meta?.label ? { label: meta.label } : {}),
    ...(meta?.id ? { id: meta.id } : {}),
    ...(meta?.kind ? { kind: meta.kind } : {}),
  };
  const nextHistory = studioHistory.edit(ctx.getHistory(), {
    theme: clonedEditing,
    source: nextSource,
  });
  applySnapshot(ctx, nextSource, clonedEditing, nextHistory, {
    sourceChanged: true,
    hostStatus: () => hostStatus,
    clearHostReceipt: true,
    clearSnapshotImport: true,
  });
};

export const applyImportedSourceTheme = (
  ctx: StudioDraftStoreContext,
  importedTheme: Theme,
  meta?: { label?: string; id?: string; kind?: StudioSourceKind },
) => {
  replaceSource(ctx, importedTheme, meta, "idle");
  persistChangedDraft(ctx);
  if (ctx.getState().hostApply.liveEnabled) ctx.hostApply.dispatchApply(true);
};

export const executeDeeplinkThemeApply = (
  ctx: StudioDraftStoreContext,
  incomingTheme: Theme,
): DeeplinkApplyResult => {
  if (ctx.disposed) return { sent: false, reason: "disposed" };
  const trimmedName = incomingTheme.name.trim();
  replaceSource(
    ctx,
    incomingTheme,
    { ...(trimmedName ? { label: trimmedName } : {}), kind: "sample" },
    "unapplied",
  );
  persistChangedDraft(ctx, true);
  return ctx.hostApply.dispatchApply(false, { forceFullPreview: true });
};

export const flushPendingPreHydrationDeeplink = (ctx: StudioDraftStoreContext) => {
  if (ctx.disposed || !ctx.pendingPreHydrationDeeplink) return false;
  const queued = ctx.pendingPreHydrationDeeplink;
  ctx.pendingPreHydrationDeeplink = null;
  const result = executeDeeplinkThemeApply(ctx, queued.theme);
  queued.onDispatched?.(result);
  return true;
};

export const applyDeeplinkTheme = (
  ctx: StudioDraftStoreContext,
  incomingTheme: Theme,
  options?: { onDispatched?: (result: DeeplinkApplyResult) => void },
): DeeplinkApplyResult => {
  if (ctx.disposed) return { sent: false, reason: "disposed" };
  const state = ctx.getState();
  const restorePendingOrFailed =
    ctx.transport.isAvailable() &&
    (!state.draftPersistence.hydrated ||
      state.draftPersistence.status === "restoring" ||
      state.draftPersistence.status === "error");
  if (restorePendingOrFailed) {
    // Invalidate any in-flight snapshot import immediately so a superseded import
    // cannot overwrite source or pins before host restore completes.
    ctx.clearSnapshotImportTimer();
    ctx.pendingPreHydrationLiveSync = null;
    if (state.snapshotImport.pendingRequestId !== null || state.snapshotImport.status !== "idle") {
      ctx.setSnapshotImport(IDLE_SNAPSHOT_IMPORT);
    }
    ctx.pendingPreHydrationDeeplink = {
      theme: cloneTheme(incomingTheme),
      onDispatched: options?.onDispatched,
    };
    const reason =
      ctx.getState().draftPersistence.status === "error" ? "restore-error" : "awaiting-hydration";
    if (reason === "restore-error") {
      options?.onDispatched?.({ sent: false, queued: true, reason });
    }
    return { sent: false, queued: true, reason };
  }
  const result = executeDeeplinkThemeApply(ctx, incomingTheme);
  options?.onDispatched?.(result);
  return result;
};

export const loadVariant = (ctx: StudioDraftStoreContext, variantId: string): boolean => {
  const state = ctx.getState();
  const target = state.savedVariants.find((variant) => variant.id === variantId);
  if (!target) return false;
  // A legacy pin with its own base can show the theme name, but must
  // not inherit the picker identity of a different, more recent source.
  const nextSource: StudioDraftState["source"] = target.sourceTheme
    ? {
        theme: cloneTheme(target.sourceTheme),
        ...(target.sourceLabel ? { label: target.sourceLabel } : {}),
        ...(target.sourceId ? { id: target.sourceId } : {}),
        ...(target.sourceKind ? { kind: target.sourceKind } : {}),
      }
    : state.source;
  const nextEditing = touchTheme(cloneTheme(target.theme), ctx.now());
  const nextHistory = studioHistory.edit(ctx.getHistory(), {
    theme: nextEditing,
    source: nextSource,
  });

  applySnapshot(ctx, nextSource, nextEditing, nextHistory, {
    sourceChanged: Boolean(target.sourceTheme),
    editedRoles: ALL_FINE_TUNE_ROLES,
    hostStatus: (changedRoles) => (changedRoles.length > 0 ? "unapplied" : "idle"),
    clearHostReceipt: Boolean(target.sourceTheme),
  });

  persistChangedDraft(ctx);
  if (ctx.getState().hostApply.liveEnabled) ctx.hostApply.dispatchApply(true);
  return true;
};
