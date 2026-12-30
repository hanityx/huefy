import { afterEach, describe, expect, it, vi } from "vitest";
import { getWcagContrastRatio } from "../../../scripts/qa/validators/colors.mjs";
import {
  MAX_STUDIO_SAVED_VARIANTS,
  STUDIO_DRAFT_CACHE_NAMESPACE,
  STUDIO_HOST_TIMEOUT_MS,
  createStudioDraftStore,
  type StudioDraftTransport,
} from "../../../src/extension/drafts/studioDraftStore";
import type {
  BridgeResultMessage,
  CurrentThemeSnapshotMessage,
  InstalledThemesMessage,
  StudioDraftPayload,
  StudioDraftStateMessage,
} from "../../../src/shared/infra/vscodeBridge";
import { cloneTheme, defaultTheme, lockedRolesOf } from "../../../src/shared/model/models";
import { buildPreservedVsCodeDocument } from "../../../src/shared/infra/portableVsCodeTheme";
import { createStudioDraftStorage } from "../../../extensions/vscode/src/host/studioDraftStorage";
import { createWebviewMessageHandler } from "../../../extensions/vscode/src/host/messageHandler";
import type { ThemePayload } from "../../../extensions/vscode/src/protocol/stateGuards";

type MockWebviewApi = {
  postMessage: (message: unknown) => void;
  getState?: () => unknown;
  setState?: (state: unknown) => unknown;
};

type MockWindow = {
  acquireVsCodeApi?: () => MockWebviewApi;
  addEventListener?: (type: string, handler: EventListenerOrEventListenerObject) => void;
  removeEventListener?: (type: string, handler: EventListenerOrEventListenerObject) => void;
};

const getWindowTarget = () => globalThis as typeof globalThis & { window?: MockWindow };

afterEach(() => {
  vi.useRealTimers();
  vi.resetModules();
  delete getWindowTarget().window;
});

const createMockTransport = () => {
  let cachedDraft: unknown = null;
  let available = true;
  let failSaveTransport = false;

  const postedApplies: Array<{ payload: unknown; requestId: string; live: boolean }> = [];
  const postedReverts: string[] = [];
  const postedSaves: Array<{ draft: StudioDraftPayload; requestId: string }> = [];
  const postedRestores: string[] = [];
  const postedClears: string[] = [];
  const postedSnapshots: string[] = [];
  let clearLiveQueueCount = 0;

  let resultListener: ((message: BridgeResultMessage) => void) | null = null;
  let draftStateListener: ((message: StudioDraftStateMessage) => void) | null = null;
  let snapshotListener: ((message: CurrentThemeSnapshotMessage) => void) | null = null;
  let installedListener: ((message: InstalledThemesMessage) => void) | null = null;

  const transport: StudioDraftTransport = {
    isAvailable: () => available,
    readCachedDraft: () => cachedDraft,
    writeCachedDraft: (draft) => {
      cachedDraft = draft ?? null;
      return true;
    },
    postApplyFineTune: (payload, requestId, live) => {
      postedApplies.push({ payload, requestId, live });
      return available;
    },
    postRevertTheme: (requestId) => {
      postedReverts.push(requestId);
      return available;
    },
    postClearLiveApplyQueue: () => {
      clearLiveQueueCount += 1;
      return available;
    },
    requestStudioDraft: (requestId) => {
      postedRestores.push(requestId);
      return available;
    },
    saveStudioDraft: (draft, requestId) => {
      postedSaves.push({ draft, requestId });
      return available && !failSaveTransport;
    },
    clearStudioDraft: (requestId) => {
      postedClears.push(requestId);
      return available;
    },
    requestCurrentThemeSnapshot: (requestId) => {
      postedSnapshots.push(requestId);
      return available;
    },
    listInstalledThemes: () => available,
    loadInstalledTheme: () => available,
    subscribeResults: (fn) => {
      resultListener = fn;
      return () => {
        resultListener = null;
      };
    },
    subscribeDraftState: (fn) => {
      draftStateListener = fn;
      return () => {
        draftStateListener = null;
      };
    },
    subscribeSnapshot: (fn) => {
      snapshotListener = fn;
      return () => {
        snapshotListener = null;
      };
    },
    subscribeInstalledThemes: (fn) => {
      installedListener = fn;
      return () => {
        installedListener = null;
      };
    },
  };

  return {
    transport,
    postedApplies,
    postedReverts,
    postedSaves,
    postedRestores,
    postedClears,
    postedSnapshots,
    getClearLiveQueueCount: () => clearLiveQueueCount,
    setAvailable: (v: boolean) => {
      available = v;
    },
    setFailSaveTransport: (v: boolean) => {
      failSaveTransport = v;
    },
    setCachedDraft: (v: unknown) => {
      cachedDraft = v;
    },
    getCachedDraft: () => cachedDraft,
    emitResult: (msg: BridgeResultMessage) => resultListener?.(msg),
    emitDraftState: (msg: StudioDraftStateMessage) => draftStateListener?.(msg),
    emitSnapshot: (msg: CurrentThemeSnapshotMessage) => snapshotListener?.(msg),
    emitInstalledThemes: (msg: InstalledThemesMessage) => installedListener?.(msg),
  };
};

describe("vscodeBridgeApi namespaced state cache & reacquisition", () => {
  it("preserves unrelated webview shell state and reacquires API cleanly across mounts", async () => {
    let rawState: unknown = { activeTab: "packs", shellScroll: 240 };
    const postMessage1 = vi.fn();
    const target = getWindowTarget();
    target.window = {
      acquireVsCodeApi: () => ({
        postMessage: postMessage1,
        getState: () => rawState,
        setState: (next) => {
          rawState = next;
        },
      }),
    };

    const api = await import("../../../src/shared/infra/vscodeBridgeApi");
    expect(
      api.setVsCodeWebviewNamespacedState(STUDIO_DRAFT_CACHE_NAMESPACE, {
        version: 1,
        marker: "a",
      }),
    ).toBe(true);

    expect(rawState).toEqual({
      activeTab: "packs",
      shellScroll: 240,
      [STUDIO_DRAFT_CACHE_NAMESPACE]: { version: 1, marker: "a" },
    });
    expect(api.getVsCodeWebviewNamespacedState(STUDIO_DRAFT_CACHE_NAMESPACE)).toEqual({
      version: 1,
      marker: "a",
    });

    // Simulate panel recreation with a fresh acquireVsCodeApi instance.
    const postMessage2 = vi.fn();
    let rawState2: unknown = { activeTab: "studio" };
    target.window.acquireVsCodeApi = () => ({
      postMessage: postMessage2,
      getState: () => rawState2,
      setState: (next) => {
        rawState2 = next;
      },
    });

    expect(api.postVsCodeBridgeMessage({ type: "webview-ready" })).toBe(true);
    expect(postMessage2).toHaveBeenCalledWith({ type: "webview-ready" });
    expect(api.setVsCodeWebviewNamespacedState(STUDIO_DRAFT_CACHE_NAMESPACE, { marker: "b" })).toBe(
      true,
    );
    expect(rawState2).toEqual({
      activeTab: "studio",
      [STUDIO_DRAFT_CACHE_NAMESPACE]: { marker: "b" },
    });
  });
});

