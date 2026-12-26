import { createEditHistory, startHistory, type EditHistory } from "@/shared/domain/editHistory";
import {
  cloneTheme,
  defaultTheme,
  sameLocks,
  type Theme,
  type TokenKey,
} from "@/shared/model/models";
import { areThemesColorEqual, type FineTuneUiRole } from "@/shared/infra/vscode";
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
  type CurrentThemeSnapshotMessage,
} from "@/shared/infra/vscodeBridge";
import type { createStudioDraftPersistence } from "@/extension/drafts/studioDraftPersistence";
import type { createStudioHostApply } from "@/extension/drafts/studioHostApply";
import type {
  CreateStudioDraftStoreOptions,
  StudioDraftState,
  StudioDraftTransport,
} from "@/extension/drafts/studioDraftTypes";

export const STUDIO_HOST_TIMEOUT_MS = 8000;
export const STUDIO_DRAFT_CACHE_NAMESPACE = "huefy.studioDraft.v1";

export type PaletteColorPatch = Partial<Record<FineTuneUiRole, string>> &
  Partial<Record<TokenKey, string>>;

export type StudioSnapshot = {
  theme: Theme;
  source: StudioDraftState["source"];
};

export type DeeplinkApplyResult = {
  sent: boolean;
  queued?: boolean;
  requestId?: string;
  reason?: string;
};

export type PendingPreHydrationDeeplink = {
  theme: Theme;
  onDispatched?: (result: DeeplinkApplyResult) => void;
};

export type StudioHostApplyController = ReturnType<typeof createStudioHostApply>;
export type StudioDraftPersistenceController = ReturnType<typeof createStudioDraftPersistence>;

export type StudioDraftStoreRuntime = {
  readonly options: CreateStudioDraftStoreOptions;
  readonly timeoutMs: number;
  readonly now: () => number;
  readonly transport: StudioDraftTransport;
  readonly initialSource: Theme;
  readonly initialEditing: Theme;
  readonly initialTimestamp: number;
  readonly listeners: Set<() => void>;
  unsubscribers: Array<() => void>;
  started: boolean;
  disposed: boolean;
  snapshotImportTimer: ReturnType<typeof setTimeout> | null;
  installedThemesTimer: ReturnType<typeof setTimeout> | null;
  snapshotRequestedAtEditGeneration: number;
  latestLiveSyncSeq: number;
  latestInstalledThemesSeq: number;
  pendingPreHydrationLiveSync: CurrentThemeSnapshotMessage | null;
  pendingPreHydrationDeeplink: PendingPreHydrationDeeplink | null;
  getState: () => StudioDraftState;
  getHistory: () => EditHistory<StudioSnapshot>;
  isDisposed: () => boolean;
  nextRequestSeq: () => number;
  nextRequestId: (prefix: string) => string;
  setState: (next: StudioDraftState, nextHistory?: EditHistory<StudioSnapshot>) => void;
  patchStateSilent: (patch: Partial<StudioDraftState>) => void;
  setSnapshotImport: (snapshotImport: StudioDraftState["snapshotImport"]) => void;
  clearSnapshotImportTimer: () => void;
  clearInstalledThemesTimer: () => void;
};

export type StudioDraftStoreContext = StudioDraftStoreRuntime & {
  readonly hostApply: StudioHostApplyController;
  readonly persistence: StudioDraftPersistenceController;
};

export const IDLE_SNAPSHOT_IMPORT: StudioDraftState["snapshotImport"] = {
  status: "idle",
  pendingRequestId: null,
  pendingThemeId: null,
  lastError: null,
};

export const clearTimer = (timer: ReturnType<typeof setTimeout> | null) => {
  if (timer !== null) clearTimeout(timer);
  return null;
};

export const isSameThemePalette = (a: Theme, b: Theme): boolean => areThemesColorEqual(a, b);

export const isSameSource = (a: StudioDraftState["source"], b: StudioDraftState["source"]) =>
  a.id === b.id &&
  a.label === b.label &&
  a.kind === b.kind &&
  a.theme.name === b.theme.name &&
  isSameThemePalette(a.theme, b.theme);

