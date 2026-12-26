import * as vscode from "vscode";
import {
  postCurrentThemeSnapshot,
  postInstalledThemeSnapshot,
  postInstalledThemes,
  resolveCurrentActiveHostTheme,
} from "../host/currentThemeSnapshot";
import { createEditorFontController, type EditorFontMemento } from "../host/editorFontController";
import { ExtensionState } from "../host/extensionState";
import { createWorkspaceThemeSyncController } from "../host/liveThemeSync";
import {
  resolvePanelColumnIntent,
  resolvePanelPreOpenLayoutActions,
  type ViewColumnIntent,
} from "../host/layout";
import type { StudioDraftStorage } from "../host/studioDraftStorage";
import { getDistFsPath, getWebviewHtml as loadWebviewHtml } from "../host/webviewPanel";
import type { HostToWebviewMessage } from "../protocol/messages";
import type { AppliedState, ApplyPayload } from "../protocol/stateGuards";
import { registerWebviewMessageController } from "./messageController";

type OpenPanelOptions = {
  immersive?: boolean;
  restore?: vscode.WebviewPanel;
  reconnect?: vscode.Tab[];
};

type ThemeApplyControllerLike = {
  applyLiveThemePayload: ApplyPayload;
  applyThemePayloadByMode: ApplyPayload;
  revertTheme: (silent?: boolean) => Promise<boolean | void>;
  hasAppliedState: () => boolean;
  getAppliedState?: () => AppliedState | null;
};

type CreatePanelControllerOptions = {
  state: ExtensionState;
  themeApplyController: ThemeApplyControllerLike;
  studioDraftStorage: StudioDraftStorage;
  /** Persists the pre-Huefy `editor.fontFamily` so Restore original survives reopen/restart. */
  getEditorFontStore?: () => EditorFontMemento | null | undefined;
};

const toVsCodeViewColumn = (intent: ViewColumnIntent) =>
  intent === "beside" ? vscode.ViewColumn.Beside : vscode.ViewColumn.One;