describe("Studio palette history", () => {
  it("previews every drag sample but undoes and redoes the entire gesture once", () => {
    const store = createStudioDraftStore({ transport: createMockTransport().transport });
    const initial = store.getState().source.theme;
    expect(store.getState()).toMatchObject({ canUndo: false, canRedo: false });

    store.previewPalette({ background: "#123456" });
    expect(store.getState().editing.theme.ui.background).toBe("#123456");
    store.previewPalette({ background: "#203040", keyword: "#ff6699" });
    store.commitPalettePreview();
    store.commitPalettePreview();
    expect(store.getState()).toMatchObject({ canUndo: true, canRedo: false });

    store.undo();
    expect(store.getState()).toMatchObject({
      editing: { changedRoles: [], hasChangesFromSource: false },
      canUndo: false,
      canRedo: true,
    });
    expect(store.getState().editing.theme.ui).toEqual(initial.ui);
    expect(store.getState().editing.theme.tokens).toEqual(initial.tokens);
    store.redo();
    expect(store.getState().editing.theme.ui.background).toBe("#203040");
    expect(store.getState().editing.theme.tokens.keyword.color).toBe("#ff6699");
    expect(store.getState().source.theme).toEqual(defaultTheme);
    store.dispose();
  });

  it("keeps redo through no-op previews, but clears it on a new one-off edit", () => {
    const store = createStudioDraftStore({ transport: createMockTransport().transport });
    store.updatePalette({ background: "#223344" });
    store.setTokenColor("keyword", "#aabbcc");
    store.undo();
    expect(store.getState().editing.changedRoles).toEqual(["ui.background"]);
    store.previewPalette({ background: "#334455" });
    store.previewPalette({ background: "#223344" });
    store.commitPalettePreview();
    store.setUiColor("background", "#223344");
    expect(store.getState().canRedo).toBe(true);
    store.resetEditingToSource();
    expect(store.getState().canRedo).toBe(false);
    store.redo();
    expect(store.getState().editing.changedRoles).toEqual([]);
    store.undo();
    expect(store.getState().editing.theme.ui.background).toBe("#223344");
    store.undo();
    expect(store.getState().canUndo).toBe(false);
    store.dispose();
  });

  it("preserves prior draft and source across a source switch via undo and redo", () => {
    const store = createStudioDraftStore({ transport: createMockTransport().transport });
    store.updatePalette({ background: "#123456" });
    store.setUiColor("background", "#234567");
    store.undo();
    store.previewPalette({ background: "#abcdef" });
    const imported = cloneTheme(defaultTheme);
    imported.ui.background = "#654321";
    store.applyImportedSourceTheme(imported, { kind: "installed", id: "other" });
    store.commitPalettePreview();
    expect(store.getState()).toMatchObject({
      canUndo: true,
      canRedo: false,
      source: { kind: "installed", id: "other" },
      editing: { theme: { ui: { background: "#654321" } }, changedRoles: [] },
    });

    store.undo();
    expect(store.getState()).toMatchObject({
      canUndo: true,
      canRedo: true,
      source: { kind: "default" },
      editing: {
        theme: { ui: { background: "#abcdef" } },
        changedRoles: ["ui.background"],
        hasChangesFromSource: true,
      },
    });
    expect(store.getState().source.id).toBeUndefined();

    store.undo();
    expect(store.getState().editing.theme.ui.background).toBe("#123456");

    store.redo();
    store.redo();
    expect(store.getState()).toMatchObject({
      canUndo: true,
      canRedo: false,
      source: { kind: "installed", id: "other" },
      editing: {
        theme: { ui: { background: "#654321" } },
        changedRoles: [],
        hasChangesFromSource: false,
      },
    });
    store.dispose();
  });

  it("restores the prior draft and source when undoing after loading a saved variant", () => {
    const store = createStudioDraftStore({ transport: createMockTransport().transport });
    store.updatePalette({ background: "#123456" });
    const pin = store.saveVariant("Dark Pin");

    const imported = cloneTheme(defaultTheme);
    imported.name = "Dracula Official";
    imported.ui.background = "#282a36";
    store.applyImportedSourceTheme(imported, {
      kind: "installed",
      id: "ext.dracula",
      label: "Dracula Official",
    });
    store.setTokenColor("keyword", "#ff79c6");

    expect(store.loadVariant(pin.id)).toBe(true);
    expect(store.getState()).toMatchObject({
      canUndo: true,
      canRedo: false,
      source: { kind: "default" },
      editing: { theme: { ui: { background: "#123456" } } },
    });

    store.undo();
    expect(store.getState()).toMatchObject({
      canUndo: true,
      canRedo: true,
      source: { kind: "installed", id: "ext.dracula", label: "Dracula Official" },
      editing: {
        theme: { ui: { background: "#282a36" }, tokens: { keyword: { color: "#ff79c6" } } },
        changedRoles: ["token.keyword"],
      },
    });

    store.redo();
    expect(store.getState()).toMatchObject({
      source: { kind: "default" },
      editing: { theme: { ui: { background: "#123456" } } },
    });
    store.dispose();
  });

  it("retains redo when Live echoes the same source after undoing to the original", () => {
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
    });
    const source = {
      type: "current-theme-snapshot",
      liveSync: true,
      themeId: "test::Dark Modern",
      payload: { name: "Dark Modern (Current)", colors: { "editor.background": "#1f1f1f" } },
    } as const;
    const ack = (revision: number) =>
      mock.emitResult({
        type: "studio-draft-result",
        ok: true,
        revision,
        requestId: mock.postedSaves.at(-1)!.requestId,
      });
    mock.emitSnapshot(source);
    store.setLiveEnabled(true);
    store.updatePalette({ background: "#ffffff" });
    ack(1);
    store.undo();
    ack(2);
    expect(store.getState().canRedo).toBe(true);
    // Installed themes use the plain label; the snapshot adds "(Current)".
    mock.emitInstalledThemes({
      type: "installed-themes",
      themes: [],
      activeThemeId: source.themeId,
      activeThemeLabel: "Dark Modern",
    });
    mock.emitSnapshot(source);
    expect(store.getState().canRedo).toBe(true);
    store.redo();
    expect(store.getState().editing.theme.ui.background.toLowerCase()).toBe("#ffffff");

    ack(3);
    store.undo();
    ack(4);
    mock.emitSnapshot({
      ...source,
      payload: { name: source.payload.name, colors: { "editor.background": "#272727" } },
    });
    expect(store.getState().editing.theme.ui.background).toBe("#272727");
    expect(store.getState().canRedo).toBe(false);
    store.dispose();
  });

  it("saves and applies undo through Live without rolling back pins or host settings", () => {
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
    });
    store.updatePalette({ background: "#123456" });
    store.updatePalette({ background: "#abcdef" });
    const pin = store.saveVariant("Pinned");
    store.setLiveEnabled(true);
    store.undo();
    expect(store.getState().savedVariants).toEqual([pin]);
    expect(store.getState().hostApply.liveEnabled).toBe(true);
    expect(mock.getCachedDraft()).toMatchObject({
      editingTheme: { ui: { background: "#123456" } },
    });
    expect(mock.postedApplies.at(-1)).toMatchObject({
      live: true,
      payload: { "workbench.colorCustomizations": { "editor.background": "#123456" } },
    });
    store.redo();
    expect(mock.postedApplies.at(-1)).toMatchObject({
      live: true,
      payload: { "workbench.colorCustomizations": { "editor.background": "#abcdef" } },
    });
    store.dispose();
  });

  it("paces continuous previewPalette frames during live drag and flushes immediately on commit", () => {
    vi.useFakeTimers();
    let nowMs = 1_000;
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport, now: () => nowMs });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
    });
    store.setLiveEnabled(true);
    expect(mock.postedApplies).toHaveLength(0);

    // First drag frame dispatches immediately; subsequent frames while in-flight coalesce.
    store.previewPalette({ background: "#111122" });
    store.previewPalette({ background: "#222233" });
    store.previewPalette({ background: "#333344" });
    expect(mock.postedApplies).toHaveLength(1);
    const firstReq = mock.postedApplies[0]!;
    expect(firstReq.payload).toMatchObject({
      "workbench.colorCustomizations": { "editor.background": "#111122" },
    });

    // Fast ACK within the pace window holds the next preview until the cooldown expires.
    nowMs += 60;
    mock.emitResult({ type: "apply-result", requestId: firstReq.requestId, ok: true, live: true });
    expect(mock.postedApplies).toHaveLength(1);
    expect(store.getState().hostApply.pendingKind).toBe("live");

    // Advancing past the pace interval flushes the latest coalesced palette.
    nowMs += 200;
    vi.advanceTimersByTime(200);
    expect(mock.postedApplies).toHaveLength(2);
    const secondReq = mock.postedApplies[1]!;
    expect(secondReq.payload).toMatchObject({
      "workbench.colorCustomizations": { "editor.background": "#333344" },
    });

    // Dragging again and releasing flushes the final palette immediately without waiting.
    nowMs += 40;
    mock.emitResult({
      type: "apply-result",
      requestId: secondReq.requestId,
      ok: true,
      live: true,
    });
    store.previewPalette({ background: "#445566" });
    expect(mock.postedApplies).toHaveLength(2);
    store.commitPalettePreview();
    expect(mock.postedApplies).toHaveLength(3);
    const finalReq = mock.postedApplies[2]!;
    expect(finalReq.payload).toMatchObject({
      "workbench.colorCustomizations": { "editor.background": "#445566" },
    });

    mock.emitResult({
      type: "apply-result",
      requestId: finalReq.requestId,
      ok: true,
      live: true,
    });
    expect(store.getState().hostApply.status).toBe("applied");
    store.dispose();
  });
});

