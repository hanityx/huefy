import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createStudioDraftStore,
  type StudioDraftTransport,
} from "../../../src/shared/infra/studioDraftStore";
import { parseHostRevertedMessage } from "../../../src/shared/infra/vscodeBridgeMessages";
import type {
  BridgeResultMessage,
  CurrentThemeSnapshotMessage,
  HostRevertedMessage,
  InstalledThemesMessage,
  StudioDraftPayload,
  StudioDraftStateMessage,
} from "../../../src/shared/infra/vscodeBridge";
import { createWebviewMessageHandler } from "../../../extensions/vscode/src/protocol/messageHandler";
import { createStudioDraftStorage } from "../../../extensions/vscode/src/host/studioDraftStorage";
import { ExtensionState } from "../../../extensions/vscode/src/host/extensionState";
import type { ThemePayload } from "../../../extensions/vscode/src/protocol/stateGuards";

const vscodeMocks = vi.hoisted(() => {
  let receiveHandler: ((msg: unknown) => void) | null = null;
  let disposeHandler: (() => void) | null = null;
  const postedMessages: unknown[] = [];

  const reset = () => {
    receiveHandler = null;
    disposeHandler = null;
    postedMessages.length = 0;
  };

  return {
    reset,
    postedMessages,
    emitFromWebview: (msg: unknown) => receiveHandler?.(msg),
    disposePanel: () => disposeHandler?.(),
    createWebviewPanel: vi.fn(() => ({
      webview: {
        cspSource: "vscode-webview://test",
        html: "",
        asWebviewUri: (uri: { fsPath: string }) => uri.fsPath,
        postMessage: vi.fn(async (message: unknown) => {
          postedMessages.push(message);
          return true;
        }),
        onDidReceiveMessage: (handler: (msg: unknown) => void) => {
          receiveHandler = handler;
          return { dispose: vi.fn() };
        },
      },
      reveal: vi.fn(),
      onDidDispose: (handler: () => void) => {
        disposeHandler = handler;
        return { dispose: vi.fn() };
      },
    })),
  };
});

vi.mock("vscode", () => ({
  ViewColumn: { One: 1, Beside: 2 },
  Uri: {
    file: (fsPath: string) => ({ fsPath, toString: () => `file://${fsPath}` }),
  },
  RelativePattern: class RelativePattern {
    constructor(
      public base: unknown,
      public pattern: string,
    ) {}
  },
  ExtensionMode: { Production: 1, Development: 2, Test: 3 },
  env: {
    language: "en",
    clipboard: { writeText: vi.fn(async () => undefined) },
  },
  l10n: {
    t: (message: string, ...args: unknown[]) =>
      message.replace(/\{(\d+)\}/g, (_m, i: string) => String(args[Number(i)] ?? "")),
  },
  commands: {
    executeCommand: vi.fn(async () => undefined),
  },
  workspace: {
    createFileSystemWatcher: vi.fn(() => ({
      onDidChange: () => ({ dispose: vi.fn() }),
      onDidCreate: () => ({ dispose: vi.fn() }),
      onDidDelete: () => ({ dispose: vi.fn() }),
      dispose: vi.fn(),
    })),
    getConfiguration: vi.fn(() => ({
      get: vi.fn(() => undefined),
      inspect: vi.fn(() => undefined),
      update: vi.fn(async () => undefined),
    })),
    onDidChangeConfiguration: vi.fn(() => ({ dispose: vi.fn() })),
  },
  window: {
    activeTextEditor: undefined,
    createWebviewPanel: vscodeMocks.createWebviewPanel,
    onDidChangeActiveColorTheme: vi.fn(() => ({ dispose: vi.fn() })),
    showWarningMessage: vi.fn(async () => undefined),
    showErrorMessage: vi.fn(async () => undefined),
    showInformationMessage: vi.fn(async () => undefined),
  },
  extensions: {
    all: [],
    onDidChange: vi.fn(() => ({ dispose: vi.fn() })),
  },
}));

