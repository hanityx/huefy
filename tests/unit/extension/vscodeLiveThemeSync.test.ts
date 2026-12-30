import { afterEach, describe, expect, it, vi } from "vitest";
import { createWorkspaceThemeSyncController } from "../../../extensions/vscode/src/host/liveThemeSync";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";
import {
  createStudioDraftStore,
  type StudioDraftTransport,
} from "../../../src/extension/drafts/studioDraftStore";
import {
  parseCurrentThemeSnapshotMessage,
  parseInstalledThemesMessage,
  type BridgeResultMessage,
  type CurrentThemeSnapshotMessage,
  type InstalledThemesMessage,
  type StudioDraftStateMessage,
} from "../../../src/shared/infra/vscodeBridgeMessages";

afterEach(() => {
  vi.useRealTimers();
});

const createMockStoreTransport = () => {
  let onResults: ((msg: BridgeResultMessage) => void) | null = null;
  let onDraftState: ((msg: StudioDraftStateMessage) => void) | null = null;
  let onSnapshot: ((msg: CurrentThemeSnapshotMessage) => void) | null = null;
  let onInstalled: ((msg: InstalledThemesMessage) => void) | null = null;

  const postedRestores: string[] = [];
  const postedApplies: Array<{ requestId: string; live: boolean }> = [];

  const transport: StudioDraftTransport = {
    isAvailable: () => true,
    readCachedDraft: () => undefined,
    writeCachedDraft: () => true,
    postApplyFineTune: (_payload, requestId, live) => {
      postedApplies.push({ requestId, live });
      return true;
    },
    postRevertTheme: () => true,
    postClearLiveApplyQueue: () => true,
    requestStudioDraft: (requestId) => {
      postedRestores.push(requestId);
      return true;
    },
    saveStudioDraft: () => true,
    clearStudioDraft: () => true,
    requestCurrentThemeSnapshot: () => true,
    listInstalledThemes: () => true,
    loadInstalledTheme: () => true,
    subscribeResults: (cb) => {
      onResults = cb;
      return () => {
        onResults = null;
      };
    },
    subscribeDraftState: (cb) => {
      onDraftState = cb;
      return () => {
        onDraftState = null;
      };
    },
    subscribeSnapshot: (cb) => {
      onSnapshot = cb;
      return () => {
        onSnapshot = null;
      };
    },
    subscribeInstalledThemes: (cb) => {
      onInstalled = cb;
      return () => {
        onInstalled = null;
      };
    },
  };

  return {
    transport,
    postedRestores,
    postedApplies,
    emitResults: (msg: BridgeResultMessage) => onResults?.(msg),
    emitDraftState: (msg: StudioDraftStateMessage) => onDraftState?.(msg),
    emitSnapshot: (msg: CurrentThemeSnapshotMessage) => onSnapshot?.(msg),
    emitInstalled: (msg: InstalledThemesMessage) => onInstalled?.(msg),
  };
};