describe("studioDraftStore 4-state lifecycle, timeout, Retry, and request-ID guards", () => {
  it("does not treat a rejected host draft as empty or save over it", () => {
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    const draft = {
      version: 1 as const,
      sourceTheme: defaultTheme,
      editingTheme: defaultTheme,
      updatedAt: 10,
    };
    mock.emitDraftState({
      type: "studio-draft-state",
      requestId: mock.postedRestores[0],
      ok: true,
      draft: { ...draft, baseRevision: -1 },
    });
    store.setUiColor("background", "#234567");
    expect(store.getState().draftPersistence).toMatchObject({
      hydrated: false,
      status: "error",
      failedAction: "restore",
      canRetry: true,
    });
    expect(mock.postedSaves).toHaveLength(0);
    store.retryPersistence();
    mock.emitDraftState({
      type: "studio-draft-state",
      requestId: mock.postedRestores[1],
      ok: true,
      draft: { ...draft, revision: 25 },
    });
    expect(mock.postedSaves[0]?.draft).toMatchObject({
      baseRevision: 25,
      editingTheme: { ui: { background: "#234567" } },
    });
    store.dispose();
  });

  it("opens legacy webview cache colors without missing typography overwriting host settings", () => {
    const mock = createMockTransport();
    const sparse = {
      name: "Legacy",
      ui: { ...defaultTheme.ui, background: "#123abc" },
      tokens: defaultTheme.tokens,
    };
    mock.setCachedDraft({ version: 1, sourceTheme: sparse, editingTheme: sparse });
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    expect(store.getState().editing.theme).toMatchObject({
      ui: sparse.ui,
      typography: defaultTheme.typography,
    });
    expect(mock.postedSaves).toHaveLength(0);
    store.dispose();
  });

  it("completes host restore before saving/applying and honors latest-ID ACK only", () => {
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();

    expect(store.getState().draftPersistence.hydrated).toBe(false);
    expect(store.getState().draftPersistence.status).toBe("restoring");
    expect(mock.postedRestores).toHaveLength(1);
    expect(mock.postedSaves).toHaveLength(0);
    expect(mock.postedApplies).toHaveLength(0);

    // Host restores with empty draft and no applied state.
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      hasAppliedState: false,
      requestId: mock.postedRestores[0],
    });

    expect(store.getState().draftPersistence.hydrated).toBe(true);
    expect(store.getState().draftPersistence.status).toBe("idle");

    // Edit background -> queues draft save; apply explicitly -> pending until matching ACK.
    store.setUiColor("background", "#111827");
    expect(mock.postedSaves).toHaveLength(1);
    expect(store.getState().hostApply.status).toBe("unapplied");

    const apply1 = store.applyExplicit();
    expect(apply1.sent).toBe(true);
    expect(store.getState().hostApply.status).toBe("pending");

    // Stale ACK from an older request must be ignored.
    mock.emitResult({
      type: "apply-result",
      requestId: "apply-stale",
      ok: true,
      colorsOnly: true,
      live: false,
    });
    expect(store.getState().hostApply.status).toBe("pending");

    // Matching ACK transitions to applied.
    mock.emitResult({
      type: "apply-result",
      requestId: apply1.requestId!,
      ok: true,
      colorsOnly: true,
      live: false,
      appliedAt: 12345,
    });
    expect(store.getState().hostApply.status).toBe("applied");
    expect(store.getState().hostApply.lastAckedRequestId).toBe(apply1.requestId);

    // Editing after confirmation immediately marks status as unapplied.
    store.setTokenColor("keyword", "#ff6699");
    expect(store.getState().hostApply.status).toBe("unapplied");

    // Switching away from Studio pauses live, clears queue, and invalidates confirmation.
    store.setLiveEnabled(true);
    store.pauseForViewSwitch();
    expect(store.getState().hostApply.liveEnabled).toBe(false);
    expect(mock.getClearLiveQueueCount()).toBeGreaterThanOrEqual(1);
    expect(store.getState().hostApply.lastAckedRequestId).toBeNull();

    store.dispose();
  });

  it("handles 8-second timeout by keeping draft, disabling live, marking host unknown, and ignoring late ACK", () => {
    vi.useFakeTimers();
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();

    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
    });

    store.setUiColor("background", "#102030");
    store.setLiveEnabled(true);
    expect(mock.postedApplies).toHaveLength(1);
    const liveReqId = mock.postedApplies[0]!.requestId;

    vi.advanceTimersByTime(STUDIO_HOST_TIMEOUT_MS);

    expect(store.getState().editing.theme.ui.background).toBe("#102030");
    expect(store.getState().hostApply.liveEnabled).toBe(false);
    expect(store.getState().hostApply.status).toBe("unknown");
    expect(store.getState().hostApply.pendingRequestId).toBeNull();

    // Late ACK arriving after timeout cannot claim applied.
    mock.emitResult({
      type: "apply-result",
      requestId: liveReqId,
      ok: true,
      colorsOnly: true,
      live: true,
    });
    expect(store.getState().hostApply.status).toBe("unknown");

    store.dispose();
  });

  it("distinguishes mismatched restore IDs from an untagged host snapshot", () => {
    vi.useFakeTimers();
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport, timeoutMs: 100 });
    store.start();
    const restoreId = mock.postedRestores[0]!;
    const hostSource = { ...cloneTheme(defaultTheme), name: "Host baseline" };

    mock.emitDraftState({
      type: "studio-draft-state",
      requestId: restoreId + "-stale",
      ok: false,
      error: "Out-of-order restore",
    });
    expect(store.getState().draftPersistence).toMatchObject({
      status: "restoring",
      pendingRequestId: restoreId,
      lastError: null,
    });

    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: {
        version: 1,
        sourceTheme: hostSource,
        editingTheme: hostSource,
        updatedAt: 17,
        revision: 4,
      },
    });
    vi.advanceTimersByTime(100);
    expect(store.getState().source.theme.name).toBe("Host baseline");
    expect(store.getState().draftPersistence).toMatchObject({
      status: "saved",
      pendingRequestId: null,
      confirmedUpdatedAt: 17,
      hydrated: true,
    });
    expect(mock.postedSaves).toHaveLength(0);
    store.dispose();
  });

  it("ignores a tagged restore after its deadline without dropping valid untagged hydration", () => {
    vi.useFakeTimers();
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport, timeoutMs: 100 });
    store.start();
    const expired = mock.postedRestores[0]!;

    vi.advanceTimersByTime(100);
    expect(store.getState().draftPersistence).toMatchObject({
      status: "error",
      failedAction: "restore",
      pendingRequestId: null,
      hydrated: false,
    });
    const baseline = store.getState();

    const previousSource = { ...cloneTheme(defaultTheme), name: "Previous host read" };
    const draft = {
      version: 1 as const,
      sourceTheme: previousSource,
      editingTheme: previousSource,
      updatedAt: 77,
      revision: 14,
    };
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: expired,
      draft,
      hasAppliedState: true,
    });
    expect(store.getState()).toEqual(baseline);
    expect(mock.getCachedDraft()).toBeNull();
    expect(mock.postedSaves).toHaveLength(0);

    mock.emitDraftState({ type: "studio-draft-state", ok: true, draft, hasAppliedState: true });
    expect(store.getState().draftPersistence).toMatchObject({
      status: "saved",
      failedAction: null,
      pendingRequestId: null,
      hydrated: true,
    });
    expect(store.getState().source.theme.name).toBe("Previous host read");
    expect(store.getState().hostApply.hasHostAppliedState).toBe(true);
    store.dispose();
  });

  it("cannot replace an in-flight save with an untagged draft notification", () => {
    const mock = createMockTransport();
    const store = createStudioDraftStore({
      transport: mock.transport,
      initialSourceLabel: "Original",
    });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      requestId: mock.postedRestores[0]!,
      ok: true,
      draft: null,
    });
    store.setUiColor("background", "#193857");
    const saving = mock.postedSaves[0]!;

    const unsolicited = { ...cloneTheme(defaultTheme), name: "Overlapping host read" };
    unsolicited.tokens.keyword.color = "#112233";
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: {
        version: 1,
        sourceTheme: unsolicited,
        editingTheme: unsolicited,
        updatedAt: 31,
        revision: 9,
      },
    });
    const whileSaving = store.getState();

    store.setTokenColor("keyword", "#9f8e7d");
    expect(mock.postedSaves).toHaveLength(1);
    mock.emitResult({
      type: "studio-draft-result",
      requestId: saving.requestId,
      ok: true,
      revision: 1,
    });
    expect(mock.postedSaves).toHaveLength(2);
    expect(whileSaving.draftPersistence).toMatchObject({
      status: "saving",
      pendingRequestId: saving.requestId,
      hydrated: true,
    });
    expect(whileSaving.source.label).toBe("Original");
    const queued = mock.postedSaves[1]!;
    expect(queued.draft).toMatchObject({
      baseRevision: 1,
      sourceLabel: "Original",
      editingTheme: {
        ui: { background: "#193857" },
        tokens: { keyword: { color: "#9f8e7d" } },
      },
    });
    mock.emitResult({
      type: "studio-draft-result",
      requestId: queued.requestId,
      ok: true,
      revision: 2,
    });
    expect(store.getState().draftPersistence).toMatchObject({
      status: "saved",
      pendingRequestId: null,
      canRetry: false,
    });
    expect(store.persistDraftOnPageHide()).toBe(false);
    store.dispose();
  });

  it("keeps a queued generation and Clear fenced from duplicate and out-of-order save receipts", () => {
    vi.useFakeTimers();
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      requestId: mock.postedRestores[0]!,
      ok: true,
      draft: null,
      clearedRevision: 10,
    });

    store.setUiColor("background", "#102132");
    const first = mock.postedSaves[0]!;
    expect(first.draft).toMatchObject({ baseRevision: 10 });
    store.setTokenColor("keyword", "#abc");
    expect(mock.postedSaves).toHaveLength(1);
    mock.emitResult({
      type: "studio-draft-result",
      requestId: first.requestId,
      ok: true,
      revision: 11,
    });
    const second = mock.postedSaves[1]!;
    expect(second.draft).toMatchObject({
      baseRevision: 11,
      editingTheme: { ui: { background: "#102132" }, tokens: { keyword: { color: "#aabbcc" } } },
    });
    mock.emitResult({
      type: "studio-draft-result",
      requestId: first.requestId,
      ok: false,
      conflict: true,
      revision: 99,
      error: "Old conflict",
    });
    expect(mock.postedRestores).toHaveLength(1);
    expect(store.getState().draftPersistence).toMatchObject({
      status: "saving",
      pendingRequestId: second.requestId,
      lastError: null,
    });
    expect(mock.getCachedDraft()).toMatchObject({
      __pendingDelta: { roles: { "token.keyword": "#aabbcc" } },
    });

    const clear = store.clearDraft();
    expect(clear.sent).toBe(true);
    expect(mock.postedClears).toEqual([clear.requestId]);
    mock.emitResult({
      type: "studio-draft-result",
      requestId: second.requestId,
      ok: true,
      revision: 222,
    });
    expect(store.getState().draftPersistence.pendingRequestId).toBe(clear.requestId);
    expect(mock.getCachedDraft()).toBeNull();
    mock.emitResult({
      type: "studio-draft-result",
      requestId: clear.requestId!,
      ok: true,
      revision: 12,
    });
    expect(store.getState().draftPersistence).toMatchObject({
      status: "idle",
      confirmedUpdatedAt: null,
    });
    expect(mock.getCachedDraft()).toBeNull();
    expect(store.persistDraftOnPageHide()).toBe(false);
    store.setTokenColor("keyword", "#def");
    expect(mock.postedSaves).toHaveLength(3);
    expect(mock.postedSaves[2]!.draft.baseRevision).toBe(12);
    store.dispose();
  });

  it("keeps an offline webview edit and replays only that role onto restored host colors", () => {
    const mock = createMockTransport();
    mock.setAvailable(false);
    const offline = createStudioDraftStore({ transport: mock.transport });
    offline.start();
    expect(offline.getState().draftPersistence).toMatchObject({
      hydrated: true,
      status: "idle",
      cachedInWebview: false,
    });

    offline.setUiColor("background", "#195472");
    expect(mock.postedRestores).toHaveLength(0);
    expect(mock.postedSaves).toHaveLength(0);
    expect(offline.getState().draftPersistence).toMatchObject({
      hydrated: true,
      status: "idle",
      cachedInWebview: true,
      canRetry: false,
    });
    offline.dispose();

    mock.setAvailable(true);
    const reopened = createStudioDraftStore({ transport: mock.transport });
    reopened.start();
    expect(reopened.getState().editing.theme.ui.background).toBe("#195472");
    const hostSource = { ...cloneTheme(defaultTheme), name: "Current host source" };
    const hostEditing = cloneTheme(hostSource);
    hostEditing.tokens.keyword.color = "#887766";
    mock.emitDraftState({
      type: "studio-draft-state",
      requestId: mock.postedRestores[0]!,
      ok: true,
      draft: {
        version: 1,
        sourceTheme: hostSource,
        editingTheme: hostEditing,
        updatedAt: 17,
        revision: 7,
      },
    });

    expect(mock.postedSaves).toHaveLength(1);
    expect(mock.postedSaves[0]!.draft).toMatchObject({
      baseRevision: 7,
      sourceTheme: hostSource,
      editingTheme: {
        ui: { background: "#195472" },
        tokens: { keyword: { color: "#887766" } },
      },
    });
    const exported = JSON.parse(reopened.exportDraftJson()) as StudioDraftPayload;
    expect(exported.editingTheme.ui.background).toBe("#195472");
    expect(exported).not.toHaveProperty("__pendingDelta");
    reopened.dispose();
  });

  it("loads the same sparse installed theme after dark and light sources", () => {
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      requestId: mock.postedRestores[0]!,
      ok: true,
      draft: null,
    });
    const load = (uiTheme: string, colors: Record<string, string>) => {
      const { requestId } = store.requestLoadInstalledTheme(uiTheme);
      mock.emitSnapshot({
        type: "current-theme-snapshot",
        requestId,
        themeId: uiTheme,
        payload: { name: uiTheme, uiTheme, colors },
      });
      return store.getState().source.theme;
    };
    const sparse = { "editor.foreground": "#292929" };
    const first = load("hc-light", sparse);
    load("hc-black", {
      "editor.background": "#000000",
      "editor.selectionBackground": "#434548",
      "editor.lineHighlightBackground": "#303030",
    });
    const second = load("hc-light", sparse);
    expect(second.ui.background).toBe("#ffffff");
    expect(second.ui).toEqual(first.ui);
    expect(second.tokens).toEqual(first.tokens);
    const gray = { "editor.background": "#777777" };
    const light = load("vs", gray).ui;
    const grayDraft = JSON.parse(store.exportDraftJson());
    expect(grayDraft.editingTheme.appearanceHint).toEqual({ mode: "light", background: "#777777" });
    expect(light.selection).toBe(first.ui.selection);
    expect(getWcagContrastRatio(light.foreground, light.background)).toBeGreaterThanOrEqual(4.5);
    expect(load("vs-dark", gray).ui.selection).not.toBe(first.ui.selection);
    const dark = { "editor.background": "#14171c" };
    load("vs", dark);
    const exported = JSON.parse(store.exportDraftJson()) as StudioDraftPayload;
    expect(exported.editingTheme.ui.foreground).toBe("#dde1e7");
    expect(load("vs", { ...dark, "editor.foreground": "#14171c" }).ui.foreground).toBe("#14171c");
    store.dispose();
  });

  it("persists normalized RGB from an RGBA source without losing opacity in original-document export", async () => {
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      requestId: mock.postedRestores[0]!,
      ok: true,
      draft: null,
    });

    const original = {
      name: "Transparent source fixture",
      colors: {
        "editor.background": "#000000",
        "editor.selectionBackground": "#ffffff80",
        "terminal.selectionBackground": "#11223340",
      },
      tokenColors: [
        { scope: "keyword", settings: { foreground: "#00ff0080", fontStyle: "italic" } },
      ],
    };
    const originalBytes = JSON.stringify(original);
    const snapshot = store.requestActiveThemeSnapshot();
    expect(snapshot.sent).toBe(true);
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      requestId: snapshot.requestId!,
      payload: original,
    });

    expect(mock.postedSaves).toHaveLength(1);
    const { draft, requestId } = mock.postedSaves[0]!;
    expect(draft.sourceTheme).toMatchObject({
      name: "Transparent source fixture",
      ui: { background: "#000000", selection: "#808080" },
      tokens: { keyword: { color: "#008000" } },
    });

    const backing = new Map<string, unknown>();
    const storage = createStudioDraftStorage({
      getStore: () => ({
        get: (key) => backing.get(key),
        update: async (key, value) => {
          backing.set(key, value);
        },
      }),
    });
    expect(await storage.saveDraft(draft, { requestId })).toMatchObject({ ok: true, revision: 1 });
    expect(await storage.readDraft()).toMatchObject({
      ok: true,
      draft: { sourceTheme: draft.sourceTheme, editingTheme: draft.editingTheme },
    });

    const rawAlphaDraft = cloneTheme(draft.editingTheme);
    rawAlphaDraft.ui.selection = "#ffffff80";
    expect(
      await storage.saveDraft({ ...draft, baseRevision: 1, editingTheme: rawAlphaDraft }),
    ).toEqual({ ok: false, error: "Invalid studio draft theme schema" });
    const exported = buildPreservedVsCodeDocument(original, { selection: "#556677" });
    expect(exported).toEqual({
      ...original,
      colors: { ...original.colors, "editor.selectionBackground": "#55667780" },
    });
    expect(JSON.stringify(original)).toBe(originalBytes);
    store.dispose();
  });

  it("distinguishes an applied prior palette from current editing and preserves it through a stale apply during Revert", () => {
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0]!,
    });

    store.setUiColor("background", "#102132");
    const apply = store.applyExplicit();
    expect(apply.sent).toBe(true);
    store.setUiColor("background", "#304152");
    mock.emitResult({
      type: "apply-result",
      requestId: apply.requestId!,
      ok: true,
      colorsOnly: true,
      live: false,
      appliedAt: 310,
    });
    expect(store.getState().hostApply).toMatchObject({
      status: "unapplied",
      hasHostAppliedState: true,
      lastAppliedAt: 310,
      lastAckedRequestId: null,
      lastAppliedSignature: null,
    });

    const revert = store.revertHostTheme();
    expect(revert.sent).toBe(true);
    expect(mock.postedReverts).toEqual([revert.requestId]);
    mock.emitResult({
      type: "apply-result",
      requestId: apply.requestId!,
      ok: true,
      colorsOnly: true,
      live: false,
      appliedAt: 628,
    });
    expect(store.getState().hostApply).toMatchObject({
      status: "pending",
      pendingKind: "revert",
      pendingRequestId: revert.requestId,
      lastAppliedAt: 310,
    });
    mock.emitResult({ type: "revert-result", requestId: revert.requestId!, ok: true });
    expect(store.getState().hostApply).toMatchObject({
      status: "unapplied",
      hasHostAppliedState: false,
      lastAppliedAt: null,
      pendingRequestId: null,
    });
    expect(store.getState().editing.theme.ui.background).toBe("#304152");
    store.dispose();
  });

  it("preserves latest draft + saved variants (max 10), Retry, and JSON export on storage failure, and treats same-HEX as no-op", () => {
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
    });

    for (let i = 0; i < MAX_STUDIO_SAVED_VARIANTS + 2; i += 1) {
      store.saveVariant(`Variant ${i}`);
    }
    expect(store.getState().savedVariants).toHaveLength(MAX_STUDIO_SAVED_VARIANTS);

    // Acknowledge in-flight and coalesced saves so the next edit dispatches immediately.
    let ackRev = 1;
    while (store.getState().draftPersistence.pendingRequestId) {
      const reqId = store.getState().draftPersistence.pendingRequestId!;
      mock.emitResult({
        type: "studio-draft-result",
        requestId: reqId,
        ok: true,
        savedAt: Date.now(),
        revision: ackRev,
      });
      ackRev += 1;
    }

    // Simulate storage failure on save.
    mock.setFailSaveTransport(true);
    store.setUiColor("background", "#121926");
    expect(store.getState().draftPersistence.status).toBe("error");
    expect(store.getState().draftPersistence.canRetry).toBe(true);
    const savesBeforeNoOp = mock.postedSaves.length;

    // Same-HEX input/blur and same-palette events MUST be no-ops so Retry is NOT unmounted!
    expect(store.setUiColor("background", "#121926")).toEqual({ changed: false });
    expect(store.setUiColor("background", "#121926".toUpperCase())).toEqual({ changed: false });
    expect(store.updatePalette({ background: "#121926" })).toEqual({ changed: false });
    expect(mock.postedSaves.length).toBe(savesBeforeNoOp);
    expect(store.getState().draftPersistence.canRetry).toBe(true);

    // JSON export retains latest editing draft and all 10 saved variants.
    const exported = JSON.parse(store.exportDraftJson()) as StudioDraftPayload;
    expect(exported.editingTheme.ui.background).toBe("#121926");
    expect(exported.savedVariants).toHaveLength(MAX_STUDIO_SAVED_VARIANTS);

    // Retry succeeds once transport recovers.
    mock.setFailSaveTransport(false);
    const retry = store.retryPersistence();
    expect(retry.sent).toBe(true);
    mock.emitResult({
      type: "studio-draft-result",
      requestId: retry.requestId!,
      ok: true,
      savedAt: 99999,
    });
    expect(store.getState().draftPersistence.status).toBe("saved");
    expect(store.getState().draftPersistence.canRetry).toBe(false);

    store.dispose();
  });

  it("blocks stale, timed-out, or post-edit snapshot responses from overwriting newer drafts", () => {
    vi.useFakeTimers();
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
    });

    const snap1 = store.requestActiveThemeSnapshot();
    expect(snap1.sent).toBe(true);

    // User edits color BEFORE snapshot response arrives!
    store.setUiColor("background", "#223344");

    // Stale snapshot arrives with old requestId after local edit -> MUST NOT overwrite #223344!
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      requestId: snap1.requestId,
      payload: {
        name: "Old Snapshot",
        colors: { "editor.background": "#990000" },
      },
    });
    expect(store.getState().editing.theme.ui.background).toBe("#223344");

    // Timed-out snapshot also cannot overwrite draft.
    const snap2 = store.requestActiveThemeSnapshot();
    vi.advanceTimersByTime(STUDIO_HOST_TIMEOUT_MS);
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      requestId: snap2.requestId,
      payload: {
        name: "Late Timed-Out Snapshot",
        colors: { "editor.background": "#880000" },
      },
    });
    expect(store.getState().editing.theme.ui.background).toBe("#223344");

    store.dispose();
  });
});