vi.mock("../../../extensions/vscode/src/host/webviewPanel", () => ({
  getDistFsPath: () => "/mock/dist",
  getWebviewHtml: () => "<!doctype html><html></html>",
}));

import { createPanelController } from "../../../extensions/vscode/src/controllers/panelController";

afterEach(() => {
  vi.useRealTimers();
  vscodeMocks.reset();
});

const createMockStoreTransport = () => {
  const postedApplies: Array<{ payload: unknown; requestId: string; live: boolean }> = [];
  const postedReverts: string[] = [];
  const postedRestores: string[] = [];
  const postedSaves: Array<{ draft: StudioDraftPayload; requestId: string }> = [];
  let clearLiveQueueCount = 0;

  let resultListener: ((message: BridgeResultMessage) => void) | null = null;
  let draftStateListener: ((message: StudioDraftStateMessage) => void) | null = null;
  let snapshotListener: ((message: CurrentThemeSnapshotMessage) => void) | null = null;
  let installedListener: ((message: InstalledThemesMessage) => void) | null = null;
  let hostRevertedListener: ((message: HostRevertedMessage) => void) | null = null;

  const transport: StudioDraftTransport = {
    isAvailable: () => true,
    readCachedDraft: () => null,
    writeCachedDraft: () => true,
    postApplyFineTune: (payload, requestId, live) => {
      postedApplies.push({ payload, requestId, live });
      return true;
    },
    postRevertTheme: (requestId) => {
      postedReverts.push(requestId);
      return true;
    },
    postClearLiveApplyQueue: () => {
      clearLiveQueueCount += 1;
      return true;
    },
    requestStudioDraft: (requestId) => {
      postedRestores.push(requestId);
      return true;
    },
    saveStudioDraft: (draft, requestId) => {
      postedSaves.push({ draft, requestId });
      return true;
    },
    clearStudioDraft: () => true,
    requestCurrentThemeSnapshot: () => true,
    listInstalledThemes: () => true,
    loadInstalledTheme: () => true,
    subscribeResults: (cb) => {
      resultListener = cb;
      return () => {
        resultListener = null;
      };
    },
    subscribeDraftState: (cb) => {
      draftStateListener = cb;
      return () => {
        draftStateListener = null;
      };
    },
    subscribeSnapshot: (cb) => {
      snapshotListener = cb;
      return () => {
        snapshotListener = null;
      };
    },
    subscribeInstalledThemes: (cb) => {
      installedListener = cb;
      return () => {
        installedListener = null;
      };
    },
    subscribeHostReverted: (cb) => {
      hostRevertedListener = cb;
      return () => {
        hostRevertedListener = null;
      };
    },
  };

  return {
    transport,
    postedApplies,
    postedReverts,
    postedRestores,
    postedSaves,
    getClearLiveQueueCount: () => clearLiveQueueCount,
    emitResult: (msg: BridgeResultMessage) => resultListener?.(msg),
    emitDraftState: (msg: StudioDraftStateMessage) => draftStateListener?.(msg),
    emitSnapshot: (msg: CurrentThemeSnapshotMessage) => snapshotListener?.(msg),
    emitInstalled: (msg: InstalledThemesMessage) => installedListener?.(msg),
    emitHostReverted: (msg: HostRevertedMessage) => hostRevertedListener?.(msg),
  };
};

