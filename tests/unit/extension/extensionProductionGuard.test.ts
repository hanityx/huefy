import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const vscodeMocks = vi.hoisted(() => {
  const registeredCommands = new Map<string, (...args: unknown[]) => unknown>();
  const postedWebviewMessages: unknown[] = [];
  const createWebviewPanel = vi.fn(() => {
    const disposeListeners: Array<() => void> = [];
    const messageListeners: Array<(msg: unknown) => void> = [];
    return {
      webview: {
        html: "",
        cspSource: "vscode-webview:",
        asWebviewUri: (uri: { fsPath: string }) => ({
          toString: () => `vscode-resource://${uri.fsPath}`,
        }),
        postMessage: vi.fn(async (msg: unknown) => {
          postedWebviewMessages.push(msg);
          return true;
        }),
        onDidReceiveMessage: (cb: (msg: unknown) => void) => {
          messageListeners.push(cb);
          return { dispose: vi.fn() };
        },
      },
      reveal: vi.fn(),
      dispose: vi.fn(),
      onDidDispose: (cb: () => void) => {
        disposeListeners.push(cb);
        return { dispose: vi.fn() };
      },
    };
  });
  const createFileSystemWatcher = vi.fn(() => ({
    onDidChange: vi.fn(() => ({ dispose: vi.fn() })),
    onDidCreate: vi.fn(() => ({ dispose: vi.fn() })),
    onDidDelete: vi.fn(() => ({ dispose: vi.fn() })),
    dispose: vi.fn(),
  }));

  return {
    registeredCommands,
    tabGroups: {
      all: [] as Array<{ tabs: unknown[] }>,
      close: vi.fn(async () => true),
      onDidChangeTabs: () => ({ dispose: vi.fn() }),
    },
    postedWebviewMessages,
    createWebviewPanel,
    createFileSystemWatcher,
    executeCommand: vi.fn<() => Promise<unknown>>(async () => undefined),
    registerUriHandler: vi.fn(() => ({ dispose: vi.fn() })),
    setStatusBarMessage: vi.fn(() => ({ dispose: vi.fn() })),
    showInformationMessage: vi.fn(async () => undefined),
    showErrorMessage: vi.fn(async () => undefined),
    onDidChangeActiveColorTheme: vi.fn(() => ({ dispose: vi.fn() })),
    onDidChangeActiveTextEditor: vi.fn<(listener: () => void) => vscode.Disposable>(() => ({
      dispose: vi.fn(),
    })),
    onDidChangeConfiguration: vi.fn(() => ({ dispose: vi.fn() })),
    onDidChangeExtensions: vi.fn(() => ({ dispose: vi.fn() })),
  };
});

vi.mock("vscode", () => ({
  TabInputWebview: class {
    constructor(readonly viewType: string) {}
  },
  ExtensionMode: {
    Production: 1,
    Development: 2,
    Test: 3,
  },
  ViewColumn: {
    One: 1,
    Beside: -2,
  },
  Uri: {
    file: (fsPath: string) => ({ fsPath, toString: () => `file://${fsPath}` }),
    joinPath: (base: { fsPath: string }, ...parts: string[]) => {
      const fsPath = [base.fsPath, ...parts].join("/");
      return { fsPath, toString: () => `file://${fsPath}` };
    },
  },
  RelativePattern: class RelativePattern {
    base: unknown;
    pattern: string;
    constructor(base: unknown, pattern: string) {
      this.base = base;
      this.pattern = pattern;
    }
  },
  env: {
    language: "en",
    clipboard: { writeText: vi.fn(async () => undefined) },
  },
  l10n: {
    t: (message: string, ...args: unknown[]) =>
      message.replace(/\{(\d+)\}/g, (_match, index: string) => String(args[Number(index)] ?? "")),
  },
  commands: {
    registerCommand: vi.fn((name: string, cb: (...args: unknown[]) => unknown) => {
      vscodeMocks.registeredCommands.set(name, cb);
      return { dispose: vi.fn() };
    }),
    executeCommand: vscodeMocks.executeCommand,
  },
  window: {
    tabGroups: vscodeMocks.tabGroups,
    activeTextEditor: undefined,
    onDidChangeActiveTextEditor: vscodeMocks.onDidChangeActiveTextEditor,
    createWebviewPanel: vscodeMocks.createWebviewPanel,
    registerUriHandler: vscodeMocks.registerUriHandler,
    setStatusBarMessage: vscodeMocks.setStatusBarMessage,
    showInformationMessage: vscodeMocks.showInformationMessage,
    showErrorMessage: vscodeMocks.showErrorMessage,
    onDidChangeActiveColorTheme: vscodeMocks.onDidChangeActiveColorTheme,
  },
  workspace: {
    createFileSystemWatcher: vscodeMocks.createFileSystemWatcher,
    onDidChangeConfiguration: vscodeMocks.onDidChangeConfiguration,
    getConfiguration: vi.fn(() => ({
      get: vi.fn(() => "Default Dark Modern"),
      inspect: vi.fn(() => undefined),
      update: vi.fn(async () => undefined),
    })),
  },
  extensions: {
    all: [],
    onDidChange: vscodeMocks.onDidChangeExtensions,
  },
}));

