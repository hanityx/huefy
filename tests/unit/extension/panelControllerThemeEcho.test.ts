import { afterEach, describe, expect, it, vi } from "vitest";
import { ExtensionState } from "../../../extensions/vscode/src/host/extensionState";
import { createStudioDraftStorage } from "../../../extensions/vscode/src/host/studioDraftStorage";

const vscodeMocks = vi.hoisted(() => {
  let activeTheme = "Tokyo Night";
  let receiveHandler: ((msg: unknown) => void) | null = null;
  let themeChangeHandler: (() => void) | null = null;
  const postedMessages: unknown[] = [];
  const noopDisp = () => ({ dispose: vi.fn() });
  return {
    postedMessages,
    getActiveTheme: () => activeTheme,
    setActiveTheme: (theme: string) => {
      activeTheme = theme;
    },
    emitFromWebview: (msg: unknown) => receiveHandler?.(msg),
    emitActiveColorThemeChange: () => themeChangeHandler?.(),
    reset: () => {
      activeTheme = "Tokyo Night";
      receiveHandler = null;
      themeChangeHandler = null;
      postedMessages.length = 0;
    },
    onDidChangeActiveColorTheme: vi.fn((h: () => void) => {
      themeChangeHandler = h;
      return noopDisp();
    }),
    createWebviewPanel: vi.fn(() => ({
      visible: true,
      webview: {
        cspSource: "vscode-webview://test",
        html: "",
        asWebviewUri: (uri: { fsPath: string }) => uri.fsPath,
        postMessage: vi.fn(async (msg: unknown) => {
          postedMessages.push(msg);
          return true;
        }),
        onDidReceiveMessage: (h: (msg: unknown) => void) => {
          receiveHandler = h;
          return noopDisp();
        },
      },
      reveal: vi.fn(),
      onDidDispose: vi.fn(noopDisp),
    })),
  };
});

vi.mock("vscode", () => {
  const noopDisp = () => ({ dispose: vi.fn() });
  return {
    ViewColumn: { One: 1, Beside: 2 },
    Uri: { file: (fsPath: string) => ({ fsPath, toString: () => `file://${fsPath}` }) },
    RelativePattern: class {
      constructor(
        public base: unknown,
        public pattern: string,
      ) {}
    },
    ExtensionMode: { Production: 1 },
    env: { language: "en", clipboard: { writeText: vi.fn(async () => undefined) } },
    l10n: { t: (m: string) => m },
    workspace: {
      createFileSystemWatcher: vi.fn(() => ({
        onDidChange: noopDisp,
        onDidCreate: noopDisp,
        onDidDelete: noopDisp,
        dispose: vi.fn(),
      })),
      getConfiguration: vi.fn((section?: string) => ({
        get: vi.fn((key: string) =>
          section === "workbench" && key === "colorTheme"
            ? vscodeMocks.getActiveTheme()
            : undefined,
        ),
      })),
      onDidChangeConfiguration: vi.fn(noopDisp),
    },
    window: {
      createWebviewPanel: vscodeMocks.createWebviewPanel,
      onDidChangeActiveColorTheme: vscodeMocks.onDidChangeActiveColorTheme,
      showWarningMessage: vi.fn(async () => undefined),
      showErrorMessage: vi.fn(async () => undefined),
    },
    extensions: { all: [], onDidChange: vi.fn(noopDisp) },
  };
});

vi.mock("../../../extensions/vscode/src/host/webviewPanel", () => ({
  getDistFsPath: () => "/mock/dist",
  getWebviewHtml: () => "<!doctype html><html></html>",
}));

import { createPanelController } from "../../../extensions/vscode/src/controllers/panelController";

const COLOR_PAYLOAD = { "workbench.colorCustomizations": { "editor.background": "#123456" } };
const liveSyncSnapshots = () =>
  vscodeMocks.postedMessages.filter(
    (m) =>
      typeof m === "object" &&
      m !== null &&
      (m as { type?: unknown }).type === "current-theme-snapshot" &&
      (m as { liveSync?: unknown }).liveSync === true,
  );
