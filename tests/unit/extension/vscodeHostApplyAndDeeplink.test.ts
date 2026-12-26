import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { createThemeApplyController } from "../../../extensions/vscode/src/controllers/applyController";
import { ExtensionState } from "../../../extensions/vscode/src/host/extensionState";
import { sanitizeThemePayload } from "../../../extensions/vscode/src/protocol/stateGuards";
import { parseBridgeResultMessage } from "../../../src/shared/infra/vscodeBridgeMessages";
import {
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
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";
import { createStudioDraftStorage } from "../../../extensions/vscode/src/host/studioDraftStorage";
import { createWebviewMessageHandler } from "../../../extensions/vscode/src/host/messageHandler";
import type { ThemePayload } from "../../../extensions/vscode/src/protocol/stateGuards";

const config = vi.hoisted(() => ({
  inspect: vi.fn(),
  update: vi.fn(),
  get: () => undefined,
}));
const warningSpy = vi.hoisted(() => vi.fn());
const atomicState = vi.hoisted(() => ({ failNextWrite: false }));
vi.mock("../../../extensions/vscode/src/host/atomicFile", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../../extensions/vscode/src/host/atomicFile")>();
  return {
    ...actual,
    writeFileAtomic: async (...args: Parameters<typeof actual.writeFileAtomic>) => {
      if (atomicState.failNextWrite) {
        atomicState.failNextWrite = false;
        throw new Error("ENOSPC: no space left on device");
      }
      return actual.writeFileAtomic(...args);
    },
  };
});
vi.mock("vscode", () => ({
  workspace: { getConfiguration: () => config },
  window: { showWarningMessage: warningSpy, showErrorMessage: vi.fn() },
  ConfigurationTarget: { Global: 1 },
  l10n: {
    t: (message: string, ...args: string[]) =>
      message.replace(/\{(\d+)\}/g, (_, index: string) => args[Number(index)]!),
  },
}));

const createStoreFixture = () => {
  let cachedDraft: unknown = null;
  const postedApplies: Array<{
    payload: Record<string, unknown>;
    requestId: string;
    live: boolean;
    expectedHostThemeId?: string;
  }> = [];
  const postedRestores: string[] = [];
  const postedSaves: Array<{ draft: StudioDraftPayload; requestId: string }> = [];
  let clearLiveQueueCount = 0;

  let resultListener: ((message: BridgeResultMessage) => void) | null = null;
  let draftStateListener: ((message: StudioDraftStateMessage) => void) | null = null;
  let snapshotListener: ((message: CurrentThemeSnapshotMessage) => void) | null = null;
  let installedListener: ((message: InstalledThemesMessage) => void) | null = null;

  const transport: StudioDraftTransport = {
    isAvailable: () => true,
    readCachedDraft: () => cachedDraft,
    writeCachedDraft: (draft) => {
      cachedDraft = draft ?? null;
      return true;
    },
    postApplyFineTune: (payload, requestId, live, options) => {
      postedApplies.push({
        payload: payload as Record<string, unknown>,
        requestId,
        live,
        ...(options?.expectedHostThemeId
          ? { expectedHostThemeId: options.expectedHostThemeId }
          : {}),
      });
      return true;
    },
    postRevertTheme: () => true,
    postClearLiveApplyQueue: () => {
      clearLiveQueueCount += 1;
      return true;
    },
    requestStudioDraft: (requestId) => {
      postedRestores.push(requestId);
      return true;
    },
    checkpointStudioDraft: () => true,
    saveStudioDraft: (draft, requestId) => {
      postedSaves.push({ draft, requestId });
      return true;
    },
    clearStudioDraft: () => true,
    requestCurrentThemeSnapshot: () => true,
    listInstalledThemes: () => true,
    loadInstalledTheme: () => true,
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
    postedRestores,
    postedSaves,
    getClearLiveQueueCount: () => clearLiveQueueCount,
    emitResult: (msg: BridgeResultMessage) => resultListener?.(msg),
    emitDraftState: (msg: StudioDraftStateMessage) => draftStateListener?.(msg),
    emitSnapshot: (msg: CurrentThemeSnapshotMessage) => snapshotListener?.(msg),
    emitInstalledThemes: (msg: InstalledThemesMessage) => installedListener?.(msg),
  };
};