vi.mock("../../../extensions/vscode/src/host/webviewPanel", () => ({
  getDistFsPath: (extPath: string) => `${extPath}/dist`,
  getWebviewHtml: vi.fn(async () => "<!doctype html><html><body>stub</body></html>"),
}));

import * as vscode from "vscode";
import { activate, deactivate } from "../../../extensions/vscode/src/extension";
import { ExtensionState } from "../../../extensions/vscode/src/host/extensionState";
import { createStudioDraftStorage } from "../../../extensions/vscode/src/host/studioDraftStorage";
import { createPanelController } from "../../../extensions/vscode/src/controllers/panelController";

const QA_ENV_KEYS = [
  "HUEFY_AUTO_OPEN_FOCUS_PANEL",
  "HUEFY_AUTO_APPLY_PREVIEW_TYPOGRAPHY",
  "HUEFY_AUTO_APPLY_QA_FULL_THEME",
  "HUEFY_AUTO_REVERT_APPLIED_THEME",
  "HUEFY_AUTO_IMPORT_CURRENT_THEME",
] as const;

const makeExtensionContext = (extensionMode: vscode.ExtensionMode): vscode.ExtensionContext =>
  ({
    extensionMode,
    extensionUri: vscode.Uri.file("/tmp/huefy-ext-test"),
    globalStorageUri: vscode.Uri.file("/tmp/huefy-ext-storage"),
    subscriptions: [],
    globalState: {
      get: vi.fn(() => undefined),
      update: vi.fn(async () => undefined),
    },
  }) as unknown as vscode.ExtensionContext;

