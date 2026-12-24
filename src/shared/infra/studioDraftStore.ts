import { hostColorScheme, inferColorScheme } from "@/shared/infra/colorMode";
import { getSurfaceDefaults } from "@/shared/model/surfaceDefaults";
import { findMinimalContrastHex } from "@/shared/domain/wcagAutoFix";
import { isSameHexColor, normalizeHexStrict } from "@/shared/model/hexUtils";
import {
  cloneTheme,
  defaultTheme,
  MAX_HISTORY_COUNT,
  tokenKeys,
  touchTheme,
  type Theme,
  type TokenKey,
} from "@/shared/model/models";
import {
  areThemesColorEqual,
  getChangedFineTuneRoles,
  parseVsCodeThemeValue,
  type FineTuneRoleKey,
  type FineTuneUiRole,
} from "@/shared/infra/vscode";
import {
  checkpointStudioDraft as bridgeCheckpointStudioDraft,
  clearStudioDraft as bridgeClearStudioDraft,
  getVsCodeWebviewNamespacedState,
  isRunningInVsCodeWebview,
  listInstalledThemes as bridgeListInstalledThemes,
  loadInstalledTheme as bridgeLoadInstalledTheme,
  postApplyFineTuneToVsCode,
  postClearLiveApplyQueueToVsCode,
  postRevertThemeToVsCode,
  requestCurrentThemeSnapshot as bridgeRequestCurrentThemeSnapshot,
  requestStudioDraft as bridgeRequestStudioDraft,
  saveStudioDraft as bridgeSaveStudioDraft,
  setVsCodeWebviewNamespacedState,
  subscribeToHostRevertedMessages,
  subscribeToInstalledThemesMessages,
  subscribeToStudioDraftStateMessages,
  subscribeToVsCodeBridgeMessages,
  subscribeToVsCodeBridgeResultMessages,
  type BridgeResultMessage,
  type CurrentThemeSnapshotMessage,
  type InstalledThemesMessage,
  type StudioDraftVariant,
} from "@/shared/infra/vscodeBridge";
import {
  ALL_FINE_TUNE_ROLES,
  MAX_STUDIO_SAVED_VARIANTS,
  UI_ROLES,
  isPlainObject,
} from "@/shared/infra/studioDraftPayload";
import { createStudioDraftPersistence } from "@/shared/infra/studioDraftPersistence";
import { createStudioHostApply } from "@/shared/infra/studioHostApply";
import type {
  CreateStudioDraftStoreOptions,
  HostApplyStatus,
  StudioDraftState,
  StudioDraftTransport,
  StudioSourceKind,
} from "@/shared/infra/studioDraftTypes";

export type { StudioDraftState, StudioDraftTransport } from "@/shared/infra/studioDraftTypes";
export { MAX_STUDIO_SAVED_VARIANTS } from "@/shared/infra/studioDraftPayload";

export const STUDIO_HOST_TIMEOUT_MS = 8000;
export const STUDIO_DRAFT_CACHE_NAMESPACE = "huefy.studioDraft.v1";

type PaletteColorPatch = Partial<Record<FineTuneUiRole, string>> &
  Partial<Record<TokenKey, string>>;

const USABLE_SNAPSHOT_HEX_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const isUsableSnapshotHex = (value: unknown): boolean =>
  typeof value === "string" && USABLE_SNAPSHOT_HEX_RE.test(value.trim());

const isUsableThemeSnapshotPayload = (payload: unknown): boolean => {
  if (!isPlainObject(payload)) return false;
  if (isPlainObject(payload.colors)) {
    for (const value of Object.values(payload.colors)) {
      if (isUsableSnapshotHex(value)) {
        return true;
      }
    }
  }
  if (Array.isArray(payload.tokenColors)) {
    for (const entry of payload.tokenColors) {
      if (
        isPlainObject(entry) &&
        isPlainObject(entry.settings) &&
        isUsableSnapshotHex(entry.settings.foreground)
      ) {
        return true;
      }
    }
  }
  if (isPlainObject(payload.semanticTokenColors)) {
    for (const value of Object.values(payload.semanticTokenColors)) {
      if (isUsableSnapshotHex(value)) {
        return true;
      }
      if (isPlainObject(value) && isUsableSnapshotHex(value.foreground)) {
        return true;
      }
    }
  }
  return false;
};

const normalizeStudioHex = (value: string): string | null => normalizeHexStrict(value);

const isSameThemePalette = (a: Theme, b: Theme): boolean => areThemesColorEqual(a, b);