describe("extension host message handler: colorsOnly compatibility & panel ID isolation", () => {
  it("routes colorsOnly:true explicit/live applies without slot mode and isolates old panels", async () => {
    const applyCalls: Array<{ kind: string; colorsOnly?: boolean; payload: ThemePayload }> = [];
    const panel1Posts: unknown[] = [];
    const panel2Posts: unknown[] = [];
    let activePanelId = 1;
    let releaseSlowApply!: () => void;
    const slowApplyGate = new Promise<void>((resolve) => {
      releaseSlowApply = resolve;
    });

    const backing = new Map<string, unknown>();
    const studioDraftStorage = createStudioDraftStorage({
      getStore: () => ({
        get: (k) => backing.get(k),
        update: async (k, v) => {
          if (v === undefined) backing.delete(k);
          else backing.set(k, v);
        },
      }),
    });
    const copiedTexts: string[] = [];

    const makeHandler = (panelId: number, sink: unknown[]) =>
      createWebviewMessageHandler({
        postToPanel: async (msg) => {
          if (activePanelId !== panelId) return false;
          sink.push(msg);
          return true;
        },
        applyLiveThemePayload: async (payload) => {
          applyCalls.push({ kind: "live", colorsOnly: true, payload });
          if (panelId === 1) {
            await slowApplyGate;
          }
        },
        applyThemePayloadByMode: async (payload, options) => {
          applyCalls.push({ kind: "explicit", colorsOnly: options?.colorsOnly, payload });
        },
        revertTheme: async () => undefined,
        postCurrentThemeSnapshot: async () => undefined,
        postInstalledThemes: async () => undefined,
        postInstalledThemeSnapshot: async () => undefined,
        studioDraftStorage,
        hasAppliedState: () => true,
        copyText: async (text) => {
          copiedTexts.push(text);
        },
        flushPendingApplyRecipe: async () => undefined,
      });

    const panel1 = makeHandler(1, panel1Posts);
    const panel2 = makeHandler(2, panel2Posts);

    // Panel 1 starts slow live colorsOnly apply.
    await panel1.handleMessage({
      type: "apply-theme",
      requestId: "live-p1",
      colorsOnly: true,
      live: true,
      payload: {
        "workbench.colorCustomizations": { "editor.background": "#101010" },
        "editor.fontSize": 22,
      },
    });

    // Panel 1 is replaced by Panel 2 BEFORE Panel 1's live apply finishes!
    panel1.liveApplyQueue.dispose();
    activePanelId = 2;
    releaseSlowApply();
    await panel1.liveApplyQueue.waitForIdle();

    // Panel 1's completion MUST NOT leak into Panel 2 (or disposed Panel 1)!
    expect(panel1Posts).toEqual([]);
    expect(panel2Posts).toEqual([]);
    // colorsOnly stripped editor.fontSize even on live payload.
    expect(applyCalls[0]?.payload["editor.fontSize"]).toBeUndefined();

    // Panel 2 explicit colorsOnly:true passes { colorsOnly: true } and strips typography.
    await panel2.handleMessage({
      type: "apply-theme",
      requestId: "exp-colors",
      colorsOnly: true,
      live: false,
      payload: {
        "workbench.colorCustomizations": { "editor.foreground": "#eeeeee" },
        "editor.fontFamily": "ShouldBeStripped",
      },
    });
    expect(applyCalls[1]).toMatchObject({ kind: "explicit", colorsOnly: true });
    expect(applyCalls[1]?.payload["editor.fontFamily"]).toBeUndefined();

    // Panel 2 full Packs apply passes { colorsOnly: false } and keeps typography.
    await panel2.handleMessage({
      type: "apply-theme",
      requestId: "exp-full",
      payload: {
        "workbench.colorCustomizations": { "editor.foreground": "#dddddd" },
        "editor.fontFamily": "JetBrains Mono",
      },
    });
    expect(applyCalls[2]).toMatchObject({ kind: "explicit", colorsOnly: false });
    expect(applyCalls[2]?.payload["editor.fontFamily"]).toBe("JetBrains Mono");

    // Copy text handler delegates to clipboard and ACKs.
    await panel2.handleMessage({
      type: "copy-text",
      requestId: "copy-1",
      text: JSON.stringify(cloneTheme(defaultTheme).ui),
    });
    expect(copiedTexts).toHaveLength(1);
    expect(panel2Posts).toContainEqual({
      type: "copy-text-result",
      requestId: "copy-1",
      ok: true,
    });
  });

  it("does not recreate a cleared overlay when resetting or editing a different role after Revert", () => {
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
    });
    store.setTokenColor("keyword", "#c34455");
    const apply = store.applyExplicit();
    mock.emitResult({ type: "apply-result", requestId: apply.requestId!, ok: true });
    const revert = store.revertHostTheme();
    mock.emitResult({ type: "revert-result", requestId: revert.requestId!, ok: true });
    expect(store.getState().editing.theme.tokens.keyword.color).toBe("#c34455");
    store.resetEditingToSource();
    expect(store.applyExplicit()).toEqual({ sent: false, reason: "no-changes" });
    store.setUiColor("background", "#120037");
    store.applyExplicit();
    expect(mock.postedApplies.at(-1)?.payload).toEqual({
      "workbench.colorCustomizations": { "editor.background": "#120037" },
    });
    store.dispose();
  });

  it("switches Live previews with the source and restores the active base without painting over it", () => {
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
      activeThemeId: "native",
    });
    store.setLiveEnabled(true);
    const imported = cloneTheme(defaultTheme);
    imported.ui.background = "#012345";
    store.applyImportedSourceTheme(imported, { kind: "installed", id: "other" });
    const live = mock.postedApplies.at(-1);
    expect(live?.live).toBe(true);
    expect(live?.payload["workbench.colorCustomizations"]?.["editor.background"]).toBe(
      imported.ui.background,
    );
    mock.emitResult({ type: "apply-result", requestId: live!.requestId, ok: true, live: true });
    store.applyImportedSourceTheme(defaultTheme, { kind: "active", id: "native" });
    expect(mock.postedReverts).toHaveLength(1);
    // The host drops queued Live writes during Revert. Only send the newest edit after its ACK.
    const sent = mock.postedApplies.length;
    store.setUiColor("background", "#126789");
    store.setUiColor("background", "#124567");
    expect(mock.postedApplies).toHaveLength(sent);
    mock.emitResult({ type: "revert-result", requestId: mock.postedReverts[0]!, ok: true });
    expect(store.getState().hostApply.hasHostAppliedState).toBe(false);
    expect(store.getState().hostApply.liveEnabled).toBe(true);
    expect(mock.postedApplies).toHaveLength(sent + 1);
    expect(mock.postedApplies.at(-1)?.payload).toEqual({
      "workbench.colorCustomizations": { "editor.background": "#124567" },
    });
    store.dispose();
  });

  it("dispatches full 14-role colors-only apply for unedited curated starters and non-active installed themes, while active unmodified theme returns no-changes", () => {
    const mock = createMockTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0]!,
    });

    // 1) Active host theme synced via liveSync with 0 edits -> no-changes (never writes empty overlay).
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 1,
      themeId: "ext.default-dark",
      payload: {
        name: "Default Dark+",
        colors: { "editor.background": "#1e1e1e", "editor.foreground": "#d4d4d4" },
      },
    });
    expect(store.getState().source.kind).toBe("active");
    expect(store.applyExplicit()).toEqual({ sent: false, reason: "no-changes" });
    expect(mock.postedApplies).toHaveLength(0);

    // 2) Selecting an unedited curated MIT starter (e.g., Tokyo Night) and clicking Apply
    // MUST dispatch all 14 colors-only roles (no fonts touched).
    const tokyoNight = cloneTheme(defaultTheme);
    tokyoNight.name = "Tokyo Night";
    tokyoNight.ui.background = "#1a1b26";
    tokyoNight.ui.foreground = "#c0caf5";
    tokyoNight.tokens.keyword.color = "#9d7cd8";
    store.applyImportedSourceTheme(tokyoNight, {
      id: "tokyo-night",
      label: "Tokyo Night",
      kind: "sample",
    });

    const sampleApply = store.applyExplicit();
    expect(sampleApply.sent).toBe(true);
    expect(mock.postedApplies).toHaveLength(1);
    const samplePatch = mock.postedApplies[0]!.payload;
    expect(samplePatch["workbench.colorCustomizations"]).toEqual({
      "editor.background": "#1a1b26",
      "editor.foreground": "#c0caf5",
      "editor.selectionBackground": tokyoNight.ui.selection.toLowerCase(),
      "editor.lineHighlightBackground": tokyoNight.ui.activeLine.toLowerCase(),
      "editor.inactiveSelectionBackground": tokyoNight.ui.selection + "88",
      "editorBracketHighlight.foreground1": tokyoNight.tokens.keyword.color,
      "editorBracketHighlight.foreground2": tokyoNight.tokens.function.color,
      "editorBracketHighlight.foreground3": tokyoNight.tokens.type.color,
      "editorBracketHighlight.foreground4": tokyoNight.tokens.string.color,
      "editorBracketHighlight.foreground5": tokyoNight.tokens.number.color,
      "editorBracketHighlight.foreground6": tokyoNight.tokens.property.color,
      "editorBracketHighlight.unexpectedBracket.foreground": tokyoNight.tokens.error.color,
    });
    expect(samplePatch["editor.tokenColorCustomizations"]?.textMateRules).toHaveLength(10);
    expect(Object.keys(samplePatch).sort()).toEqual([
      "editor.semanticTokenColorCustomizations",
      "editor.tokenColorCustomizations",
      "workbench.colorCustomizations",
    ]);

    // 3) Selecting a non-active installed theme and clicking Apply with 0 edits also dispatches full colors-only patch.
    mock.emitInstalledThemes({
      type: "installed-themes",
      activeThemeLabel: "Default Dark+",
      themes: [
        {
          id: "ext.default-dark",
          label: "Default Dark+",
          extensionId: "vscode.theme-defaults",
          isActive: true,
        },
        {
          id: "ext.dracula",
          label: "Dracula Official",
          extensionId: "dracula-theme.theme-dracula",
          isActive: false,
        },
      ],
    });
    const loadReq = store.requestLoadInstalledTheme("ext.dracula");
    expect(loadReq.sent).toBe(true);
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      requestId: loadReq.requestId,
      themeId: "ext.dracula",
      payload: {
        name: "Dracula Official",
        colors: { "editor.background": "#282a36", "editor.foreground": "#f8f8f2" },
      },
    });
    expect(store.getState().source.kind).toBe("installed");
    const installedApply = store.applyExplicit();
    expect(installedApply.sent).toBe(true);
    expect(mock.postedApplies).toHaveLength(2);
    expect(
      mock.postedApplies[1]!.payload["workbench.colorCustomizations"]?.["editor.background"],
    ).toBe("#282a36");
    expect(
      mock.postedApplies[1]!.payload["editor.tokenColorCustomizations"]?.textMateRules,
    ).toHaveLength(10);

    store.dispose();
  });

  it("persists meta.lockedRoles to save-studio-draft, rehydrates locks across reopen, supports undo/redo, and clears locks on source switch", () => {
    const mock1 = createMockTransport();
    const store1 = createStudioDraftStore({ transport: mock1.transport });
    store1.start();
    mock1.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock1.postedRestores[0],
    });

    store1.setTokenColor("keyword", "#e05297");
    mock1.emitResult({
      type: "studio-draft-result",
      requestId: mock1.postedSaves.at(-1)!.requestId,
      ok: true,
      revision: 1,
    });

    expect(store1.setLockedRoles(["keyword", "background"]).changed).toBe(true);
    expect(lockedRolesOf(store1.getState().editing.theme)).toEqual(["background", "keyword"]);
    const lockSave = mock1.postedSaves.at(-1)!;
    expect(lockSave.draft.editingTheme.meta.lockedRoles).toEqual(["background", "keyword"]);
    expect("locked" in lockSave.draft.editingTheme.tokens.keyword).toBe(false);
    mock1.emitResult({
      type: "studio-draft-result",
      requestId: lockSave.requestId,
      ok: true,
      revision: 2,
    });

    // Lock toggle is a single undoable/redoable step.
    expect(store1.undo().changed).toBe(true);
    expect(lockedRolesOf(store1.getState().editing.theme)).toEqual([]);
    expect(store1.redo().changed).toBe(true);
    expect(lockedRolesOf(store1.getState().editing.theme)).toEqual(["background", "keyword"]);

    // Switching to another theme clears old locks; Undo restores prior theme + locks.
    const nextSource = cloneTheme(defaultTheme);
    nextSource.name = "Dracula Official";
    nextSource.ui.background = "#282a36";
    store1.applyImportedSourceTheme(nextSource, {
      id: "ext.dracula",
      label: "Dracula Official",
      kind: "installed",
    });
    expect(lockedRolesOf(store1.getState().editing.theme)).toEqual([]);
    expect(store1.undo().changed).toBe(true);
    expect(lockedRolesOf(store1.getState().editing.theme)).toEqual(["background", "keyword"]);
    store1.dispose();

    // Reopening the webview and hydrating from the saved host draft preserves meta.lockedRoles.
    const mock2 = createMockTransport();
    const store2 = createStudioDraftStore({ transport: mock2.transport });
    store2.start();
    mock2.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: { ...lockSave.draft, revision: 2 },
      requestId: mock2.postedRestores[0],
    });
    expect(lockedRolesOf(store2.getState().editing.theme)).toEqual(["background", "keyword"]);
    expect(store2.getState().editing.theme.tokens.keyword.color).toBe("#e05297");

    // Unlocking after rehydrate can also be undone cleanly.
    expect(store2.setLockedRoles([]).changed).toBe(true);
    expect(lockedRolesOf(store2.getState().editing.theme)).toEqual([]);
    expect(store2.undo().changed).toBe(true);
    expect(lockedRolesOf(store2.getState().editing.theme)).toEqual(["background", "keyword"]);
    store2.dispose();
  });
});