describe("VS Code extension production QA guard", () => {
  const savedEnv: Partial<Record<(typeof QA_ENV_KEYS)[number], string | undefined>> = {};

  beforeEach(() => {
    vi.useFakeTimers();
    vscodeMocks.registeredCommands.clear();
    vscodeMocks.tabGroups.all = [];
    vscodeMocks.tabGroups.close.mockClear();
    vscodeMocks.postedWebviewMessages.length = 0;
    vscodeMocks.createWebviewPanel.mockClear();
    vscodeMocks.onDidChangeActiveTextEditor.mockClear();
    vscodeMocks.executeCommand.mockClear();
    for (const key of QA_ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    vscode.window.activeTextEditor = undefined;
    deactivate();
    vi.useRealTimers();
    for (const key of QA_ENV_KEYS) {
      const prev = savedEnv[key];
      if (prev === undefined) delete process.env[key];
      else process.env[key] = prev;
    }
  });

  it("gates QA commands, test handles, and auto-QA env vars out of ExtensionMode.Production", async () => {
    process.env.HUEFY_AUTO_OPEN_FOCUS_PANEL = "1";
    process.env.HUEFY_AUTO_APPLY_PREVIEW_TYPOGRAPHY = "1";
    process.env.HUEFY_AUTO_APPLY_QA_FULL_THEME = "1";
    process.env.HUEFY_AUTO_REVERT_APPLIED_THEME = "1";

    const api = activate(makeExtensionContext(vscode.ExtensionMode.Production));

    expect(api).toBeUndefined();
    expect(Array.from(vscodeMocks.registeredCommands.keys()).sort()).toEqual([
      "huefy.openFocusPanel",
      "huefy.openPanel",
      "huefy.revertAppliedTheme",
    ]);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(vscodeMocks.createWebviewPanel).not.toHaveBeenCalled();
    expect(vscodeMocks.executeCommand).not.toHaveBeenCalled();
  });

  it("opens beside the first editor only once, preserving focus and workbench layout", async () => {
    const context = makeExtensionContext(vscode.ExtensionMode.Production);
    const storage = new Map<string, unknown>();
    context.globalState.get = <T>(key: string, fallback?: T) => (storage.get(key) ?? fallback) as T;
    context.globalState.update = async (key, value) => {
      storage.set(key, value);
    };
    activate(context);
    await vi.runAllTimersAsync();
    expect(vscodeMocks.createWebviewPanel).not.toHaveBeenCalled();

    vscode.window.activeTextEditor = { viewColumn: vscode.ViewColumn.One } as vscode.TextEditor;
    const onChange = vscodeMocks.onDidChangeActiveTextEditor.mock.calls[0][0];
    onChange();
    onChange();
    await vi.runAllTimersAsync();
    expect(vscodeMocks.createWebviewPanel).toHaveBeenCalledExactlyOnceWith(
      "huefy.panel",
      "Huefy Live Apply",
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      expect.any(Object),
    );
    expect(vscodeMocks.executeCommand).not.toHaveBeenCalled();

    deactivate();
    activate(context);
    await vi.runAllTimersAsync();
    expect(vscodeMocks.createWebviewPanel).toHaveBeenCalledTimes(1);
  });

  it("reconnects the visible Studio even when a hidden detached tab appears first", async () => {
    const tabs = [false, true].map((isActive, index) => {
      const group = { viewColumn: index + 1, isActive, tabs: [] as unknown[] };
      const tab = { isActive, group, input: new vscode.TabInputWebview("huefy.panel") };
      group.tabs.push(tab);
      return tab;
    });
    vscodeMocks.tabGroups.all = tabs.map((tab) => tab.group);
    activate(makeExtensionContext(vscode.ExtensionMode.Production));
    await vi.runAllTimersAsync();
    expect(vscodeMocks.createWebviewPanel).toHaveBeenCalledExactlyOnceWith(
      "huefy.panel",
      "Huefy Live Apply",
      { viewColumn: 2, preserveFocus: false },
      expect.any(Object),
    );
    expect(vscodeMocks.tabGroups.close).toHaveBeenCalledWith(tabs, true);
  });

  it("does not mark Studio opened when the user cancels Focus", async () => {
    const context = makeExtensionContext(vscode.ExtensionMode.Production);
    activate(context);
    vscodeMocks.executeCommand.mockResolvedValueOnce(false);
    await vscodeMocks.registeredCommands.get("huefy.openFocusPanel")?.();
    expect(vscodeMocks.createWebviewPanel).not.toHaveBeenCalled();
    expect(context.globalState.update).not.toHaveBeenCalledWith("huefy.studioOpened", true);
  });

  it("lets an explicit panel command take precedence over first-run opening", async () => {
    vscode.window.activeTextEditor = { viewColumn: vscode.ViewColumn.One } as vscode.TextEditor;
    activate(makeExtensionContext(vscode.ExtensionMode.Production));
    await vscodeMocks.registeredCommands.get("huefy.openPanel")?.();
    await vi.runAllTimersAsync();
    expect(vscodeMocks.createWebviewPanel).toHaveBeenCalledTimes(1);
    expect(vscodeMocks.createWebviewPanel.mock.results[0].value.reveal).not.toHaveBeenCalled();
    expect(vscodeMocks.executeCommand).not.toHaveBeenCalled();
  });

  it("allows QA commands, test handles, and auto-open env var in ExtensionMode.Test", async () => {
    process.env.HUEFY_AUTO_OPEN_FOCUS_PANEL = "1";

    const api = activate(makeExtensionContext(vscode.ExtensionMode.Test));

    expect(api).toBeDefined();
    expect(Array.from(vscodeMocks.registeredCommands.keys()).sort()).toEqual([
      "huefy.applyPreviewTypography",
      "huefy.applyQaFullTheme",
      "huefy.openFocusPanel",
      "huefy.openPanel",
      "huefy.revertAppliedTheme",
    ]);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(vscodeMocks.createWebviewPanel).toHaveBeenCalledTimes(1);
  });

  it("gates HUEFY_AUTO_IMPORT_CURRENT_THEME out of ExtensionMode.Production in panelController", async () => {
    process.env.HUEFY_AUTO_IMPORT_CURRENT_THEME = "1";

    const createHarness = () => {
      const state = new ExtensionState();
      const studioDraftStorage = createStudioDraftStorage({
        getStore: () => null,
        getMirrorDir: () => null,
      });
      return createPanelController({
        state,
        studioDraftStorage,
        themeApplyController: {
          applyLiveThemePayload: vi.fn(async () => undefined),
          applyThemePayloadByMode: vi.fn(async () => undefined),
          revertTheme: vi.fn(async () => undefined),
          hasAppliedState: () => false,
        },
      });
    };

    const prodController = createHarness();
    await prodController.openPanel(makeExtensionContext(vscode.ExtensionMode.Production));
    await vi.advanceTimersByTimeAsync(4_000);
    expect(vscodeMocks.postedWebviewMessages).toHaveLength(0);

    const testController = createHarness();
    await testController.openPanel(makeExtensionContext(vscode.ExtensionMode.Test));
    await vi.advanceTimersByTimeAsync(4_000);
    expect(
      vscodeMocks.postedWebviewMessages.some(
        (msg) => (msg as { type?: string })?.type === "current-theme-snapshot",
      ),
    ).toBe(true);
  });
});