describe("VS Code settings recovery across windows", () => {
  const root = "workbench.colorCustomizations";
  const colors = (background: string) =>
    sanitizeThemePayload({ [root]: { "editor.background": background } });
  const createProfile = () => {
    const directory = mkdtempSync(join(tmpdir(), "huefy-applied-state-"));
    onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
    let globalValue = colors("#222222")[root];
    config.inspect.mockImplementation((key: string) =>
      key === root ? { globalValue } : undefined,
    );
    config.update
      .mockReset()
      .mockImplementation(async (key: string, value: Record<string, unknown>) => {
        if (key === root) globalValue = value;
      });
    return {
      file: join(directory, "applied-state.v1.json"),
      background: () => globalValue?.["editor.background"],
      open(cached?: unknown) {
        const controller = createThemeApplyController(new ExtensionState());
        const globalState = { get: () => cached, update: vi.fn() };
        controller.restoreAppliedState({
          globalStorageUri: { fsPath: directory },
          globalState,
        } as never);
        return { controller, globalState };
      },
    };
  };

  it.each([
    ["invalid JSON", "{truncated"],
    ["unreadable record", '{"version":2,"workbench":{"bad":true}}'],
    [
      "partially damaged backups",
      '{"version":2,"workbench":{"editor.background":{"existed":false},"bad":true}}',
    ],
    [
      "missing original value",
      '{"version":2,"workbench":{"editor.background":{"existed":true,"appliedValue":"#222222"}}}',
    ],
    [
      "missing nested original",
      '{"version":2,"semanticEntries":[{"path":["rules","keyword"],"existed":true,"pendingAppliedValue":"#222222"}]}',
    ],
    ["newer journal", '{"version":3,"workbench":{"editor.background":{"existed":false}}}'],
    ["newer tombstone", '{"version":3,"cleared":true}'],
  ])("preserves a mirror with %s, then recovers after repair", async (_case, damaged) => {
    const { file, open, background } = createProfile();
    writeFileSync(file, damaged);
    const { controller, globalState } = open({
      version: 2,
      workbench: { "editor.background": { existed: false, appliedValue: "#222222" } },
    });
    const payload = colors("#ff3311");
    await expect(controller.revertTheme(true)).rejects.toThrow(/recovery/i);
    await expect(controller.applyLiveThemePayload(payload)).rejects.toThrow(/recovery/i);
    expect(config.update).not.toHaveBeenCalled();
    expect(globalState.update).not.toHaveBeenCalled();
    expect(readFileSync(file, "utf8")).toBe(damaged);
    writeFileSync(file, JSON.stringify({ version: 2, cleared: true }));
    await controller.applyLiveThemePayload(payload);
    expect(background()).toBe("#ff3311");
    await expect(controller.revertTheme(true)).resolves.toBe(true);
    expect(background()).toBe("#222222");
  });

  it("preserves a damaged file as a renamed backup when discarded and refuses discard on future versions or I/O errors", async () => {
    const { file, open, background } = createProfile();
    writeFileSync(file, '{"version":3,"workbench":{"editor.background":{"existed":false}}}');
    const futureHost = open();
    await expect(futureHost.controller.discardDamagedJournal()).resolves.toBe(false);
    expect(readFileSync(file, "utf8")).toContain('"version":3');

    // Non-ENOENT filesystem read error (EISDIR) must fail closed WITHOUT offering discard.
    rmSync(file, { force: true });
    mkdirSync(file);
    warningSpy.mockClear();
    const ioErrorHost = open();
    await expect(ioErrorHost.controller.applyLiveThemePayload(colors("#ff3311"))).rejects.toThrow(
      /recovery/i,
    );
    await expect(ioErrorHost.controller.discardDamagedJournal()).resolves.toBe(false);
    expect(warningSpy).toHaveBeenCalledTimes(1);
    expect(warningSpy.mock.calls[0]).toHaveLength(1);
    rmSync(file, { recursive: true, force: true });

    writeFileSync(file, "{truncated");
    const staleCache = {
      version: 2,
      workbench: {
        "editor.background": { existed: true, value: "#000000", appliedValue: "#222222" },
      },
    };
    const failingHost = open(staleCache);
    // Simulate ENOSPC after the backup copy succeeds: original mirror stays damaged
    // (fail-closed) and Revert never falls back to stale globalState (#000000).
    atomicState.failNextWrite = true;
    await expect(failingHost.controller.discardDamagedJournal()).rejects.toThrow(/ENOSPC/);
    expect(readFileSync(file, "utf8")).toBe("{truncated");
    const backupsAfterFail = readdirSync(dirname(file)).filter((name) =>
      name.startsWith("applied-state.v1.damaged-"),
    );
    expect(backupsAfterFail.length).toBeGreaterThanOrEqual(1);
    expect(readFileSync(join(dirname(file), backupsAfterFail[0]!), "utf8")).toBe("{truncated");
    await expect(failingHost.controller.revertTheme(true)).rejects.toThrow(/recovery/i);
    expect(background()).toBe("#222222");

    const damagedHost = open(staleCache);
    await expect(damagedHost.controller.discardDamagedJournal()).resolves.toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ version: 2, cleared: true });
    await damagedHost.controller.applyLiveThemePayload(colors("#ff3311"));
    expect(background()).toBe("#ff3311");
  });

  it("replies when a queued live apply is dropped on Live Off so Studio never hits a false timeout", async () => {
    vi.useFakeTimers();
    try {
      const mock = createStoreFixture();
      let clearCallback: (() => void) | null = null;
      const store = createStudioDraftStore({
        transport: {
          ...mock.transport,
          postClearLiveApplyQueue: () => {
            mock.transport.postClearLiveApplyQueue();
            clearCallback?.();
            return true;
          },
        },
      });
      let resolveFirstApply!: () => void;
      const firstApplyPending = new Promise<void>((resolve) => {
        resolveFirstApply = resolve;
      });
      let applyCalls = 0;
      const handler = createWebviewMessageHandler({
        applyLiveThemePayload: async () => {
          applyCalls += 1;
          if (applyCalls === 1) await firstApplyPending;
          return { changed: true };
        },
        applyThemePayloadByMode: async () => ({ changed: true }),
        revertTheme: async () => true,
        hasAppliedState: () => applyCalls > 0,
        studioDraftStorage: createStudioDraftStorage({
          get: () => undefined,
          update: async () => {},
        }),
        postToPanel: async (data) => {
          const message = parseBridgeResultMessage(data);
          if (message) mock.emitResult(message);
          return true;
        },
        copyText: async () => {},
        flushPendingApplyRecipe: async () => {},
        postCurrentThemeSnapshot: async () => {},
        postInstalledThemes: async () => {},
        postInstalledThemeSnapshot: async () => {},
      });
      clearCallback = () => {
        void handler.handleMessage({ type: "clear-live-apply" });
      };

      store.start();
      mock.emitDraftState({
        type: "studio-draft-state",
        ok: true,
        draft: null,
        requestId: mock.postedRestores[0],
      });
      store.setLiveEnabled(true);

      // Two rapid non-drag edits: #1 starts running on host, #2 queues behind it.
      store.setUiColor("background", "#112233");
      void handler.handleMessage({
        type: "apply-theme",
        colorsOnly: true,
        ...mock.postedApplies[0],
      });
      store.setTokenColor("keyword", "#ff6699");
      void handler.handleMessage({
        type: "apply-theme",
        colorsOnly: true,
        ...mock.postedApplies[1],
      });

      // Turn Live Off while #1 is still running -> #2 is dropped and immediately settled.
      store.setLiveEnabled(false);
      await Promise.resolve();
      await Promise.resolve();

      expect(store.getState().hostApply).toMatchObject({
        liveEnabled: false,
        status: "unapplied",
        pendingRequestId: null,
        pendingKind: null,
        lastError: null,
      });

      // Advancing past the 8s timeout must NOT trigger a false unknown/timeout status.
      await vi.advanceTimersByTimeAsync(10_000);
      expect(store.getState().hostApply.status).toBe("unapplied");
      expect(store.getState().hostApply.lastError).toBeNull();

      resolveFirstApply();
      await handler.liveApplyQueue.waitForIdle();
      store.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reconciles v2 journals carrying unmarked pre-0.1.0 font and token backups without locking out Apply or Revert", async () => {
    const { file, open } = createProfile();
    const settings = new Map<string, unknown>([
      [root, { "editor.background": "#222222" }],
      ["editor.tokenColorCustomizations", { comments: "#445566" }],
      ["editor.fontFamily", "JetBrains Mono"],
    ]);
    config.inspect.mockImplementation((key: string) =>
      settings.has(key) ? { globalValue: settings.get(key) } : undefined,
    );
    config.update.mockImplementation(async (key: string, value: unknown) => {
      if (value === undefined) settings.delete(key);
      else settings.set(key, value);
    });
    writeFileSync(
      file,
      JSON.stringify({
        version: 2,
        workbench: {},
        token: { comments: { existed: true, value: "#999999" } },
        semantic: {},
        settings: { "editor.fontFamily": { existed: true, value: "Fira Code" } },
        colorTheme: null,
      }),
    );

    const { controller } = open();
    await controller.applyLiveThemePayload(colors("#ff3311"));
    expect((settings.get(root) as Record<string, unknown>)["editor.background"]).toBe("#ff3311");
    await expect(controller.revertTheme(true)).resolves.toBe(true);
    expect((settings.get(root) as Record<string, unknown>)["editor.background"]).toBe("#222222");
    expect(settings.get("editor.tokenColorCustomizations")).toEqual({ comments: "#999999" });
    expect(settings.get("editor.fontFamily")).toBe("Fira Code");
  });

  it("requests another decision after a newer window applies, even when its cache update failed", async () => {
    const { open, background } = createProfile();
    const first = open();
    const second = open();
    await first.controller.applyLiveThemePayload(colors("#ff3311"));
    second.globalState.update
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("cache write failed"));
    await second.controller.applyLiveThemePayload(colors("#004488"));
    await expect(first.controller.revertTheme(true)).rejects.toThrow(/another window/i);
    expect(background()).toBe("#004488");
    expect(second.controller.getAppliedState()).toEqual(first.controller.getAppliedState());
    await expect(first.controller.revertTheme(true)).resolves.toBe(true);
    expect(background()).toBe("#222222");
    await expect(second.controller.revertTheme(true)).resolves.toBe(false);
  });

  it("keeps an older unmarked backup readable after a new color is applied", async () => {
    const { open, background } = createProfile();
    const { controller } = open({
      version: 1,
      workbench: {
        "editor.background": { existed: true, value: "#999999" },
      },
    });
    await controller.applyLiveThemePayload(
      sanitizeThemePayload({ [root]: { "editor.foreground": "#ff3311" } }),
    );
    await expect(open().controller.revertTheme(true)).resolves.toBe(true);
    expect(background()).toBe("#999999");
  });

  it("uses the legacy cache only if no mirror exists and honors an explicit clear", async () => {
    const { open, background } = createProfile();
    const legacy = {
      workbench: {
        "editor.background": { existed: true, value: "#999999", appliedValue: "#222222" },
      },
    };
    await expect(open(legacy).controller.revertTheme(true)).resolves.toBe(true);
    expect(background()).toBe("#999999");
    expect(open(legacy).controller.hasAppliedState()).toBe(false);
  });
});