const createDefaultTransport = (): StudioDraftTransport => ({
  isAvailable: () => isRunningInVsCodeWebview(),
  readCachedDraft: () => getVsCodeWebviewNamespacedState<unknown>(STUDIO_DRAFT_CACHE_NAMESPACE),
  writeCachedDraft: (draft) => setVsCodeWebviewNamespacedState(STUDIO_DRAFT_CACHE_NAMESPACE, draft),
  postApplyFineTune: (payload, requestId, live, options) =>
    postApplyFineTuneToVsCode(payload, requestId, {
      live,
      ...(options?.expectedHostThemeId ? { expectedHostThemeId: options.expectedHostThemeId } : {}),
    }),
  postRevertTheme: (requestId) => postRevertThemeToVsCode(requestId),
  postClearLiveApplyQueue: () => postClearLiveApplyQueueToVsCode(),
  requestStudioDraft: bridgeRequestStudioDraft,
  checkpointStudioDraft: bridgeCheckpointStudioDraft,
  saveStudioDraft: (draft, requestId) => bridgeSaveStudioDraft(draft, requestId),
  clearStudioDraft: (requestId) => bridgeClearStudioDraft(requestId),
  requestCurrentThemeSnapshot: (requestId) => bridgeRequestCurrentThemeSnapshot(requestId),
  listInstalledThemes: (requestId) => bridgeListInstalledThemes(requestId),
  loadInstalledTheme: (themeId, requestId) => bridgeLoadInstalledTheme(themeId, requestId),
  subscribeResults: subscribeToVsCodeBridgeResultMessages,
  subscribeDraftState: subscribeToStudioDraftStateMessages,
  subscribeSnapshot: subscribeToVsCodeBridgeMessages,
  subscribeInstalledThemes: subscribeToInstalledThemesMessages,
  subscribeHostReverted: subscribeToHostRevertedMessages,
});