export const createPanelController = ({
  state,
  themeApplyController,
  studioDraftStorage,
  getEditorFontStore,
}: CreatePanelControllerOptions) => {
  // One controller per extension host so font writes stay serialized across panel instances.
  const editorFontController = createEditorFontController({ getStore: getEditorFontStore });
  type ActivePanelRegistration = {
    postToPanel: (message: HostToWebviewMessage) => Promise<boolean>;
    liveApplyQueue: ReturnType<typeof registerWebviewMessageController>["liveApplyQueue"];
  };
  const activePanels = new Set<ActivePanelRegistration>();
  let webviewMessageController: ReturnType<typeof registerWebviewMessageController> | null = null;

  const getDistUri = (extensionUri: vscode.Uri) =>
    vscode.Uri.file(getDistFsPath(extensionUri.fsPath));

  const getWebviewHtml = (webview: vscode.Webview, extensionUri: vscode.Uri) =>
    loadWebviewHtml({
      extensionFsPath: extensionUri.fsPath,
      cspSource: webview.cspSource,
      initialLocale: vscode.env.language,
      resolveAssetUri: (assetFsPath) =>
        webview.asWebviewUri(vscode.Uri.file(assetFsPath)).toString(),
    });

  const installPanelWatcher = (
    panel: vscode.WebviewPanel,
    panelId: number,
    context: vscode.ExtensionContext,
  ) => {
    state.clearPanelWatcher();

    const distUri = getDistUri(context.extensionUri);
    const pattern = new vscode.RelativePattern(vscode.Uri.file(distUri.fsPath), "**/*");
    const watcher = vscode.workspace.createFileSystemWatcher(pattern);

    const scheduleRefresh = () => {
      if (!state.panel || state.panel !== panel || state.panelId !== panelId) return;

      if (state.panelRefreshTimer) {
        clearTimeout(state.panelRefreshTimer);
      }

      state.panelRefreshTimer = setTimeout(async () => {
        if (!state.panel || state.panel !== panel || state.panelId !== panelId) return;
        if (state.readyPanelId === panelId) {
          state.readyPanelId = null;
        }
        panel.webview.html = await getWebviewHtml(panel.webview, context.extensionUri);
      }, 150);
    };

    state.panelWatchDisposables = [
      watcher,
      watcher.onDidChange(scheduleRefresh),
      watcher.onDidCreate(scheduleRefresh),
      watcher.onDidDelete(scheduleRefresh),
    ];
  };

  const prepareFocusLayout = async (immersive: boolean) => {
    const actions = resolvePanelPreOpenLayoutActions({ immersive });

    if (actions.closeAllEditors) {
      const closed = await vscode.commands.executeCommand("workbench.action.closeAllEditors");
      if (
        closed === false ||
        vscode.window.tabGroups?.all.some((group) =>
          group.tabs.some((tab) => tab.isDirty && !tab.isPinned),
        )
      )
        return false;
    }
    if (actions.joinAllGroups) {
      await vscode.commands.executeCommand("workbench.action.joinAllGroups");
    }
    if (actions.closePrimarySideBar) {
      await vscode.commands.executeCommand("workbench.action.closeSidebar");
    }
    if (actions.closeAuxiliaryBar) {
      await vscode.commands.executeCommand("workbench.action.closeAuxiliaryBar");
    }
    if (actions.closePanel) {
      await vscode.commands.executeCommand("workbench.action.closePanel");
    }
  };

  const flushPendingApplyRecipe = async () => {
    if (!state.panel || state.readyPanelId !== state.panelId || !state.pendingApplyRecipe) {
      return;
    }
    const { commandId, recipe } = state.pendingApplyRecipe;
    const message: HostToWebviewMessage = { type: "load-recipe", recipe, commandId };
    await state.panel.webview.postMessage(message);
  };

  const acknowledgePendingApplyRecipe = (commandId: string) => {
    if (state.pendingApplyRecipe?.commandId === commandId) {
      state.pendingApplyRecipe = null;
    }
  };

  const openPanel = async (context: vscode.ExtensionContext, options: OpenPanelOptions = {}) => {
    const immersive = Boolean(options.immersive);
    if (immersive && (await prepareFocusLayout(immersive)) === false) return;
    const editorColumn = vscode.window.activeTextEditor?.viewColumn;
    const hasEditor = editorColumn !== undefined;
    const preserveFocus = !immersive && hasEditor;
    const viewColumn = toVsCodeViewColumn(
      resolvePanelColumnIntent({
        hasActiveTextEditor: hasEditor,
        immersive,
      }),
    );

    if (state.panel) {
      // A late serializer may race an explicit Open or host restart recovery.
      if (options.restore && options.restore !== state.panel) options.restore.dispose();
      if (!immersive && state.panel.visible) return;
      const existingColumn = state.panel.viewColumn;
      const keepGroup =
        !immersive && existingColumn !== undefined && existingColumn !== editorColumn;
      state.panel.reveal(keepGroup ? existingColumn : viewColumn, preserveFocus);
      return;
    }

    const webviewOptions = {
      enableScripts: true,
      localResourceRoots: [getDistUri(context.extensionUri)],
    };
    const detached = options.reconnect ?? [];
    const target =
      detached.find((tab) => tab.isActive && tab.group.isActive) ??
      detached.find((tab) => tab.isActive) ??
      detached[0];
    const panel =
      options.restore ??
      vscode.window.createWebviewPanel(
        "huefy.panel",
        vscode.l10n.t("Huefy Live Apply"),
        {
          viewColumn: target?.group.viewColumn ?? viewColumn,
          preserveFocus: target ? !target.group.isActive : preserveFocus,
        },
        { ...webviewOptions, retainContextWhenHidden: true },
      );
    if (options.restore) panel.webview.options = webviewOptions;

    const panelId = state.nextPanelId();
    state.panel = panel;
    let isPanelDisposed = false;
    let heartbeat: NodeJS.Timeout | undefined;

    // Panel ID isolation: completions from a disposed or replaced panel never leak to a new panel.
    const postToPanel = async (message: HostToWebviewMessage): Promise<boolean> => {
      if (isPanelDisposed || state.panel !== panel || state.panelId !== panelId) {
        return false;
      }
      try {
        return await panel.webview.postMessage(message);
      } catch {
        return false;
      }
    };

    const signalReady = () => {
      if (panel.visible && state.readyPanelId === panelId) void postToPanel({ type: "host-alive" });
    };
    panel.onDidChangeViewState?.(signalReady);

    let activeColorWrites = 0;
    let suppressThemeEchoUntil = 0;
    let lastObservedColorTheme = vscode.workspace
      .getConfiguration("workbench")
      .get<string>("colorTheme");
    const withSelfColorWriteGuard = async <T>(operation: () => Promise<T>): Promise<T> => {
      activeColorWrites += 1;
      try {
        return await operation();
      } finally {
        activeColorWrites -= 1;
        suppressThemeEchoUntil = Date.now() + 400;
      }
    };

    const controller = registerWebviewMessageController({
      state,
      panel,
      panelId,
      postToPanel,
      // Studio sends the complete set of currently edited roles, not an incremental delta.
      applyLiveThemePayload: (payload) =>
        withSelfColorWriteGuard(() =>
          themeApplyController.applyLiveThemePayload(payload, { replaceColors: true }),
        ),
      applyThemePayloadByMode: (payload, options) =>
        options?.colorsOnly
          ? withSelfColorWriteGuard(() =>
              themeApplyController.applyThemePayloadByMode(payload, {
                ...options,
                replaceColors: true,
              }),
            )
          : themeApplyController.applyThemePayloadByMode(payload, {
              ...options,
              replaceColors: options?.colorsOnly,
            }),
      revertTheme: () => themeApplyController.revertTheme(true),
      postCurrentThemeSnapshot: (requestId) =>
        postCurrentThemeSnapshot(postToPanel, requestId, {
          getAppliedState: themeApplyController.getAppliedState,
        }),
      postInstalledThemes: (requestId) => postInstalledThemes(postToPanel, requestId),
      postInstalledThemeSnapshot: (themeId, requestId) =>
        postInstalledThemeSnapshot(postToPanel, themeId, requestId),
      postInstalledFonts: (requestId) =>
        editorFontController.postInstalledFonts(postToPanel, requestId),
      setEditorFont: (fontFamily, options) =>
        editorFontController.setEditorFont(fontFamily, options),
      studioDraftStorage,
      hasAppliedState: themeApplyController.hasAppliedState,
      flushPendingApplyRecipe: async () => {
        if (isPanelDisposed || state.panel !== panel || state.panelId !== panelId) return;
        await flushPendingApplyRecipe();
      },
      onWebviewReady: async () => {
        if (isPanelDisposed || state.panel !== panel || state.panelId !== panelId) return;
        state.readyPanelId = panelId;
        // An old webview can survive Restart Extension Host without a message receiver.
        signalReady();
        heartbeat ??= setInterval(signalReady, 1000);
        themeSync.notifyActiveThemeChanged();
        await flushPendingApplyRecipe();
      },
      acknowledgePendingApplyRecipe: (commandId: string) => {
        if (isPanelDisposed || state.panel !== panel || state.panelId !== panelId) return;
        acknowledgePendingApplyRecipe(commandId);
      },
      getActiveHostTheme: resolveCurrentActiveHostTheme,
    });
    webviewMessageController = controller;
    const panelRegistration: ActivePanelRegistration = {
      postToPanel,
      liveApplyQueue: controller.liveApplyQueue,
    };
    activePanels.add(panelRegistration);

    const themeSync = createWorkspaceThemeSyncController({
      postInstalledThemes: (syncSeq, isStale) =>
        postInstalledThemes(postToPanel, undefined, { syncSeq, isStale }),
      postCurrentThemeSnapshot: (syncSeq, isStale) =>
        postCurrentThemeSnapshot(postToPanel, undefined, {
          liveSync: true,
          syncSeq,
          isStale,
          getAppliedState: themeApplyController.getAppliedState,
        }),
      getActiveColorTheme: () =>
        vscode.workspace.getConfiguration("workbench").get<string>("colorTheme"),
    });
    const themeSyncDisposables: vscode.Disposable[] = [
      vscode.window.onDidChangeActiveColorTheme(() => {
        const currentTheme = vscode.workspace
          .getConfiguration("workbench")
          .get<string>("colorTheme");
        const themeChanged = currentTheme !== lastObservedColorTheme;
        lastObservedColorTheme = currentTheme;
        // Ignore self-triggered color-customization echoes during Huefy live writes
        // when workbench.colorTheme did not change.
        if (!themeChanged && (activeColorWrites > 0 || Date.now() < suppressThemeEchoUntil)) {
          return;
        }
        themeSync.notifyActiveThemeChanged();
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        const affectsColorTheme = event.affectsConfiguration("workbench.colorTheme");
        if (affectsColorTheme) {
          lastObservedColorTheme = vscode.workspace
            .getConfiguration("workbench")
            .get<string>("colorTheme");
        }
        themeSync.notifyConfigurationChanged(affectsColorTheme);
        if (event.affectsConfiguration("editor.fontFamily")) {
          void editorFontController.postInstalledFonts(postToPanel);
        }
      }),
      vscode.extensions.onDidChange(() => {
        themeSync.notifyExtensionsChanged();
      }),
    ];

    panel.onDidDispose(() => {
      clearInterval(heartbeat);
      isPanelDisposed = true;
      activePanels.delete(panelRegistration);
      themeSync.dispose();
      for (const disposable of themeSyncDisposables.splice(0)) {
        disposable.dispose();
      }
      controller.dispose();
      if (webviewMessageController === controller) {
        webviewMessageController = null;
      }
      if (state.panel === panel && state.panelId === panelId) {
        state.clearPanelWatcher();
        state.panel = null;
        if (state.readyPanelId === panelId) {
          state.readyPanelId = null;
        }
      }
    });

    try {
      panel.webview.html = await getWebviewHtml(panel.webview, context.extensionUri);
    } catch (error) {
      if (state.panel === panel) state.panel = null;
      panel.dispose();
      throw error;
    }
    installPanelWatcher(panel, panelId, context);
    if (detached.length && state.panel === panel) {
      // Only retire the tabs captured before creation, never a newly restored panel.
      const stale = detached.filter((tab) => tab.group.tabs.includes(tab));
      if (stale.length) {
        try {
          await vscode.window.tabGroups.close(stale, true);
        } catch (error) {
          console.warn("Huefy: could not close detached Studio tabs", error);
        }
      }
    }

    if (
      context.extensionMode !== vscode.ExtensionMode.Production &&
      process.env.HUEFY_AUTO_IMPORT_CURRENT_THEME === "1"
    ) {
      setTimeout(() => {
        void postCurrentThemeSnapshot(postToPanel, undefined, {
          getAppliedState: themeApplyController.getAppliedState,
        });
      }, 3200);
    }
  };

  const ensureFocusPanelOpen = (context: vscode.ExtensionContext, delaysMs: number[]) => {
    for (const delayMs of delaysMs) {
      setTimeout(() => {
        void (async () => {
          if (!state.panel) {
            await openPanel(context, { immersive: true });
            return;
          }

          if (state.readyPanelId === state.panelId) {
            state.readyPanelId = null;
          }
          state.panel.webview.html = await getWebviewHtml(
            state.panel.webview,
            context.extensionUri,
          );
          state.panel.reveal(vscode.ViewColumn.One, false);
        })();
      }, delayMs);
    }
  };

  const notifyHostReverted = async (reverted = true) => {
    const message: HostToWebviewMessage = {
      type: "host-reverted",
      reverted,
      revertedAt: Date.now(),
    };
    const deliveries: Array<Promise<unknown>> = [];
    for (const entry of activePanels) {
      deliveries.push(entry.postToPanel(message));
    }
    if (deliveries.length === 0 && state.panel) {
      deliveries.push(Promise.resolve(state.panel.webview.postMessage(message)).catch(() => false));
    }
    await Promise.all(deliveries);
  };

  const revertAppliedTheme = async (silent = false): Promise<boolean> => {
    const queues = Array.from(activePanels, (entry) => entry.liveApplyQueue).filter(
      (queue) => !queue.isDisposed(),
    );
    for (const queue of queues) {
      queue.clearPending();
    }

    const executeRevert = async (): Promise<boolean> => {
      const result = await themeApplyController.revertTheme(silent);
      for (const queue of queues) {
        queue.clearPending();
      }
      const reverted = result !== false;
      if (!themeApplyController.hasAppliedState()) {
        await notifyHostReverted(reverted);
      }
      for (const queue of queues) {
        queue.clearPending();
      }
      return reverted;
    };

    const runSerialized = (index: number): Promise<boolean> => {
      const queue = queues[index];
      if (!queue || queue.isDisposed()) {
        return index + 1 < queues.length ? runSerialized(index + 1) : executeRevert();
      }
      return queue.runExclusive(() => runSerialized(index + 1));
    };

    return runSerialized(0);
  };

  return {
    ensureFocusPanelOpen,
    flushPendingApplyRecipe,
    getLiveApplyQueue: () => webviewMessageController?.liveApplyQueue ?? null,
    notifyHostReverted,
    openPanel,
    revertAppliedTheme,
  };
};