describe("VS Code host theme mismatch safety, installed-theme restore, and deeplink ACK", () => {
  it.each(["live", "apply"])(
    "blocks %s on conflict until explicit retry and reports a true no-op after Revert",
    async (action) => {
      const mock = createStoreFixture();
      const store = createStudioDraftStore({ transport: mock.transport });
      const settings = new Map<string, unknown>();
      const root = "workbench.colorCustomizations";
      let blocked = true;
      config.inspect.mockImplementation((key: string) => ({
        globalValue: settings.get(key),
        workspaceValue: blocked && key === root ? { "editor.background": "#372468" } : undefined,
      }));
      config.update.mockImplementation(async (key: string, value: unknown) => {
        if (value === undefined) settings.delete(key);
        else settings.set(key, value);
      });
      const controller = createThemeApplyController(new ExtensionState());
      const notices: string[] = [];
      const responses: BridgeResultMessage[] = [];
      const handler = createWebviewMessageHandler({
        ...controller,
        revertTheme: () => controller.revertTheme(true),
        studioDraftStorage: createStudioDraftStorage({
          get: () => undefined,
          update: async () => {},
        }),
        postToPanel: async (data) => {
          const message = parseBridgeResultMessage(data);
          if (message) {
            responses.push(message);
            mock.emitResult(message);
          }
          return true;
        },
        onWarning: (message) => notices.push(message),
        onError: (message) => notices.push(message),
        copyText: async () => {},
        flushPendingApplyRecipe: async () => {},
        postCurrentThemeSnapshot: async () => {},
        postInstalledThemes: async () => {},
        postInstalledThemeSnapshot: async () => {},
      });
      const deliverLatest = async () => {
        await handler.handleMessage({
          type: "apply-theme",
          colorsOnly: true,
          ...mock.postedApplies.at(-1),
        });
        await handler.liveApplyQueue.waitForIdle();
      };
      store.start();
      mock.emitDraftState({
        type: "studio-draft-state",
        ok: true,
        draft: null,
        requestId: mock.postedRestores[0],
      });
      store.setUiColor("background", "#151922");
      if (action === "live") store.setLiveEnabled(true);
      else store.applyExplicit();
      await deliverLatest();
      expect(responses[0]).toMatchObject({ ok: false, reason: "settings-conflict" });
      const { hostApply } = store.getState();
      expect(hostApply).toMatchObject({
        status: "error",
        liveEnabled: false,
        hasHostAppliedState: false,
      });
      expect(hostApply.lastError).toMatch(
        /Workspace settings.*workbench.colorCustomizations.*editor.background/,
      );
      expect(notices[0]).toContain(hostApply.lastError);
      expect(settings.size).toBe(0);
      expect(store.getState().editing.theme.ui.background).toBe("#151922");
      blocked = false;
      store.setUiColor("background", "#203655");
      expect(mock.postedApplies).toHaveLength(1);
      store.retryHostAction();
      await deliverLatest();
      expect(settings.get(root)).toMatchObject({ "editor.background": "#203655" });
      expect(store.getState().hostApply).toMatchObject({
        status: "applied",
        liveEnabled: false,
        hasHostAppliedState: true,
      });
      const revert = store.revertHostTheme();
      await handler.handleMessage({ type: "revert-theme", requestId: revert.requestId });
      expect(settings.size).toBe(0);
      for (const [key, value] of Object.entries(mock.postedApplies.at(-1)!.payload)) {
        if (value && Object.keys(value).length) settings.set(key, value);
      }
      store.applyExplicit();
      await deliverLatest();
      expect(controller.hasAppliedState()).toBe(false);
      expect(responses.at(-1)).toMatchObject({ ok: true, changed: false, hasAppliedState: false });
      expect(responses.at(-1)).not.toHaveProperty("appliedAt");
      expect(store.getState().hostApply).toMatchObject({
        status: "unchanged",
        hasHostAppliedState: false,
        lastAppliedAt: null,
      });
      store.dispose();
    },
  );

  it("blocks silent partial apply after external host theme switch A -> B, supports 1-click full preview, and auto-clears mismatch when host returns to A", () => {
    const mock = createStoreFixture();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
    });

    // Capture Dark+ (A) as active host theme and edit only editor.background.
    mock.emitInstalledThemes({
      type: "installed-themes",
      syncSeq: 1,
      activeThemeId: "ext::dark-plus",
      activeThemeLabel: "Dark+",
      themes: [
        {
          id: "ext::dark-plus",
          label: "Dark+",
          extensionId: "vscode.theme-defaults",
          isActive: true,
        },
        {
          id: "ext::light-plus",
          label: "Light+",
          extensionId: "vscode.theme-defaults",
          isActive: false,
        },
      ],
    });
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 1,
      themeId: "ext::dark-plus",
      payload: {
        name: "Dark+",
        colors: { "editor.background": "#101010", "editor.foreground": "#eeeeee" },
      },
    });
    store.setUiColor("background", "#151515");

    // Control: while still on A, partial apply emits ONLY edited role + expectedHostThemeId.
    const sameHostApply = store.applyExplicit();
    expect(sameHostApply.sent).toBe(true);
    expect(mock.postedApplies).toHaveLength(1);
    expect(mock.postedApplies[0]?.expectedHostThemeId).toBe("ext::dark-plus");
    const firstWorkbench = mock.postedApplies[0]!.payload[
      "workbench.colorCustomizations"
    ] as Record<string, string>;
    expect(firstWorkbench["editor.background"]).toBe("#151515");
    expect(firstWorkbench["editor.foreground"]).toBeUndefined();
    mock.emitResult({
      type: "apply-result",
      requestId: sameHostApply.requestId!,
      ok: true,
      appliedAt: 100,
    });

    // External VS Code switch from Dark+ (A) to Light+ (B).
    mock.emitInstalledThemes({
      type: "installed-themes",
      syncSeq: 2,
      activeThemeId: "ext::light-plus",
      activeThemeLabel: "Light+",
      themes: [
        {
          id: "ext::dark-plus",
          label: "Dark+",
          extensionId: "vscode.theme-defaults",
          isActive: false,
        },
        {
          id: "ext::light-plus",
          label: "Light+",
          extensionId: "vscode.theme-defaults",
          isActive: true,
        },
      ],
    });
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 2,
      themeId: "ext::light-plus",
      payload: {
        name: "Light+",
        colors: { "editor.background": "#ffffff", "editor.foreground": "#111111" },
      },
    });

    // Dirty edits on Dark+ must be preserved, while hostActiveTheme tracks Light+.
    expect(store.getState().editing.theme.ui.background).toBe("#151515");
    expect(store.getState().editing.theme.ui.foreground).toBe("#eeeeee");
    expect(store.getState().source.id).toBe("ext::dark-plus");
    expect(store.getState().hostActiveTheme).toEqual({
      id: "ext::light-plus",
      label: "Light+",
    });

    // Clicking Apply must NOT silently send a partial dark background onto Light+.
    const mismatchApply = store.applyExplicit();
    expect(mismatchApply).toEqual({ sent: false, reason: "host-theme-mismatch" });
    expect(mock.postedApplies).toHaveLength(1);
    expect(store.getState().hostApply.status).not.toBe("applied");
    expect(store.getState().hostApply.mismatch).toEqual({
      sourceLabel: "Dark+",
      sourceId: "ext::dark-plus",
      activeHostThemeId: "ext::light-plus",
      activeHostThemeLabel: "Light+",
    });

    // Explicit 1-click "Apply full preview" sends coherent 14-role colors-only patch and clears mismatch.
    const fullPreviewApply = store.applyExplicit({ forceFullPreview: true });
    expect(fullPreviewApply.sent).toBe(true);
    expect(mock.postedApplies).toHaveLength(2);
    expect(mock.postedApplies[1]?.expectedHostThemeId).toBeUndefined();
    const fullWorkbench = mock.postedApplies[1]!.payload["workbench.colorCustomizations"] as Record<
      string,
      string
    >;
    expect(fullWorkbench["editor.background"]).toBe("#151515");
    expect(fullWorkbench["editor.foreground"]).toBe("#eeeeee");
    const fullTokens = mock.postedApplies[1]!.payload["editor.tokenColorCustomizations"] as {
      textMateRules: unknown[];
    };
    expect(fullTokens.textMateRules).toHaveLength(10);
    expect(store.getState().hostApply.mismatch).toBeNull();

    // Trigger mismatch again, then verify switching VS Code back to Dark+ auto-clears mismatch.
    expect(store.applyExplicit()).toEqual({ sent: false, reason: "host-theme-mismatch" });
    expect(store.getState().hostApply.mismatch).not.toBeNull();
    mock.emitInstalledThemes({
      type: "installed-themes",
      syncSeq: 3,
      activeThemeId: "ext::dark-plus",
      activeThemeLabel: "Dark+",
      themes: [
        {
          id: "ext::dark-plus",
          label: "Dark+",
          extensionId: "vscode.theme-defaults",
          isActive: true,
        },
        {
          id: "ext::light-plus",
          label: "Light+",
          extensionId: "vscode.theme-defaults",
          isActive: false,
        },
      ],
    });
    expect(store.getState().hostApply.mismatch).toBeNull();

    store.dispose();
  });

  it("never confuses two themes that share a display label when their extension IDs differ", () => {
    const mock = createStoreFixture();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
    });

    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 1,
      themeId: "extA::Dark",
      payload: {
        name: "Dark",
        colors: { "editor.background": "#101010", "editor.foreground": "#eeeeee" },
      },
    });
    store.setUiColor("background", "#181818");

    // Different extension theme with identical display label "Dark".
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 2,
      themeId: "extB::Dark",
      payload: {
        name: "Dark",
        colors: { "editor.background": "#fafafa", "editor.foreground": "#222222" },
      },
    });

    expect(store.applyExplicit()).toEqual({ sent: false, reason: "host-theme-mismatch" });
    expect(mock.postedApplies).toHaveLength(0);
    expect(store.getState().hostApply.mismatch?.sourceId).toBe("extA::Dark");
    expect(store.getState().hostApply.mismatch?.activeHostThemeId).toBe("extB::Dark");

    store.dispose();
  });

  it("enforces host-side TOCTOU expectedHostThemeId check before writing settings and propagates host-theme-mismatch back to store", async () => {
    const postedToWebview: unknown[] = [];
    const applyCalls: unknown[] = [];
    let installedRefreshes = 0;
    let activeHostTheme = { id: "ext::light-plus", label: "Light+" };

    const backing = new Map<string, unknown>();
    const draftStorage = createStudioDraftStorage({
      get: <T>(key: string) => backing.get(key) as T | undefined,
      update: async (key: string, value: unknown) => {
        if (value === undefined) backing.delete(key);
        else backing.set(key, value);
      },
    });

    const handler = createWebviewMessageHandler({
      postToPanel: async (msg) => {
        postedToWebview.push(msg);
        return true;
      },
      studioDraftStorage: draftStorage,
      getActiveHostTheme: () => activeHostTheme,
      applyLiveThemePayload: async (payload: ThemePayload) => {
        applyCalls.push(payload);
      },
      applyThemePayloadByMode: async (payload: ThemePayload) => {
        applyCalls.push(payload);
      },
      revertTheme: async () => false,
      hasAppliedState: () => false,
      copyText: async () => {},
      postCurrentThemeSnapshot: async () => {},
      postInstalledThemes: async () => {
        installedRefreshes += 1;
      },
      postInstalledThemeSnapshot: async () => {},
    });

    // Explicit partial write expecting Dark+ while VS Code has already switched to Light+.
    await handler.handleMessage({
      type: "apply-theme",
      requestId: "apply-toctou-1",
      expectedHostThemeId: "ext::dark-plus",
      payload: {
        "workbench.colorCustomizations": { "editor.background": "#151515" },
      },
    });

    // Live write expecting Dark+ while VS Code is on Light+ must also be blocked.
    await handler.handleMessage({
      type: "apply-theme",
      requestId: "live-toctou-1",
      live: true,
      expectedHostThemeId: "ext::dark-plus",
      payload: {
        "workbench.colorCustomizations": { "editor.background": "#161616" },
      },
    });
    await handler.liveApplyQueue.waitForIdle();

    expect(applyCalls).toHaveLength(0);
    expect(installedRefreshes).toBe(2);
    expect(postedToWebview).toContainEqual(
      expect.objectContaining({
        type: "apply-result",
        requestId: "apply-toctou-1",
        ok: false,
        live: false,
        reason: "host-theme-mismatch",
        activeHostThemeId: "ext::light-plus",
        activeHostThemeLabel: "Light+",
      }),
    );
    expect(postedToWebview).toContainEqual(
      expect.objectContaining({
        type: "apply-result",
        requestId: "live-toctou-1",
        ok: false,
        live: true,
        reason: "host-theme-mismatch",
        activeHostThemeId: "ext::light-plus",
        activeHostThemeLabel: "Light+",
      }),
    );

    // Full preview (no expectedHostThemeId) succeeds even on Light+.
    await handler.handleMessage({
      type: "apply-theme",
      requestId: "apply-full-1",
      payload: {
        "workbench.colorCustomizations": {
          "editor.background": "#151515",
          "editor.foreground": "#eeeeee",
        },
      },
    });
    expect(applyCalls).toHaveLength(1);

    // Verify store reacts cleanly to host-side host-theme-mismatch receipt.
    const mock = createStoreFixture();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
    });
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 1,
      themeId: "ext::dark-plus",
      payload: { name: "Dark+", colors: { "editor.background": "#101010" } },
    });
    store.setLiveEnabled(true);
    store.setUiColor("background", "#151515");
    const sentReqId = mock.postedApplies[0]!.requestId;
    mock.emitResult({
      type: "apply-result",
      requestId: sentReqId,
      ok: false,
      reason: "host-theme-mismatch",
      activeHostThemeId: "ext::light-plus",
      activeHostThemeLabel: "Light+",
      error: "Active VS Code theme changed before apply.",
    });

    expect(store.getState().hostApply.liveEnabled).toBe(false);
    expect(store.getState().hostApply.mismatch).toEqual({
      sourceLabel: "Dark+",
      sourceId: "ext::dark-plus",
      activeHostThemeId: "ext::light-plus",
      activeHostThemeLabel: "Light+",
    });
    expect(store.getState().hostActiveTheme).toEqual({
      id: "ext::light-plus",
      label: "Light+",
    });

    // Silence unused mutation warning if activeHostTheme is read dynamically
    activeHostTheme = { id: "ext::dark-plus", label: "Dark+" };
    store.dispose();
  });

  it("applies restored installed non-active theme drafts (Dracula reopen) on the first click without opening Sources, while keeping no-changes for unmodified active theme", () => {
    const dracula = cloneTheme(defaultTheme);
    dracula.name = "Dracula Official";
    dracula.ui.background = "#282a36";
    dracula.ui.foreground = "#f8f8f2";

    // Case 1: Persisted draft with sourceKind: "installed" (reopened while VS Code is on Default Dark+).
    const mock1 = createStoreFixture();
    const store1 = createStudioDraftStore({ transport: mock1.transport });
    store1.start();
    // Simulate ambient pre-hydration liveSync for VS Code's active Default Dark+ theme.
    mock1.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 1,
      themeId: "ext.default-dark",
      payload: { name: "Default Dark+", colors: { "editor.background": "#1e1e1e" } },
    });
    mock1.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: mock1.postedRestores[0],
      activeThemeId: "ext.default-dark",
      activeThemeLabel: "Default Dark+",
      draft: {
        version: 1,
        sourceTheme: dracula,
        editingTheme: dracula,
        sourceLabel: "Dracula Official",
        sourceId: "ext.dracula",
        sourceKind: "installed",
        updatedAt: 5000,
      },
    });
    // Ambient post-hydration liveSync must NOT clobber Dracula either.
    mock1.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 2,
      themeId: "ext.default-dark",
      payload: { name: "Default Dark+", colors: { "editor.background": "#1e1e1e" } },
    });

    expect(store1.getState().source.kind).toBe("installed");
    expect(store1.getState().source.id).toBe("ext.dracula");
    expect(store1.getState().editing.theme.ui.background).toBe("#282a36");

    // First click Apply MUST send all 14 roles immediately (never "no-changes")!
    const firstClick = store1.applyExplicit();
    expect(firstClick.sent).toBe(true);
    expect(mock1.postedApplies).toHaveLength(1);
    const draculaWorkbench = mock1.postedApplies[0]!.payload[
      "workbench.colorCustomizations"
    ] as Record<string, string>;
    expect(draculaWorkbench["editor.background"]).toBe("#282a36");
    const draculaTokens = mock1.postedApplies[0]!.payload["editor.tokenColorCustomizations"] as {
      textMateRules: unknown[];
    };
    expect(draculaTokens.textMateRules).toHaveLength(10);
    store1.dispose();

    // Case 2: Legacy v1 draft (no sourceKind) with Dracula sourceId restored without opening Sources.
    const mock2 = createStoreFixture();
    const store2 = createStudioDraftStore({ transport: mock2.transport });
    store2.start();
    mock2.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: mock2.postedRestores[0],
      activeThemeId: "ext.default-dark",
      activeThemeLabel: "Default Dark+",
      draft: {
        version: 1,
        sourceTheme: dracula,
        editingTheme: dracula,
        sourceLabel: "Dracula Official",
        sourceId: "ext.dracula",
        updatedAt: 5000,
      },
    });
    expect(store2.applyExplicit().sent).toBe(true);
    expect(mock2.postedApplies).toHaveLength(1);
    store2.dispose();

    // Case 3: Control — unmodified active theme restored with matching activeThemeId returns no-changes.
    const activeDark = cloneTheme(defaultTheme);
    activeDark.name = "Default Dark+";
    const mock3 = createStoreFixture();
    const store3 = createStudioDraftStore({ transport: mock3.transport });
    store3.start();
    mock3.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: mock3.postedRestores[0],
      activeThemeId: "ext.default-dark",
      activeThemeLabel: "Default Dark+",
      draft: {
        version: 1,
        sourceTheme: activeDark,
        editingTheme: activeDark,
        sourceLabel: "Default Dark+",
        sourceId: "ext.default-dark",
        sourceKind: "active",
        updatedAt: 5000,
      },
    });
    expect(store3.applyExplicit()).toEqual({ sent: false, reason: "no-changes" });
    expect(mock3.postedApplies).toHaveLength(0);
    store3.dispose();
  });

  it("holds host pendingApplyRecipe until webview-ready + matching recipe-consumed ACK and enforces non-replay contract in WebviewShell", async () => {
    let pendingApplyRecipe: { commandId: string; recipe: string } | null = {
      commandId: "recipe-1",
      recipe: "ENCODED_RECIPE_PAYLOAD",
    };
    const postedToWebview: unknown[] = [];
    let webviewReadyCount = 0;

    const backing = new Map<string, unknown>();
    const draftStorage = createStudioDraftStorage({
      get: <T>(key: string) => backing.get(key) as T | undefined,
      update: async (key: string, value: unknown) => {
        if (value === undefined) backing.delete(key);
        else backing.set(key, value);
      },
    });

    const flushPending = async () => {
      if (!pendingApplyRecipe) return;
      await Promise.resolve(
        postedToWebview.push({
          type: "load-recipe",
          commandId: pendingApplyRecipe.commandId,
          recipe: pendingApplyRecipe.recipe,
        }),
      );
    };

    const handler = createWebviewMessageHandler({
      postToPanel: async (msg) => {
        postedToWebview.push(msg);
        return true;
      },
      studioDraftStorage: draftStorage,
      applyLiveThemePayload: async () => {},
      applyThemePayloadByMode: async () => {},
      revertTheme: async () => false,
      hasAppliedState: () => false,
      copyText: async () => {},
      postCurrentThemeSnapshot: async () => {},
      postInstalledThemes: async () => {},
      postInstalledThemeSnapshot: async () => {},
      onWebviewReady: () => {
        webviewReadyCount += 1;
        void flushPending();
      },
      acknowledgePendingApplyRecipe: (commandId) => {
        if (pendingApplyRecipe && pendingApplyRecipe.commandId === commandId) {
          pendingApplyRecipe = null;
        }
      },
    });

    // Before webview-ready, nothing was posted yet.
    expect(postedToWebview).toHaveLength(0);

    // 1st webview-ready flushes load-recipe WITH commandId, but keeps pendingApplyRecipe until ACK.
    await handler.handleMessage({ type: "webview-ready" });
    expect(webviewReadyCount).toBe(1);
    expect(postedToWebview).toContainEqual({
      type: "load-recipe",
      commandId: "recipe-1",
      recipe: "ENCODED_RECIPE_PAYLOAD",
    });
    expect(pendingApplyRecipe).not.toBeNull();

    // Mismatched commandId ACK does NOT clear pendingApplyRecipe.
    await handler.handleMessage({ type: "recipe-consumed", commandId: "recipe-999" });
    expect(pendingApplyRecipe).not.toBeNull();

    // If webview reloads before consuming, a 2nd webview-ready safely re-flushes the unconsumed recipe.
    await handler.handleMessage({ type: "webview-ready" });
    expect(
      postedToWebview.filter(
        (m) => (m as { type?: string; commandId?: string }).type === "load-recipe",
      ),
    ).toHaveLength(2);

    // Matching recipe-consumed ACK clears pendingApplyRecipe so future reloads never replay it.
    await handler.handleMessage({ type: "recipe-consumed", commandId: "recipe-1" });
    expect(pendingApplyRecipe).toBeNull();

    await handler.handleMessage({ type: "webview-ready" });
    expect(
      postedToWebview.filter(
        (m) => (m as { type?: string; commandId?: string }).type === "load-recipe",
      ),
    ).toHaveLength(2);

    // Verify store only fires non-queued onDispatched when deeplink actually executes (not during awaiting-hydration or restore-error).
    const mock = createStoreFixture();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    const dispatchedEvents: Array<{ sent: boolean; queued?: boolean; reason?: string }> = [];
    const incoming = cloneTheme(defaultTheme);
    incoming.name = "Shared Ocean";
    incoming.ui.background = "#0e1a24";

    const initial = store.applyDeeplinkTheme(incoming, {
      onDispatched: (res) => dispatchedEvents.push(res),
    });
    expect(initial).toEqual({ sent: false, queued: true, reason: "awaiting-hydration" });
    expect(dispatchedEvents).toHaveLength(0);

    // Restore failure keeps recipe queued (dispatched.queued === true -> NOT consumed).
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: false,
      requestId: mock.postedRestores[0],
      error: "storage offline",
    });
    expect(dispatchedEvents).toEqual([{ sent: false, queued: true, reason: "restore-error" }]);
    expect(mock.postedApplies).toHaveLength(0);

    // Once retry restore succeeds, deeplink executes full preview and fires non-queued onDispatched.
    store.retryPersistence();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: mock.postedRestores[1],
      draft: null,
    });
    expect(dispatchedEvents).toHaveLength(2);
    expect(dispatchedEvents[1]?.sent).toBe(true);
    expect(dispatchedEvents[1]?.queued).toBeUndefined();
    expect(mock.postedApplies).toHaveLength(1);
    store.dispose();

    // Verify WebviewShell tracks consumed commandIds above ErrorBoundary and posts recipe-consumed.
    const webviewShellSrc = readFileSync("src/extension/WebviewShell.tsx", "utf8");
    const extensionStudioSrc = readFileSync("src/extension/ExtensionStudio.tsx", "utf8");
    expect(webviewShellSrc).toContain("consumedRecipeCommandsRef");
    expect(webviewShellSrc).toContain("postRecipeConsumedToVsCode");
    expect(webviewShellSrc).toContain("onConsumeDeeplinkRecipe={handleConsumeDeeplinkRecipe}");
    expect(extensionStudioSrc).toContain("if (!dispatched.queued)");
    expect(extensionStudioSrc).toContain("markConsumed()");
  });
});