export const isSameSnapshot = (a: StudioSnapshot, b: StudioSnapshot) =>
  isSameThemePalette(a.theme, b.theme) &&
  sameLocks(a.theme, b.theme) &&
  isSameSource(a.source, b.source);

export const studioHistory = createEditHistory<StudioSnapshot>(isSameSnapshot);

export const snapshotOf = (
  current: Pick<StudioDraftState, "editing" | "source">,
): StudioSnapshot => ({
  theme: current.editing.theme,
  source: current.source,
});

export const persistChangedDraft = (ctx: StudioDraftStoreContext, reportCacheResult = false) =>
  ctx.getState().draftPersistence.hydrated
    ? ctx.persistence.save()
    : ctx.persistence.cacheCurrentDraft(reportCacheResult);

export const createDefaultTransport = (): StudioDraftTransport => ({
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

const createInitialStudioDraftState = (
  options: CreateStudioDraftStoreOptions,
  initialSource: Theme,
  initialEditing: Theme,
  initialTimestamp: number,
): StudioDraftState => ({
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
  snapshotImport: IDLE_SNAPSHOT_IMPORT,
  installedThemes: {
    status: "idle",
    themes: [],
    activeThemeId: null,
    activeThemeLabel: null,
    pendingRequestId: null,
    lastError: null,
  },
  editGeneration: 0,
});

export const createStoreContext = (
  options: CreateStudioDraftStoreOptions,
  createControllers: (
    runtime: StudioDraftStoreRuntime,
    getContext: () => StudioDraftStoreContext,
  ) => {
    hostApply: StudioHostApplyController;
    persistence: StudioDraftPersistenceController;
  },
): StudioDraftStoreContext => {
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
  const nextRequestSeq = () => {
    requestCounter += 1;
    return requestCounter;
  };
  const nextRequestId = (prefix: string) => `${prefix}-${nextRequestSeq()}`;

  let state = createInitialStudioDraftState(
    options,
    initialSource,
    initialEditing,
    initialTimestamp,
  );
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());
  let history: EditHistory<StudioSnapshot> = startHistory(snapshotOf(state));

  const setState = (next: StudioDraftState, nextHistory?: EditHistory<StudioSnapshot>) => {
    // Restores and ambient host sync reset history; host receipts and pin saves keep it.
    if (nextHistory) {
      history = nextHistory;
    } else if (next.editing.theme !== state.editing.theme || next.source !== state.source) {
      history = startHistory(snapshotOf(next));
    }
    state = { ...next, canUndo: history.past.length > 0, canRedo: history.future.length > 0 };
    emit();
  };

  const runtime: StudioDraftStoreRuntime = {
    options,
    timeoutMs,
    now,
    transport,
    initialSource,
    initialEditing,
    initialTimestamp,
    listeners,
    unsubscribers: [],
    started: false,
    disposed: false,
    snapshotImportTimer: null,
    installedThemesTimer: null,
    snapshotRequestedAtEditGeneration: 0,
    latestLiveSyncSeq: -1,
    latestInstalledThemesSeq: -1,
    pendingPreHydrationLiveSync: null,
    pendingPreHydrationDeeplink: null,
    getState: () => state,
    getHistory: () => history,
    isDisposed: () => runtime.disposed,
    nextRequestSeq,
    nextRequestId,
    setState,
    patchStateSilent: (patch) => {
      state = { ...state, ...patch };
    },
    setSnapshotImport: (snapshotImport) => setState({ ...state, snapshotImport }),
    clearSnapshotImportTimer: () => {
      runtime.snapshotImportTimer = clearTimer(runtime.snapshotImportTimer);
    },
    clearInstalledThemesTimer: () => {
      runtime.installedThemesTimer = clearTimer(runtime.installedThemesTimer);
    },
  };

  let context: StudioDraftStoreContext | null = null;
  const getContext = (): StudioDraftStoreContext => {
    if (!context) throw new Error("StudioDraftStoreContext accessed before initialization");
    return context;
  };

  const controllers = createControllers(runtime, getContext);
  context = Object.assign(runtime, controllers);
  return context;
};