describe("VS Code real-time workspace theme sync", () => {
  it("debounces rapid theme/config changes, avoids Huefy slot loop, and cleans up on dispose", async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    let activeTheme = "Tokyo Night";

    const controller = createWorkspaceThemeSyncController({
      postInstalledThemes: async () => {
        calls.push("installed");
      },
      postCurrentThemeSnapshot: async () => {
        calls.push(`snapshot:${activeTheme}`);
      },
      getActiveColorTheme: () => activeTheme,
      debounceMs: 100,
    });

    controller.notifyActiveThemeChanged();
    controller.notifyConfigurationChanged(false);
    controller.notifyConfigurationChanged(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toEqual(["installed", "snapshot:Tokyo Night"]);

    calls.length = 0;
    controller.notifyExtensionsChanged();
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toEqual(["installed"]);

    calls.length = 0;
    activeTheme = "Huefy";
    controller.notifyActiveThemeChanged();
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toEqual(["installed"]);

    calls.length = 0;
    activeTheme = "Dracula";
    controller.notifyActiveThemeChanged();
    controller.dispose();
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toEqual([]);
  });

  it("preserves liveSync flag in parseCurrentThemeSnapshotMessage", () => {
    const parsed = parseCurrentThemeSnapshotMessage({
      type: "current-theme-snapshot",
      payload: { name: "Nord" },
      liveSync: true,
    });
    expect(parsed).toEqual({
      type: "current-theme-snapshot",
      payload: { name: "Nord" },
      liveSync: true,
    });
  });

  it("syncs clean Studio state in real time without triggering apply loop, and NEVER overwrites unsaved drafts", () => {
    const mock = createMockStoreTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();

    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      payload: { name: "Too Early", colors: { "editor.background": "#010203" } },
    });
    expect(store.getState().source.theme.ui.background).not.toBe("#010203");

    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
    });

    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      payload: {
        name: "Tokyo Night (Current)",
        colors: { "editor.background": "#1a1b26", "editor.foreground": "#c0caf5" },
      },
    });
    expect(store.getState().source.theme.ui.background).toBe("#1a1b26");
    expect(store.getState().editing.theme.ui.background).toBe("#1a1b26");
    expect(store.getState().source.label).toBe("Tokyo Night (Current)");
    expect(mock.postedApplies).toHaveLength(0);

    store.setUiColor("background", "#151822");
    expect(store.getState().editing.hasChangesFromSource).toBe(true);

    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      payload: {
        name: "GitHub Light (Current)",
        colors: { "editor.background": "#ffffff", "editor.foreground": "#24292f" },
      },
    });
    mock.emitInstalled({
      type: "installed-themes",
      activeThemeLabel: "GitHub Light",
      themes: [
        {
          id: "github.github-vscode-theme::GitHub Light",
          label: "GitHub Light",
          extensionId: "github.github-vscode-theme",
          isActive: true,
        },
      ],
    });

    expect(store.getState().editing.theme.ui.background).toBe("#151822");
    expect(store.getState().source.theme.ui.background).toBe("#1a1b26");
    expect(store.getState().installedThemes.activeThemeLabel).toBe("GitHub Light");
    expect(store.getState().installedThemes.themes).toHaveLength(1);

    store.dispose();
  });

  it("prevents out-of-order async syncSeq overwrites and reconciles pre-hydration liveSync cleanly", async () => {
    vi.useFakeTimers();

    // 1. Host controller cancels superseded async reads via isStale()
    let resolveFirst: (() => void) | null = null;
    const posted: string[] = [];
    let current = "Theme A";

    const controller = createWorkspaceThemeSyncController({
      postInstalledThemes: async () => undefined,
      postCurrentThemeSnapshot: async (seq, isStale) => {
        const captured = current;
        if (captured === "Theme A") {
          await new Promise<void>((resolve) => {
            resolveFirst = resolve;
          });
        }
        if (isStale?.()) return;
        posted.push(`${captured}#${seq}`);
      },
      getActiveColorTheme: () => current,
      debounceMs: 50,
    });

    controller.notifyActiveThemeChanged();
    await vi.advanceTimersByTimeAsync(50);

    current = "Theme B";
    controller.notifyActiveThemeChanged();
    await vi.advanceTimersByTimeAsync(50);
    resolveFirst?.();
    await Promise.resolve();

    expect(posted).toEqual(["Theme B#2"]);
    controller.dispose();

    // 2. Store drops stale syncSeq and reconciles buffered pre-hydration liveSync when draft is clean
    const mock = createMockStoreTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();

    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 5,
      payload: { name: "PreHydration Theme", colors: { "editor.background": "#101828" } },
    });
    // Still buffered until hydration completes
    expect(store.getState().source.theme.ui.background).not.toBe("#101828");

    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
    });
    // Reconciled cleanly once hydration confirms no saved draft
    expect(store.getState().source.theme.ui.background).toBe("#101828");

    // Out-of-order older syncSeq (3 < 5) is ignored
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 3,
      payload: { name: "Stale Theme", colors: { "editor.background": "#990000" } },
    });
    expect(store.getState().source.theme.ui.background).toBe("#101828");

    // Newer syncSeq (6 > 5) applies cleanly
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 6,
      payload: { name: "Fresh Theme", colors: { "editor.background": "#0b1120" } },
    });
    expect(store.getState().source.theme.ui.background).toBe("#0b1120");
    store.dispose();
  });

  it("rejects empty/broken snapshot payloads without erasing user edits and applies deeplinks via real host ACK", () => {
    const mock = createMockStoreTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
    });

    // User makes a manual edit
    store.setUiColor("background", "#151922");
    expect(store.getState().editing.hasChangesFromSource).toBe(true);

    // Explicit theme import returns an empty/broken payload
    const req = store.requestLoadInstalledTheme("broken::theme");
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      requestId: req.requestId,
      themeId: "broken::theme",
      payload: { name: "Broken", colors: {}, tokenColors: [] },
    });
    expect(store.getState().snapshotImport.status).toBe("error");
    expect(store.getState().editing.theme.ui.background).toBe("#151922");
    expect(store.getState().editing.hasChangesFromSource).toBe(true);

    // Deeplink apply dispatches a real apply-theme payload and waits for matching ACK
    const incoming = cloneTheme(defaultTheme);
    incoming.name = "Titanium Ice";
    incoming.ui.background = "#0f131a";
    incoming.tokens.keyword.color = "#7aa2f7";

    const deeplinkResult = store.applyDeeplinkTheme(incoming);
    expect(deeplinkResult.sent).toBe(true);
    expect(deeplinkResult.requestId).toBeTruthy();
    expect(mock.postedApplies).toHaveLength(1);
    expect(store.getState().hostApply.status).toBe("pending");
    expect(store.getState().editing.theme.ui.background).toBe("#0f131a");

    mock.emitResults({
      type: "apply-result",
      requestId: deeplinkResult.requestId!,
      ok: true,
      appliedAt: 123456,
    });
    expect(store.getState().hostApply.status).toBe("applied");
    expect(store.getState().hostApply.lastAckedRequestId).toBe(deeplinkResult.requestId);

    // Bridge parser preserves real preview payload and syncSeq
    const installedMsg = parseInstalledThemesMessage({
      type: "installed-themes",
      themes: [
        {
          id: "huefy.spec::Nordic Specimen Dark",
          label: "Nordic Specimen Dark",
          extensionId: "huefy.spec",
          preview: {
            kind: "dark",
            bg: "#121620",
            fg: "#d8dee9",
            keyword: "#7aa2f7",
            function: "#88c0d0",
            string: "#9ece6a",
            number: "#e0af68",
            comment: "#6c7689",
            type: "#bb9af7",
            variable: "#d8dee9",
            operator: "#89ddff",
            property: "#73daca",
            error: "#f7768e",
            rolesFound: 12,
          },
        },
      ],
    });
    expect(installedMsg?.themes[0]?.preview?.keyword).toBe("#7aa2f7");
    expect(installedMsg?.themes[0]?.preview?.rolesFound).toBe(12);

    const parsedSnap = parseCurrentThemeSnapshotMessage({
      type: "current-theme-snapshot",
      payload: { name: "Nord" },
      liveSync: true,
      syncSeq: 9,
    });
    expect(parsedSnap).toEqual({
      type: "current-theme-snapshot",
      payload: { name: "Nord" },
      liveSync: true,
      syncSeq: 9,
    });

    // Reject {"tokenColors":[{}]} without mutating dirty draft
    const reqEmptyRule = store.requestLoadInstalledTheme("broken::empty-rule");
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      requestId: reqEmptyRule.requestId,
      themeId: "broken::empty-rule",
      payload: { tokenColors: [{}] },
    });
    expect(store.getState().snapshotImport.status).toBe("error");
    expect(store.getState().editing.theme.ui.background).toBe("#0f131a");

    // Deeplink clears any in-flight snapshotImport requestId + status cleanly
    const pendingImport = store.requestLoadInstalledTheme("slow::theme");
    expect(store.getState().snapshotImport.status).toBe("loading");
    expect(store.getState().snapshotImport.pendingRequestId).toBe(pendingImport.requestId);
    const secondDeeplink = store.applyDeeplinkTheme(incoming);
    expect(secondDeeplink.sent).toBe(true);
    expect(store.getState().snapshotImport.status).toBe("idle");
    expect(store.getState().snapshotImport.pendingRequestId).toBeNull();

    store.dispose();
  });

  it("queues pre-restore deeplinks to preserve restored source & pins, preserves snapshot intent across extension refreshes, and sequences installed-themes", async () => {
    vi.useFakeTimers();

    // 1. Superseding extension refresh during in-flight active theme switch preserves snapshot sync intent
    let releaseFirstInstalled: (() => void) | null = null;
    const events: string[] = [];
    const controller = createWorkspaceThemeSyncController({
      postInstalledThemes: async (seq, isStale) => {
        if (seq === 1) {
          await new Promise<void>((resolve) => {
            releaseFirstInstalled = resolve;
          });
        }
        if (isStale?.()) return;
        events.push(`installed#${seq}`);
      },
      postCurrentThemeSnapshot: async (seq, isStale) => {
        if (isStale?.()) return;
        events.push(`snapshot#${seq}`);
      },
      getActiveColorTheme: () => "Tokyo Night",
      debounceMs: 50,
    });

    controller.notifyActiveThemeChanged();
    await vi.advanceTimersByTimeAsync(50);
    // Extension refresh supersedes while seq 1 is awaiting postInstalledThemes
    controller.notifyExtensionsChanged();
    await vi.advanceTimersByTimeAsync(50);
    releaseFirstInstalled?.();
    await Promise.resolve();

    expect(events).toEqual(["installed#2", "snapshot#2"]);
    controller.dispose();

    // 2. Pre-restore deeplink preserves restored source theme & saved pins
    const mock = createMockStoreTransport();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();

    const deeplinkTheme = cloneTheme(defaultTheme);
    deeplinkTheme.name = "Porcelain Cobalt";
    deeplinkTheme.ui.background = "#fafbfd";
    deeplinkTheme.tokens.keyword.color = "#1f4fd6";

    let dispatchedResult: { sent: boolean; requestId?: string } | null = null;
    const queued = store.applyDeeplinkTheme(deeplinkTheme, {
      onDispatched: (res) => {
        dispatchedResult = res;
      },
    });
    expect(queued.queued).toBe(true);
    expect(mock.postedApplies).toHaveLength(0);

    const restoredSource = cloneTheme(defaultTheme);
    restoredSource.name = "My Restored Nord";
    restoredSource.ui.background = "#2e3440";
    const pinnedTheme = cloneTheme(restoredSource);
    pinnedTheme.name = "Pinned Variant";
    pinnedTheme.tokens.string.color = "#a3be8c";

    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: mock.postedRestores[0],
      draft: {
        version: 1,
        sourceTheme: restoredSource,
        editingTheme: restoredSource,
        sourceLabel: "My Restored Nord",
        sourceId: "arctic.nord::Nord",
        savedVariants: [{ id: "pin-1", name: "Pin 1", theme: pinnedTheme, updatedAt: 1000 }],
        updatedAt: 1000,
      },
    });

    // Deeplink becomes the active source while pins survive and Undo recovers the restored draft!
    expect(store.getState().source.label).toBe("Porcelain Cobalt");
    expect(store.getState().source.theme.ui.background).toBe("#fafbfd");
    expect(store.getState().savedVariants).toHaveLength(1);
    expect(store.getState().savedVariants[0]?.id).toBe("pin-1");
    expect(store.getState().editing.theme.ui.background).toBe("#fafbfd");
    expect(mock.postedApplies).toHaveLength(1);
    expect(dispatchedResult?.sent).toBe(true);
    expect(dispatchedResult?.requestId).toBe(mock.postedApplies[0]?.requestId);
    expect(store.undo()).toEqual({ changed: true });
    expect(store.getState().source.label).toBe("My Restored Nord");
    expect(store.getState().source.theme.ui.background).toBe("#2e3440");
    expect(store.getState().savedVariants[0]?.id).toBe("pin-1");
    expect(store.redo()).toEqual({ changed: true });
    expect(store.getState().editing.theme.ui.background).toBe("#fafbfd");

    // 3. Stale manual installed-themes requestId & out-of-order syncSeq are dropped
    const reqList = store.requestInstalledThemes();
    mock.emitInstalled({
      type: "installed-themes",
      requestId: "stale-old-req",
      themes: [{ id: "stale::1", label: "Stale", extensionId: "stale" }],
    });
    expect(store.getState().installedThemes.themes).toHaveLength(0);

    mock.emitInstalled({
      type: "installed-themes",
      requestId: reqList.requestId,
      themes: [{ id: "fresh::1", label: "Fresh", extensionId: "fresh" }],
    });
    expect(store.getState().installedThemes.themes[0]?.id).toBe("fresh::1");

    mock.emitInstalled({
      type: "installed-themes",
      syncSeq: 5,
      themes: [{ id: "seq5::1", label: "Seq 5", extensionId: "seq5" }],
    });
    mock.emitInstalled({
      type: "installed-themes",
      syncSeq: 3,
      themes: [{ id: "seq3::1", label: "Seq 3", extensionId: "seq3" }],
    });
    expect(store.getState().installedThemes.themes[0]?.id).toBe("seq5::1");

    store.dispose();

    // 4. Clean restored host draft (changedRoles === 0) reconciles buffered pre-hydration liveSync while preserving pins
    const cleanMock = createMockStoreTransport();
    const cleanStore = createStudioDraftStore({ transport: cleanMock.transport });
    cleanStore.start();
    cleanMock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 10,
      payload: { name: "New Workspace Theme", colors: { "editor.background": "#10141c" } },
    });
    cleanMock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: cleanMock.postedRestores[0],
      draft: {
        version: 1,
        sourceTheme: restoredSource,
        editingTheme: restoredSource,
        sourceLabel: "My Restored Nord",
        savedVariants: [
          { id: "pin-clean", name: "Pin Clean", theme: pinnedTheme, updatedAt: 1000 },
        ],
        updatedAt: 1000,
      },
    });
    expect(cleanStore.getState().source.theme.ui.background).toBe("#10141c");
    expect(cleanStore.getState().source.label).toBe("New Workspace Theme");
    expect(cleanStore.getState().savedVariants[0]?.id).toBe("pin-clean");
    cleanStore.dispose();
  });

  it("invalidates in-flight snapshotImport when queuing a pre-restore deeplink and never overwrites host draft on restore timeout or error (retaining for retry)", async () => {
    vi.useFakeTimers();

    const mock1 = createMockStoreTransport();
    let saves1 = 0;
    const store1 = createStudioDraftStore({
      timeoutMs: 200,
      transport: {
        ...mock1.transport,
        saveStudioDraft: () => {
          saves1 += 1;
          return true;
        },
      },
    });
    store1.start();

    const inFlightImport = store1.requestLoadInstalledTheme("other::theme");
    expect(store1.getState().snapshotImport.status).toBe("loading");

    const dlTheme = cloneTheme(defaultTheme);
    dlTheme.name = "Glacier Mono";
    dlTheme.ui.background = "#0d1117";
    dlTheme.tokens.keyword.color = "#8ab4f8";

    const dispatchedLog: Array<{
      sent: boolean;
      queued?: boolean;
      reason?: string;
      requestId?: string;
    }> = [];
    const q1 = store1.applyDeeplinkTheme(dlTheme, {
      onDispatched: (res) => dispatchedLog.push(res),
    });
    expect(q1.queued).toBe(true);
    expect(store1.getState().snapshotImport.status).toBe("idle");
    expect(store1.getState().snapshotImport.pendingRequestId).toBeNull();

    // Late arrival of superseded import must NOT overwrite source
    mock1.emitSnapshot({
      type: "current-theme-snapshot",
      requestId: inFlightImport.requestId,
      themeId: "other::theme",
      payload: { name: "Superseded", colors: { "editor.background": "#ff0000" } },
    });
    expect(store1.getState().source.theme.ui.background).not.toBe("#ff0000");

    // Restore timeout MUST NOT save or apply over unknown host draft; notifies caller & retains deeplink for retry!
    await vi.advanceTimersByTimeAsync(250);
    expect(store1.getState().draftPersistence.status).toBe("error");
    expect(store1.getState().draftPersistence.failedAction).toBe("restore");
    expect(mock1.postedApplies).toHaveLength(0);
    expect(saves1).toBe(0);
    expect(dispatchedLog).toEqual([{ sent: false, queued: true, reason: "restore-timeout" }]);

    // Explicit host restore error also preserves host draft & notifies caller; retry restores source + pins then applies!
    store1.retryPersistence();
    const retryReq1 = mock1.postedRestores[mock1.postedRestores.length - 1];
    mock1.emitDraftState({
      type: "studio-draft-state",
      ok: false,
      draft: null,
      error: "Host unavailable",
      requestId: retryReq1,
    });
    expect(mock1.postedApplies).toHaveLength(0);
    expect(saves1).toBe(0);
    expect(dispatchedLog[dispatchedLog.length - 1]).toEqual({
      sent: false,
      queued: true,
      reason: "restore-error",
    });

    // Second retry is in-flight ("restoring", hydrated === false) -> a SECOND deeplink during retry MUST also queue and NEVER save/apply early!
    store1.retryPersistence();
    expect(store1.getState().draftPersistence.status).toBe("restoring");
    expect(store1.getState().draftPersistence.hydrated).toBe(false);

    const dlTheme2 = cloneTheme(defaultTheme);
    dlTheme2.name = "Mineral Paper";
    dlTheme2.ui.background = "#fcfdfe";
    dlTheme2.tokens.keyword.color = "#1f4fd6";
    const q2 = store1.applyDeeplinkTheme(dlTheme2, {
      onDispatched: (res) => dispatchedLog.push(res),
    });
    expect(q2.queued).toBe(true);
    expect(mock1.postedApplies).toHaveLength(0);
    expect(saves1).toBe(0);

    const retryReq2 = mock1.postedRestores[mock1.postedRestores.length - 1];
    const restoredSource = cloneTheme(defaultTheme);
    restoredSource.name = "Recovered Tokyo";
    restoredSource.ui.background = "#1a1b26";
    mock1.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: retryReq2,
      draft: {
        version: 1,
        sourceTheme: restoredSource,
        editingTheme: restoredSource,
        sourceLabel: "Recovered Tokyo",
        savedVariants: [
          { id: "pin-kept", name: "Pin Kept", theme: restoredSource, updatedAt: 999 },
        ],
        updatedAt: 999,
      },
    });
    expect(store1.getState().draftPersistence.hydrated).toBe(true);
    expect(store1.getState().source.label).toBe("Mineral Paper");
    expect(store1.getState().savedVariants[0]?.id).toBe("pin-kept");
    expect(store1.getState().editing.theme.ui.background).toBe("#fcfdfe");
    expect(mock1.postedApplies).toHaveLength(1);
    expect(dispatchedLog[dispatchedLog.length - 1]?.sent).toBe(true);
    expect(dispatchedLog[dispatchedLog.length - 1]?.requestId).toBe(
      mock1.postedApplies[0]?.requestId,
    );
    expect(store1.undo()).toEqual({ changed: true });
    expect(store1.getState().source.label).toBe("Recovered Tokyo");
    expect(store1.getState().source.theme.ui.background).toBe("#1a1b26");
    expect(store1.getState().savedVariants[0]?.id).toBe("pin-kept");

    store1.dispose();
  });
});