describe("Command Palette Huefy: Revert Applied Theme host/panel sync", () => {
  it("cancels queued live applies before reverting, drops mid-revert live applies, and broadcasts host-reverted", async () => {
    const events: string[] = [];
    let applied = true;
    let releaseInFlightLive!: () => void;
    let releaseRevert!: () => void;

    const liveGate = new Promise<void>((resolve) => {
      releaseInFlightLive = resolve;
    });
    const revertGate = new Promise<void>((resolve) => {
      releaseRevert = resolve;
    });

    const state = new ExtensionState();
    const studioDraftStorage = createStudioDraftStorage({
      getStore: () => null,
      getMirrorDir: () => null,
    });
    const panelController = createPanelController({
      state,
      studioDraftStorage,
      themeApplyController: {
        applyLiveThemePayload: async (payload: ThemePayload) => {
          const bg = payload["workbench.colorCustomizations"]?.["editor.background"] ?? "unknown";
          events.push(`live-start:${bg}`);
          if (bg === "#111111") {
            await liveGate;
          }
          events.push(`live-end:${bg}`);
        },
        applyThemePayloadByMode: async () => undefined,
        revertTheme: async () => {
          events.push("revert-start");
          await revertGate;
          applied = false;
          events.push("revert-end");
          return true;
        },
        hasAppliedState: () => applied,
      },
    });

    const fakeContext = {
      extensionUri: { fsPath: "/mock/ext" },
      extensionMode: 1,
    } as never;

    await panelController.openPanel(fakeContext);

    const liveQueue = panelController.getLiveApplyQueue();
    expect(liveQueue).not.toBeNull();

    // Enqueue one live apply (starts running) + a second pending live apply (queued).
    liveQueue!.enqueue({
      payload: { "workbench.colorCustomizations": { "editor.background": "#111111" } },
      requestId: "live-1",
      colorsOnly: true,
    });
    liveQueue!.enqueue({
      payload: { "workbench.colorCustomizations": { "editor.background": "#222222" } },
      requestId: "live-2",
      colorsOnly: true,
    });

    // Command Palette triggers revertAppliedTheme while #111111 is in flight and #222222 is queued.
    const revertPromise = panelController.revertAppliedTheme();

    // Let in-flight #111111 complete; #222222 must have been dropped so revert runs next.
    releaseInFlightLive();
    await vi.waitFor(() => {
      expect(events).toContain("revert-start");
    });

    // A stale live edit arriving while revert is running must also be dropped and never applied after revert.
    liveQueue!.enqueue({
      payload: { "workbench.colorCustomizations": { "editor.background": "#333333" } },
      requestId: "live-3",
      colorsOnly: true,
    });

    releaseRevert();
    const reverted = await revertPromise;
    await liveQueue!.waitForIdle();

    expect(reverted).toBe(true);
    expect(events).toEqual([
      "live-start:#111111",
      "live-end:#111111",
      "revert-start",
      "revert-end",
    ]);

    const hostRevertedMessages = vscodeMocks.postedMessages.filter(
      (msg): msg is { type: string; reverted?: boolean; revertedAt?: number } =>
        Boolean(msg) &&
        typeof msg === "object" &&
        (msg as { type?: unknown }).type === "host-reverted",
    );
    expect(hostRevertedMessages).toHaveLength(1);
    expect(hostRevertedMessages[0]).toMatchObject({
      type: "host-reverted",
      reverted: true,
    });
    expect(typeof hostRevertedMessages[0]!.revertedAt).toBe("number");
  });

  it("still notifies open panel when host already has no applied state, and does NOT notify when revert throws", async () => {
    const state = new ExtensionState();
    const studioDraftStorage = createStudioDraftStorage({
      getStore: () => null,
      getMirrorDir: () => null,
    });
    let shouldThrow = false;

    const panelController = createPanelController({
      state,
      studioDraftStorage,
      themeApplyController: {
        applyLiveThemePayload: async () => undefined,
        applyThemePayloadByMode: async () => undefined,
        revertTheme: async () => {
          if (shouldThrow) throw new Error("settings locked");
          return false;
        },
        hasAppliedState: () => shouldThrow,
      },
    });

    await panelController.openPanel({
      extensionUri: { fsPath: "/mock/ext" },
      extensionMode: 1,
    } as never);

    // Nothing to revert on host -> still syncs panel with reverted: false so stale Live/Applied clears.
    await expect(panelController.revertAppliedTheme()).resolves.toBe(false);
    expect(
      vscodeMocks.postedMessages.filter((m) => (m as { type?: string })?.type === "host-reverted"),
    ).toHaveLength(1);
    expect(
      vscodeMocks.postedMessages.find((m) => (m as { type?: string })?.type === "host-reverted"),
    ).toMatchObject({ type: "host-reverted", reverted: false });

    // When revert fails, do not falsely claim host reverted.
    vscodeMocks.postedMessages.length = 0;
    shouldThrow = true;
    await expect(panelController.revertAppliedTheme()).rejects.toThrow("settings locked");
    expect(
      vscodeMocks.postedMessages.filter((m) => (m as { type?: string })?.type === "host-reverted"),
    ).toHaveLength(0);
  });

  it("messageHandler revert-theme clears live applies enqueued while revert is running", async () => {
    const appliedBgs: string[] = [];
    let releaseRevert!: () => void;
    const revertGate = new Promise<void>((resolve) => {
      releaseRevert = resolve;
    });
    const posted: unknown[] = [];

    const handler = createWebviewMessageHandler({
      postToPanel: async (msg) => {
        posted.push(msg);
        return true;
      },
      applyLiveThemePayload: async (payload) => {
        appliedBgs.push(payload["workbench.colorCustomizations"]?.["editor.background"] ?? "");
      },
      applyThemePayloadByMode: async () => undefined,
      revertTheme: async () => {
        await revertGate;
        return false;
      },
      postCurrentThemeSnapshot: async () => undefined,
      postInstalledThemes: async () => undefined,
      postInstalledThemeSnapshot: async () => undefined,
      studioDraftStorage: createStudioDraftStorage({
        getStore: () => null,
        getMirrorDir: () => null,
      }),
      hasAppliedState: () => false,
      copyText: async () => undefined,
      flushPendingApplyRecipe: async () => undefined,
    });

    const revertPromise = handler.handleMessage({ type: "revert-theme", requestId: "rev-1" });
    await handler.handleMessage({
      type: "apply-theme",
      live: true,
      requestId: "live-late",
      colorsOnly: true,
      payload: { "workbench.colorCustomizations": { "editor.background": "#abcdef" } },
    });

    releaseRevert();
    await revertPromise;
    await handler.liveApplyQueue.waitForIdle();

    expect(appliedBgs).toEqual([]);
    expect(posted).toContainEqual({
      type: "revert-result",
      requestId: "rev-1",
      ok: true,
      reverted: false,
    });
  });

  it("parses host-reverted bridge messages cleanly", () => {
    expect(
      parseHostRevertedMessage({ type: "host-reverted", reverted: true, revertedAt: 1234 }),
    ).toEqual({ type: "host-reverted", reverted: true, revertedAt: 1234 });
    expect(parseHostRevertedMessage({ type: "host-reverted" })).toEqual({
      type: "host-reverted",
    });
    expect(parseHostRevertedMessage({ type: "revert-result", ok: true })).toBeNull();
  });

  it("turns Live Off, resets APPLIED timestamp to Unapplied, ignores late ACKs, and prevents live apply on next edit", () => {
    vi.useFakeTimers();
    const mock = createMockStoreTransport();
    const store = createStudioDraftStore({ transport: mock.transport, now: () => 500 });
    store.start();

    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      hasAppliedState: false,
      requestId: mock.postedRestores[0],
    });

    store.setUiColor("background", "#18202c");
    mock.emitResult({
      type: "studio-draft-result",
      requestId: mock.postedSaves[0]!.requestId,
      ok: true,
      savedAt: 500,
      revision: 1,
    });
    store.setLiveEnabled(true);
    expect(mock.postedApplies).toHaveLength(1);
    const liveReqId = mock.postedApplies[0]!.requestId;

    mock.emitResult({
      type: "apply-result",
      requestId: liveReqId,
      ok: true,
      live: true,
      appliedAt: 1_700_000_000_000,
    });

    expect(store.getState().hostApply).toMatchObject({
      status: "applied",
      liveEnabled: true,
      hasHostAppliedState: true,
      lastAppliedAt: 1_700_000_000_000,
    });

    // Queue another edit while Live is on so a pending apply timer exists too.
    store.setTokenColor("keyword", "#66ccff");
    expect(mock.postedApplies).toHaveLength(2);
    const inFlightReqId = mock.postedApplies[1]!.requestId;

    const clearsBefore = mock.getClearLiveQueueCount();
    mock.emitHostReverted({
      type: "host-reverted",
      reverted: true,
      revertedAt: 1_700_000_005_000,
    });

    expect(mock.getClearLiveQueueCount()).toBe(clearsBefore + 1);
    expect(store.getState().hostApply).toMatchObject({
      status: "unapplied",
      liveEnabled: false,
      hasHostAppliedState: false,
      pendingRequestId: null,
      pendingKind: null,
      lastAppliedAt: null,
      lastAckedRequestId: null,
      lastAppliedSignature: null,
      lastError: null,
    });

    // Late ACK from before the host revert must be ignored and never flip APPLIED back on.
    mock.emitResult({
      type: "apply-result",
      requestId: inFlightReqId,
      ok: true,
      live: true,
      appliedAt: 1_700_000_006_000,
    });
    expect(store.getState().hostApply.status).toBe("unapplied");
    expect(store.getState().hostApply.lastAppliedAt).toBeNull();

    // Advancing past timeout must NOT mark host unknown.
    vi.advanceTimersByTime(10_000);
    expect(store.getState().hostApply.status).toBe("unapplied");

    // Next color edit must NOT emit a live apply while Live is Off!
    const appliesBeforeNextEdit = mock.postedApplies.length;
    store.setTokenColor("string", "#a3e635");
    expect(mock.postedApplies).toHaveLength(appliesBeforeNextEdit);
    expect(store.getState().hostApply.liveEnabled).toBe(false);
    expect(store.getState().hostApply.status).toBe("unapplied");

    store.dispose();
  });

  it("clears stale APPLIED state when studio-draft-state reports hasAppliedState: false", () => {
    const mock = createMockStoreTransport();
    const store = createStudioDraftStore({ transport: mock.transport, now: () => 500 });
    store.start();

    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      hasAppliedState: false,
      requestId: mock.postedRestores[0],
    });

    store.setUiColor("background", "#18202c");
    mock.emitResult({
      type: "studio-draft-result",
      requestId: mock.postedSaves[0]!.requestId,
      ok: true,
      savedAt: 500,
      revision: 1,
    });
    store.setLiveEnabled(true);
    mock.emitResult({
      type: "apply-result",
      requestId: mock.postedApplies[0]!.requestId,
      ok: true,
      live: true,
      appliedAt: 1_700_000_000_000,
    });
    expect(store.getState().hostApply.status).toBe("applied");
    expect(store.getState().hostApply.lastAppliedAt).toBe(1_700_000_000_000);

    // Unsolicited or retried draft-state sync from host with hasAppliedState: false clears stale APPLIED & Live.
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      hasAppliedState: false,
    });

    expect(store.getState().hostApply).toMatchObject({
      status: "unapplied",
      liveEnabled: false,
      hasHostAppliedState: false,
      lastAppliedAt: null,
      lastAckedRequestId: null,
      lastAppliedSignature: null,
    });

    // Verify a pending explicit apply is NOT clobbered by a draft-state with hasAppliedState: false.
    const explicitApply = store.applyExplicit();
    expect(explicitApply.sent).toBe(true);
    expect(store.getState().hostApply.status).toBe("pending");
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: {
        version: 1,
        sourceTheme: store.getState().source.theme,
        editingTheme: store.getState().editing.theme,
        updatedAt: 500,
        savedVariants: [],
      } as StudioDraftPayload,
      hasAppliedState: false,
    });
    expect(store.getState().hostApply.status).toBe("pending");

    store.dispose();
  });
});