const makeGate = () => {
  let release!: () => void;
  return {
    promise: new Promise<void>((r) => {
      release = r;
    }),
    release,
  };
};
const openTestPanel = async (overrides: {
  applyLiveThemePayload?: () => Promise<void>;
  applyThemePayloadByMode?: () => Promise<void>;
}) => {
  const controller = createPanelController({
    state: new ExtensionState(),
    studioDraftStorage: createStudioDraftStorage({
      getStore: () => null,
      getMirrorDir: () => null,
    }),
    themeApplyController: {
      applyLiveThemePayload: overrides.applyLiveThemePayload ?? (async () => undefined),
      applyThemePayloadByMode: overrides.applyThemePayloadByMode ?? (async () => undefined),
      revertTheme: async () => true,
      hasAppliedState: () => true,
    },
  });
  await controller.openPanel({ extensionUri: { fsPath: "/mock/ext" }, extensionMode: 1 } as never);
  return controller;
};

afterEach(() => {
  vi.useRealTimers();
  vscodeMocks.reset();
});

describe("panelController self-write theme-echo suppression", () => {
  it("suppresses same-theme echoes in flight and during 400ms cooldown, resumes after cooldown, and lets real theme changes bypass", async () => {
    vi.useFakeTimers();
    let gate = makeGate();
    const panelController = await openTestPanel({ applyLiveThemePayload: () => gate.promise });
    const liveQueue = panelController.getLiveApplyQueue()!;

    // 1. In-flight live write (activeColorWrites > 0) suppresses same-theme echo.
    liveQueue.enqueue({ payload: COLOR_PAYLOAD, requestId: "live-1", colorsOnly: true });
    await Promise.resolve();
    vscodeMocks.emitActiveColorThemeChange();
    await vi.advanceTimersByTimeAsync(500);
    expect(liveSyncSnapshots()).toHaveLength(0);

    // 2. Post-write cooldown (< 400ms) suppresses same-theme echo.
    gate.release();
    await liveQueue.waitForIdle();
    await vi.advanceTimersByTimeAsync(200);
    vscodeMocks.emitActiveColorThemeChange();
    await vi.advanceTimersByTimeAsync(150);
    expect(liveSyncSnapshots()).toHaveLength(0);

    // 3. Post-cooldown (>= 400ms) resumes liveSync handling.
    await vi.advanceTimersByTimeAsync(50);
    vscodeMocks.emitActiveColorThemeChange();
    await vi.advanceTimersByTimeAsync(150);
    expect(liveSyncSnapshots()).toHaveLength(1);

    // 4. Real theme change (themeChanged === true) during in-flight write bypasses immediately.
    gate = makeGate();
    liveQueue.enqueue({ payload: COLOR_PAYLOAD, requestId: "live-2", colorsOnly: true });
    await Promise.resolve();
    vscodeMocks.setActiveTheme("Dracula");
    vscodeMocks.emitActiveColorThemeChange();
    await vi.advanceTimersByTimeAsync(150);
    expect(liveSyncSnapshots()).toHaveLength(2);
    gate.release();
    await liveQueue.waitForIdle();
  });

  it("suppresses same-theme echoes during applyThemePayloadByMode(..., { colorsOnly: true }) and its cooldown", async () => {
    vi.useFakeTimers();
    const gate = makeGate();
    await openTestPanel({ applyThemePayloadByMode: () => gate.promise });

    vscodeMocks.emitFromWebview({
      type: "apply-theme",
      live: false,
      colorsOnly: true,
      requestId: "apply-1",
      payload: COLOR_PAYLOAD,
    });
    await Promise.resolve();
    vscodeMocks.emitActiveColorThemeChange();
    await vi.advanceTimersByTimeAsync(150);
    expect(liveSyncSnapshots()).toHaveLength(0);

    gate.release();
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(200);
    vscodeMocks.emitActiveColorThemeChange();
    await vi.advanceTimersByTimeAsync(150);
    expect(liveSyncSnapshots()).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(50);
    vscodeMocks.emitActiveColorThemeChange();
    await vi.advanceTimersByTimeAsync(150);
    expect(liveSyncSnapshots()).toHaveLength(1);
  });
});