export const createStudioDraftStore = (options: CreateStudioDraftStoreOptions = {}) => {
  const timeoutMs = options.timeoutMs ?? STUDIO_HOST_TIMEOUT_MS;
  const now = options.now ?? (() => Date.now());
  const transport: StudioDraftTransport = {
    ...createDefaultTransport(),
    ...(options.transport ?? {}),
  };

  const initialSource = cloneTheme(options.initialTheme ?? defaultTheme);
  const initialEditing = cloneTheme(initialSource);
  const initialTimestamp = now();

  let requestCounter = 0;
  const nextRequestId = (prefix: string) => {
    requestCounter += 1;
    return `${prefix}-${requestCounter}`;
  };

  let state: StudioDraftState = {
    canUndo: false,
    canRedo: false,
    source: {
      theme: initialSource,
      ...(options.initialSourceLabel ? { label: options.initialSourceLabel } : {}),
      ...(options.initialSourceId ? { id: options.initialSourceId } : {}),
      kind: "default",
    },
    hostActiveTheme: {
      id: null,
      label: null,
    },
    editing: {
      theme: initialEditing,
      changedRoles: [],
      sessionTouchedRoles: [],
      updatedAt: initialTimestamp,
      hasChangesFromSource: false,
    },
    draftPersistence: {
      status: "idle",
      hydrated: false,
      confirmedUpdatedAt: null,
      pendingRequestId: null,
      failedAction: null,
      canRetry: false,
      lastError: null,
      cachedInWebview: false,
    },
    hostApply: {
      status: "idle",
      liveEnabled: false,
      hasHostAppliedState: false,
      pendingRequestId: null,
      pendingKind: null,
      lastAckedRequestId: null,
      lastAppliedAt: null,
      lastAppliedSignature: null,
      lastError: null,
      mismatch: null,
    },
    savedVariants: [],
    snapshotImport: {
      status: "idle",
      pendingRequestId: null,
      pendingThemeId: null,
      lastError: null,
    },
    installedThemes: {
      status: "idle",
      themes: [],
      activeThemeId: null,
      activeThemeLabel: null,
      pendingRequestId: null,
      lastError: null,
    },
    editGeneration: 0,
  };

  const listeners = new Set<() => void>();
  let unsubscribers: Array<() => void> = [];
  let started = false;
  let disposed = false;

  let snapshotImportTimer: ReturnType<typeof setTimeout> | null = null;
  let installedThemesTimer: ReturnType<typeof setTimeout> | null = null;

  let snapshotRequestedAtEditGeneration = 0;
  let latestLiveSyncSeq = -1;
  let latestInstalledThemesSeq = -1;
  let pendingPreHydrationLiveSync: CurrentThemeSnapshotMessage | null = null;
  type DeeplinkApplyResult = {
    sent: boolean;
    queued?: boolean;
    requestId?: string;
    reason?: string;
  };
  let pendingPreHydrationDeeplink: {
    theme: Theme;
    onDispatched?: (result: DeeplinkApplyResult) => void;
  } | null = null;

  const clearTimer = (timer: ReturnType<typeof setTimeout> | null) => {
    if (timer !== null) {
      clearTimeout(timer);
    }
    return null;
  };

  const emit = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const past: Theme[] = [];
  const future: Theme[] = [];
  let previewOrigin: Theme | null = null;

  const rememberEdit = (before: Theme) => {
    past.push(before);
    if (past.length > MAX_HISTORY_COUNT) past.shift();
    future.length = 0;
  };

  const setState = (next: StudioDraftState, change: "palette" | "other" = "other") => {
    // A restore, source switch, pin or deeplink replaces the editing baseline.
    // Host receipts and pin saves keep the same theme and must retain history.
    if (change !== "palette" && next.editing.theme !== state.editing.theme) {
      past.length = 0;
      future.length = 0;
      previewOrigin = null;
    }
    state = { ...next, canUndo: past.length > 0, canRedo: future.length > 0 };
    emit();
  };

  const commitPalettePreview = () => {
    const before = previewOrigin;
    previewOrigin = null;
    hostApply.flushQueuedLivePreview();
    if (!before || isSameThemePalette(before, state.editing.theme)) return;
    rememberEdit(before);
    setState(state);
  };

  // The store holds the sole observable state. The two protocol controllers
  // own only their private timers and request/receipt bookkeeping.
  const getState = () => state;
  const isDisposed = () => disposed;
  const hostApply = createStudioHostApply({
    getState,
    isDisposed,
    nextRequestId,
    transport,
    timeoutMs,
    now,
    updateHostApply: (patch, hostActiveUpdate) =>
      setState({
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
      }),
  });
  const persistence = createStudioDraftPersistence({
    getState,
    setState,
    isDisposed,
    nextRequestId,
    transport,
    timeoutMs,
    now,
    makeEmptyDraft: () => ({
      source: { theme: initialSource, kind: "default" },
      editing: {
        theme: initialEditing,
        changedRoles: [],
        sessionTouchedRoles: [],
        updatedAt: initialTimestamp,
        hasChangesFromSource: false,
      },
      savedVariants: [],
    }),
    cancelHostApplyTimeout: hostApply.cancelTimeout,
    notifyRestoreFailure: (reason) => {
      pendingPreHydrationDeeplink?.onDispatched?.({ sent: false, queued: true, reason });
    },
    takeBufferedLiveSync: (policy) => {
      const buffered = pendingPreHydrationLiveSync;
      pendingPreHydrationLiveSync = null;
      if (
        !buffered ||
        policy === "discard" ||
        (policy === "if-no-deeplink" && pendingPreHydrationDeeplink)
      ) {
        return null;
      }
      return () => applyLiveSyncSnapshotIfClean(buffered);
    },
    flushPendingDeeplink: () => flushPendingPreHydrationDeeplink(),
  });

  const persistChangedDraft = (reportCacheResult = false) => {
    if (state.draftPersistence.hydrated) {
      persistence.save();
    } else {
      persistence.cacheCurrentDraft(reportCacheResult);
    }
  };

  const commitEditingThemeChange = (
    nextEditing: Theme,
    newlyTouchedRoles: FineTuneRoleKey[],
    mode: "edit" | "preview" | "replay" = "edit",
  ): { changed: boolean } => {
    if (isSameThemePalette(state.editing.theme, nextEditing)) {
      return { changed: false };
    }
    pendingPreHydrationDeeplink = null;

    if (mode === "preview") {
      previewOrigin ??= state.editing.theme;
    } else if (mode === "edit") {
      commitPalettePreview();
      rememberEdit(state.editing.theme);
    }

    const timestamp = now();
    const updatedEditing = touchTheme(nextEditing, timestamp);
    const changedRoles = getChangedFineTuneRoles(state.source.theme, updatedEditing);
    const touchedSet = new Set<FineTuneRoleKey>(state.editing.sessionTouchedRoles);
    const nextEditGeneration = state.editGeneration + 1;
    for (const role of newlyTouchedRoles) {
      touchedSet.add(role);
    }
    persistence.recordRoleEdits(updatedEditing, newlyTouchedRoles, nextEditGeneration);
    for (const role of changedRoles) {
      touchedSet.add(role);
    }

    const nextHostStatus: HostApplyStatus =
      state.hostApply.status === "applied" ||
      state.hostApply.status === "unchanged" ||
      state.hostApply.status === "idle"
        ? "unapplied"
        : state.hostApply.status;

    const next = {
      ...state,
      editing: {
        theme: updatedEditing,
        changedRoles,
        sessionTouchedRoles: Array.from(touchedSet),
        updatedAt: timestamp,
        hasChangesFromSource: changedRoles.length > 0,
      },
      hostApply: {
        ...state.hostApply,
        status: nextHostStatus,
      },
      editGeneration: nextEditGeneration,
    };
    setState(next, "palette");

    if (state.draftPersistence.hydrated) {
      persistence.save();
      if (state.hostApply.liveEnabled) {
        hostApply.dispatchApply(true, { coalesce: mode === "preview" });
      }
    } else {
      persistence.cacheCurrentDraft(true);
    }

    return { changed: true };
  };

  const stepHistory = (from: Theme[], to: Theme[]) => {
    commitPalettePreview();
    const target = from.pop();
    if (!target) return { changed: false };
    const current = state.editing.theme;
    to.push(current);
    return commitEditingThemeChange(target, getChangedFineTuneRoles(current, target), "replay");
  };

  const applyPalettePatch = (patch: PaletteColorPatch, mode: "edit" | "preview") => {
    const nextEditing = cloneTheme(state.editing.theme);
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

    return commitEditingThemeChange(nextEditing, touched, mode);
  };

  // A sparse source inherits missing roles from its own appearance, not the last preview.
  const parseHostSnapshot = (payload: unknown, id?: string) => {
    const entry = state.installedThemes.themes.find((item) => item.id === id);
    const hint = (isPlainObject(payload) && payload.uiTheme) || entry?.uiTheme;
    const colors = isPlainObject(payload) && payload.colors;
    const background = isPlainObject(colors) && colors["editor.background"];
    const appearance =
      hostColorScheme(hint) ??
      (typeof background === "string"
        ? inferColorScheme(background)
        : (entry?.preview?.kind ?? "dark"));
    const base = cloneTheme(defaultTheme);
    base.typography = { ...state.source.theme.typography };
    base.ui = getSurfaceDefaults(appearance);
    if (hint === "hc-black") base.ui.background = "#000000";
    if (hint === "hc-light") base.ui.foreground = "#292929";
    for (const key of tokenKeys) {
      base.tokens[key].color =
        entry?.preview?.[key] ??
        findMinimalContrastHex(base.tokens[key].color, base.ui.background, 4.5);
    }
    const theme = parseVsCodeThemeValue(payload, base, entry?.uiTheme);
    if (isPlainObject(colors) && typeof colors["editor.foreground"] !== "string") {
      // The host hint sets the chrome, but missing text must suit the imported background.
      const scheme = inferColorScheme(theme.ui.background);
      const fallback =
        scheme === appearance ? base.ui.foreground : getSurfaceDefaults(scheme).foreground;
      theme.ui.foreground = findMinimalContrastHex(fallback, theme.ui.background, 4.5);
    }
    return theme;
  };

  const applyLiveSyncSnapshotIfClean = (message: CurrentThemeSnapshotMessage) => {
    if (message.type !== "current-theme-snapshot") return;
    if (!isUsableThemeSnapshotPayload(message.payload)) return;
    if (typeof message.syncSeq === "number") {
      if (message.syncSeq < latestLiveSyncSeq) {
        return;
      }
      latestLiveSyncSeq = message.syncSeq;
    }

    const syncedTheme = parseHostSnapshot(message.payload, message.themeId);
    const nextHostActive = {
      id:
        message.themeId ??
        (state.hostActiveTheme.label === syncedTheme.name ? state.hostActiveTheme.id : null),
      label: syncedTheme.name,
    };

    const hostActiveChanged =
      nextHostActive.id !== state.hostActiveTheme.id ||
      nextHostActive.label !== state.hostActiveTheme.label;

    const isExplicitExternalSource =
      state.source.kind === "installed" ||
      state.source.kind === "sample" ||
      (state.source.kind === undefined && Boolean(state.source.id));
    const canAdoptAsCleanSource =
      state.snapshotImport.pendingRequestId === null &&
      !state.editing.hasChangesFromSource &&
      state.editing.changedRoles.length === 0 &&
      !persistence.blocksAmbientSync() &&
      !isExplicitExternalSource;

    // The installed list and the current snapshot label the same theme
    // differently. A Live echo after Undo must not start a new history.
    const sameSource =
      state.source.kind === "active" &&
      (nextHostActive.id === null || state.source.id === nextHostActive.id) &&
      (state.source.label ?? state.source.theme.name) === syncedTheme.name &&
      isSameThemePalette(state.source.theme, syncedTheme);
    if (!canAdoptAsCleanSource || sameSource) {
      if (hostActiveChanged) {
        const mismatchResolved =
          state.hostApply.mismatch !== null &&
          Boolean(state.source.id) &&
          nextHostActive.id === state.source.id;
        setState({
          ...state,
          hostActiveTheme: nextHostActive,
          ...(mismatchResolved ? { hostApply: { ...state.hostApply, mismatch: null } } : {}),
        });
      }
      return;
    }

    const timestamp = now();
    const clonedSource = touchTheme(cloneTheme(syncedTheme), timestamp);
    const clonedEditing = cloneTheme(clonedSource);
    setState({
      ...state,
      hostActiveTheme: nextHostActive,
      source: {
        theme: clonedSource,
        label: syncedTheme.name,
        ...(nextHostActive.id ? { id: nextHostActive.id } : {}),
        kind: "active",
      },
      editing: {
        theme: clonedEditing,
        changedRoles: [],
        sessionTouchedRoles: [],
        updatedAt: timestamp,
        hasChangesFromSource: false,
      },
      hostApply: {
        ...state.hostApply,
        mismatch: null,
      },
    });
  };

  const executeDeeplinkThemeApply = (incomingTheme: Theme): DeeplinkApplyResult => {
    if (disposed) return { sent: false, reason: "disposed" };
    const timestamp = now();
    const updatedEditing = touchTheme(cloneTheme(incomingTheme), timestamp);
    const changedRoles = getChangedFineTuneRoles(state.source.theme, updatedEditing);
    const nextEditGeneration = state.editGeneration + 1;
    persistence.recordRoleEdits(updatedEditing, ALL_FINE_TUNE_ROLES, nextEditGeneration);
    snapshotImportTimer = clearTimer(snapshotImportTimer);

    setState({
      ...state,
      editing: {
        theme: updatedEditing,
        changedRoles,
        sessionTouchedRoles: [...ALL_FINE_TUNE_ROLES],
        updatedAt: timestamp,
        hasChangesFromSource: changedRoles.length > 0,
      },
      hostApply: {
        ...state.hostApply,
        status: "unapplied",
        lastAckedRequestId: null,
        lastAppliedSignature: null,
      },
      snapshotImport: {
        status: "idle",
        pendingRequestId: null,
        pendingThemeId: null,
        lastError: null,
      },
      editGeneration: nextEditGeneration,
    });

    persistChangedDraft(true);
    return hostApply.dispatchApply(false, { forceFullPreview: true });
  };

  const flushPendingPreHydrationDeeplink = () => {
    if (disposed || !pendingPreHydrationDeeplink) return false;
    const queued = pendingPreHydrationDeeplink;
    pendingPreHydrationDeeplink = null;
    const result = executeDeeplinkThemeApply(queued.theme);
    queued.onDispatched?.(result);
    return true;
  };

  const handleBridgeResult = (message: BridgeResultMessage) => {
    // Packs shares the VS Code overlay, not Studio's draft or pending request.
    if (
      (message.type === "apply-result" || message.type === "revert-result") &&
      message.requestId.startsWith("explore-apply-")
    ) {
      if (message.ok && !state.hostApply.pendingRequestId) {
        setState({
          ...state,
          hostApply: {
            ...state.hostApply,
            status: "idle",
            hasHostAppliedState:
              message.type === "apply-result" &&
              (message.hasAppliedState ?? message.changed !== false),
            lastAppliedAt: null,
            lastAppliedSignature: null,
            lastAckedRequestId: null,
          },
        });
      }
      return;
    }
    switch (message.type) {
      case "revert-result":
        if (state.hostApply.pendingRequestId !== message.requestId) return;
        hostApply.handleResult(message);
        if (message.ok && !state.hostApply.liveEnabled)
          options.onRevert?.(message.reverted !== false);
        break;
      case "apply-result":
        hostApply.handleResult(message);
        break;
      case "studio-draft-result":
        persistence.handleSaveReceipt(message);
        break;
    }
  };

  const applyImportedSourceTheme = (
    importedTheme: Theme,
    meta?: { label?: string; id?: string; kind?: StudioSourceKind },
  ) => {
    const timestamp = now();
    const clonedSource = touchTheme(cloneTheme(importedTheme), timestamp);
    const clonedEditing = cloneTheme(clonedSource);
    const nextEditGeneration = state.editGeneration + 1;
    persistence.recordSourceReplacement(nextEditGeneration);

    snapshotImportTimer = clearTimer(snapshotImportTimer);

    setState({
      ...state,
      source: {
        theme: clonedSource,
        ...(meta?.label ? { label: meta.label } : {}),
        ...(meta?.id ? { id: meta.id } : {}),
        ...(meta?.kind ? { kind: meta.kind } : {}),
      },
      editing: {
        theme: clonedEditing,
        changedRoles: [],
        sessionTouchedRoles: [],
        updatedAt: timestamp,
        hasChangesFromSource: false,
      },
      hostApply: {
        ...state.hostApply,
        status: "idle",
        lastAckedRequestId: null,
        lastAppliedSignature: null,
        mismatch: null,
      },
      snapshotImport: {
        status: "idle",
        pendingRequestId: null,
        pendingThemeId: null,
        lastError: null,
      },
      editGeneration: nextEditGeneration,
    });

    persistChangedDraft();
    if (state.hostApply.liveEnabled) hostApply.dispatchApply(true);
  };

  const setSnapshotImport = (snapshotImport: StudioDraftState["snapshotImport"]) =>
    setState({ ...state, snapshotImport });

  const requestSourceSnapshot = (themeId: string | null): { sent: boolean; requestId?: string } => {
    if (disposed || !transport.isAvailable() || (themeId !== null && !themeId.trim())) {
      return { sent: false };
    }
    const requestId = nextRequestId(themeId === null ? "snapshot" : "load-theme");
    snapshotRequestedAtEditGeneration = state.editGeneration;
    snapshotImportTimer = clearTimer(snapshotImportTimer);

    const sent =
      themeId === null
        ? transport.requestCurrentThemeSnapshot(requestId)
        : transport.loadInstalledTheme(themeId, requestId);
    if (!sent) {
      setSnapshotImport({
        status: "error",
        pendingRequestId: null,
        pendingThemeId: null,
        lastError:
          themeId === null
            ? "Failed to request current theme snapshot"
            : "Failed to request installed theme load",
      });
      return { sent: false, requestId };
    }

    // A new source chosen by the user takes precedence over a link queued
    // during draft restore. Do this at dispatch, not when the snapshot arrives.
    pendingPreHydrationDeeplink = null;
    setSnapshotImport({
      status: "loading",
      pendingRequestId: requestId,
      pendingThemeId: themeId,
      lastError: null,
    });

    snapshotImportTimer = setTimeout(() => {
      snapshotImportTimer = null;
      if (state.snapshotImport.pendingRequestId !== requestId) return;
      setSnapshotImport({
        status: "error",
        pendingRequestId: null,
        pendingThemeId: null,
        lastError:
          themeId === null
            ? `Theme snapshot timed out after ${timeoutMs}ms`
            : `Installed theme load timed out after ${timeoutMs}ms`,
      });
    }, timeoutMs);

    return { sent: true, requestId };
  };

  const handleCurrentThemeSnapshot = (message: CurrentThemeSnapshotMessage) => {
    if (disposed) return;
    if (
      message.type === "current-theme-snapshot" &&
      message.liveSync === true &&
      message.requestId === undefined
    ) {
      if (!isUsableThemeSnapshotPayload(message.payload)) {
        return;
      }
      if (!state.draftPersistence.hydrated) {
        const incomingSeq = message.syncSeq;
        const bufferedSeq =
          pendingPreHydrationLiveSync?.type === "current-theme-snapshot"
            ? pendingPreHydrationLiveSync.syncSeq
            : undefined;
        if (
          incomingSeq === undefined ||
          (incomingSeq >= latestLiveSyncSeq &&
            (bufferedSeq === undefined || incomingSeq >= bufferedSeq))
        ) {
          pendingPreHydrationLiveSync = message;
        }
        return;
      }
      applyLiveSyncSnapshotIfClean(message);
      return;
    }
    if (!state.snapshotImport.pendingRequestId) {
      return;
    }
    if (message.requestId !== state.snapshotImport.pendingRequestId) {
      return;
    }

    snapshotImportTimer = clearTimer(snapshotImportTimer);

    if (state.editGeneration !== snapshotRequestedAtEditGeneration) {
      setSnapshotImport({
        status: "idle",
        pendingRequestId: null,
        pendingThemeId: null,
        lastError: null,
      });
      return;
    }

    if (message.type === "current-theme-snapshot-error") {
      setSnapshotImport({
        status: "error",
        pendingRequestId: null,
        pendingThemeId: null,
        lastError: message.error ?? "Theme snapshot failed",
      });
      return;
    }

    if (!isUsableThemeSnapshotPayload(message.payload)) {
      setSnapshotImport({
        status: "error",
        pendingRequestId: null,
        pendingThemeId: null,
        lastError: "Theme snapshot contained no usable color definitions",
      });
      return;
    }

    const requestedThemeId = state.snapshotImport.pendingThemeId;
    const loadedId = message.themeId ?? requestedThemeId ?? undefined;
    const parsedTheme = parseHostSnapshot(message.payload, loadedId);
    const matchedInstalled = loadedId
      ? state.installedThemes.themes.find((entry) => entry.id === loadedId)
      : undefined;
    const isActiveHostTheme = requestedThemeId === null || Boolean(matchedInstalled?.isActive);
    const sourceKind: StudioSourceKind = isActiveHostTheme ? "active" : "installed";
    if (isActiveHostTheme) {
      state = {
        ...state,
        hostActiveTheme: {
          id: loadedId ?? state.hostActiveTheme.id,
          label: parsedTheme.name,
        },
      };
    }
    applyImportedSourceTheme(parsedTheme, {
      label: parsedTheme.name,
      ...(loadedId ? { id: loadedId } : {}),
      kind: sourceKind,
    });
  };

  const handleInstalledThemes = (message: InstalledThemesMessage) => {
    if (disposed) return;
    if (message.requestId !== undefined) {
      if (message.requestId !== state.installedThemes.pendingRequestId) {
        return;
      }
      installedThemesTimer = clearTimer(installedThemesTimer);
    } else {
      if (typeof message.syncSeq === "number") {
        if (message.syncSeq < latestInstalledThemesSeq) {
          return;
        }
        latestInstalledThemesSeq = message.syncSeq;
      }
      installedThemesTimer = clearTimer(installedThemesTimer);
    }

    if (message.error) {
      setState({
        ...state,
        installedThemes: {
          ...state.installedThemes,
          status: "error",
          pendingRequestId: null,
          lastError: message.error,
        },
      });
      return;
    }

    const activeEntry = message.themes.find((entry) => entry.isActive);
    const nextActiveId = message.activeThemeId ?? activeEntry?.id ?? null;
    const nextActiveLabel = message.activeThemeLabel ?? activeEntry?.label ?? null;
    const mismatchResolved =
      state.hostApply.mismatch !== null &&
      Boolean(state.source.id) &&
      nextActiveId === state.source.id;

    setState({
      ...state,
      ...(nextActiveId || nextActiveLabel
        ? {
            hostActiveTheme: {
              id: nextActiveId,
              label: nextActiveLabel,
            },
          }
        : {}),
      ...(mismatchResolved ? { hostApply: { ...state.hostApply, mismatch: null } } : {}),
      installedThemes: {
        status: "ready",
        themes: [...message.themes],
        activeThemeId: nextActiveId,
        activeThemeLabel: nextActiveLabel,
        pendingRequestId: null,
        lastError: null,
      },
    });
  };

  const start = () => {
    if (started || disposed) return;
    started = true;
    const cached = persistence.readCachedState();
    if (cached) setState(cached);

    unsubscribers = [
      transport.subscribeResults(handleBridgeResult),
      transport.subscribeDraftState(persistence.handleStudioDraftState),
      transport.subscribeSnapshot(handleCurrentThemeSnapshot),
      transport.subscribeInstalledThemes(handleInstalledThemes),
      ...(transport.subscribeHostReverted
        ? [transport.subscribeHostReverted(() => hostApply.handleHostReverted())]
        : []),
    ];

    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      const onPageHide = () => {
        persistence.persistDraftOnPageHide();
      };
      window.addEventListener("pagehide", onPageHide);
      unsubscribers.push(() => window.removeEventListener("pagehide", onPageHide));
    }

    persistence.requestHostRestore();
  };

  const dispose = () => {
    disposed = true;
    pendingPreHydrationLiveSync = null;
    pendingPreHydrationDeeplink = null;
    hostApply.dispose();
    persistence.cancelTimeout();
    snapshotImportTimer = clearTimer(snapshotImportTimer);
    installedThemesTimer = clearTimer(installedThemesTimer);
    for (const unsubscribe of unsubscribers.splice(0)) {
      unsubscribe();
    }
    listeners.clear();
  };

  return {
    getState,

    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    start,
    dispose,

    setUiColor(role: FineTuneUiRole, rawColor: string): { changed: boolean } {
      const normalized = normalizeStudioHex(rawColor);
      if (!normalized) return { changed: false };
      if (isSameHexColor(state.editing.theme.ui[role], normalized)) {
        return { changed: false };
      }
      const nextEditing = cloneTheme(state.editing.theme);
      nextEditing.ui[role] = normalized;
      return commitEditingThemeChange(nextEditing, [`ui.${role}`]);
    },

    setTokenColor(role: TokenKey, rawColor: string): { changed: boolean } {
      const normalized = normalizeStudioHex(rawColor);
      if (!normalized) return { changed: false };
      if (isSameHexColor(state.editing.theme.tokens[role].color, normalized)) {
        return { changed: false };
      }
      const nextEditing = cloneTheme(state.editing.theme);
      nextEditing.tokens[role] = {
        ...nextEditing.tokens[role],
        color: normalized,
      };
      return commitEditingThemeChange(nextEditing, [`token.${role}`]);
    },

    updatePalette: (patch: PaletteColorPatch) => applyPalettePatch(patch, "edit"),
    previewPalette: (patch: PaletteColorPatch) => applyPalettePatch(patch, "preview"),
    commitPalettePreview,
    undo: () => stepHistory(past, future),
    redo: () => stepHistory(future, past),

    setEditingTheme(nextTheme: Theme): { changed: boolean } {
      if (isSameThemePalette(state.editing.theme, nextTheme)) {
        return { changed: false };
      }
      const touched = getChangedFineTuneRoles(state.editing.theme, nextTheme);
      return commitEditingThemeChange(cloneTheme(nextTheme), touched);
    },

    resetEditingToSource(): { changed: boolean } {
      if (isSameThemePalette(state.editing.theme, state.source.theme)) {
        return { changed: false };
      }
      const touched = getChangedFineTuneRoles(state.editing.theme, state.source.theme);
      return commitEditingThemeChange(cloneTheme(state.source.theme), touched);
    },

    applyExplicit: (options?: { forceFullPreview?: boolean }) =>
      hostApply.dispatchApply(false, options),
    setLiveEnabled: hostApply.setLiveEnabled,
    revertHostTheme: () => hostApply.revertHostTheme(),
    retryHostAction: hostApply.retryHostAction,
    pauseForViewSwitch: hostApply.pauseForViewSwitch,

    saveVariant(name: string): StudioDraftVariant {
      const timestamp = now();
      const entropy =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`;
      const variant: StudioDraftVariant = {
        id: `variant-${timestamp}-${requestCounter + 1}-${entropy}`,
        name: name.trim() || state.editing.theme.name,
        theme: cloneTheme(state.editing.theme),
        sourceTheme: cloneTheme(state.source.theme),
        ...(state.source.label ? { sourceLabel: state.source.label } : {}),
        ...(state.source.id ? { sourceId: state.source.id } : {}),
        ...(state.source.kind ? { sourceKind: state.source.kind } : {}),
        updatedAt: timestamp,
      };
      requestCounter += 1;

      const nextVariants = [variant, ...state.savedVariants].slice(0, MAX_STUDIO_SAVED_VARIANTS);
      const nextEditGeneration = state.editGeneration + 1;
      persistence.recordVariantAdded(variant, nextEditGeneration);

      setState({
        ...state,
        editing: {
          ...state.editing,
          updatedAt: timestamp,
        },
        savedVariants: nextVariants,
        editGeneration: nextEditGeneration,
      });

      persistChangedDraft();

      return variant;
    },

    loadVariant(variantId: string): boolean {
      const target = state.savedVariants.find((variant) => variant.id === variantId);
      if (!target) return false;
      const timestamp = now();
      const nextSource = target.sourceTheme
        ? cloneTheme(target.sourceTheme)
        : cloneTheme(state.source.theme);
      const nextEditing = touchTheme(cloneTheme(target.theme), timestamp);
      const changedRoles = getChangedFineTuneRoles(nextSource, nextEditing);
      const touched = new Set<FineTuneRoleKey>([
        ...state.editing.sessionTouchedRoles,
        ...changedRoles,
      ]);

      const nextEditGeneration = state.editGeneration + 1;
      if (target.sourceTheme) {
        persistence.recordSourceReplacement(nextEditGeneration);
      } else {
        persistence.recordRoleEdits(nextEditing, ALL_FINE_TUNE_ROLES, nextEditGeneration);
      }

      setState({
        ...state,
        // A legacy pin with its own base can show the theme name, but must
        // not inherit the picker identity of a different, more recent source.
        source: target.sourceTheme
          ? {
              theme: nextSource,
              ...(target.sourceLabel ? { label: target.sourceLabel } : {}),
              ...(target.sourceId ? { id: target.sourceId } : {}),
              ...(target.sourceKind ? { kind: target.sourceKind } : {}),
            }
          : state.source,
        editing: {
          theme: nextEditing,
          changedRoles,
          sessionTouchedRoles: Array.from(touched),
          updatedAt: timestamp,
          hasChangesFromSource: changedRoles.length > 0,
        },
        hostApply: {
          ...state.hostApply,
          status: changedRoles.length > 0 ? "unapplied" : "idle",
        },
        editGeneration: nextEditGeneration,
      });

      persistChangedDraft();
      if (state.hostApply.liveEnabled) hostApply.dispatchApply(true);
      return true;
    },

    removeVariant(variantId: string): boolean {
      const nextVariants = state.savedVariants.filter((variant) => variant.id !== variantId);
      if (nextVariants.length === state.savedVariants.length) return false;

      const timestamp = now();
      const nextEditGeneration = state.editGeneration + 1;
      persistence.recordVariantDeleted(variantId, nextEditGeneration);
      setState({
        ...state,
        editing: {
          ...state.editing,
          updatedAt: timestamp,
        },
        savedVariants: nextVariants,
        editGeneration: nextEditGeneration,
      });

      persistChangedDraft();
      return true;
    },

    retryPersistence: persistence.retryPersistence,
    dismissPersistenceError: persistence.dismissPersistenceError,
    clearDraft: persistence.clearDraft,
    exportDraftJson: persistence.exportDraftJson,
    persistDraftOnPageHide: persistence.persistDraftOnPageHide,

    requestActiveThemeSnapshot: () => requestSourceSnapshot(null),

    requestInstalledThemes(): { sent: boolean; requestId?: string } {
      if (disposed || !transport.isAvailable()) return { sent: false };
      const requestId = nextRequestId("installed-themes");
      installedThemesTimer = clearTimer(installedThemesTimer);

      const sent = transport.listInstalledThemes(requestId);
      if (!sent) {
        setState({
          ...state,
          installedThemes: {
            ...state.installedThemes,
            status: "error",
            pendingRequestId: null,
            lastError: "Failed to request installed themes",
          },
        });
        return { sent: false, requestId };
      }

      setState({
        ...state,
        installedThemes: {
          ...state.installedThemes,
          status: "loading",
          pendingRequestId: requestId,
          lastError: null,
        },
      });

      installedThemesTimer = setTimeout(() => {
        installedThemesTimer = null;
        if (state.installedThemes.pendingRequestId !== requestId) return;
        setState({
          ...state,
          installedThemes: {
            ...state.installedThemes,
            status: "error",
            pendingRequestId: null,
            lastError: `Installed themes request timed out after ${timeoutMs}ms`,
          },
        });
      }, timeoutMs);

      return { sent: true, requestId };
    },

    requestLoadInstalledTheme: (themeId: string) => requestSourceSnapshot(themeId),

    applyDeeplinkTheme(
      incomingTheme: Theme,
      options?: { onDispatched?: (result: DeeplinkApplyResult) => void },
    ): DeeplinkApplyResult {
      if (disposed) return { sent: false, reason: "disposed" };
      const restorePendingOrFailed =
        transport.isAvailable() &&
        (!state.draftPersistence.hydrated ||
          state.draftPersistence.status === "restoring" ||
          state.draftPersistence.status === "error");
      if (restorePendingOrFailed) {
        // Invalidate any in-flight snapshot import immediately so a superseded import
        // cannot overwrite source or pins before host restore completes.
        snapshotImportTimer = clearTimer(snapshotImportTimer);
        pendingPreHydrationLiveSync = null;
        if (
          state.snapshotImport.pendingRequestId !== null ||
          state.snapshotImport.status !== "idle"
        ) {
          setSnapshotImport({
            status: "idle",
            pendingRequestId: null,
            pendingThemeId: null,
            lastError: null,
          });
        }
        pendingPreHydrationDeeplink = {
          theme: cloneTheme(incomingTheme),
          onDispatched: options?.onDispatched,
        };
        const reason =
          state.draftPersistence.status === "error" ? "restore-error" : "awaiting-hydration";
        if (reason === "restore-error") {
          options?.onDispatched?.({ sent: false, queued: true, reason });
        }
        return { sent: false, queued: true, reason };
      }
      const result = executeDeeplinkThemeApply(incomingTheme);
      options?.onDispatched?.(result);
      return result;
    },

    applyImportedSourceTheme: (...args: Parameters<typeof applyImportedSourceTheme>) => {
      // The sample picker uses this entry point. Hydration and live snapshots do not.
      pendingPreHydrationDeeplink = null;
      applyImportedSourceTheme(...args);
    },
  };
};

export type StudioDraftStore = ReturnType<typeof createStudioDraftStore>;
