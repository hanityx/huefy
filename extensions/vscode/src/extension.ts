import * as vscode from "vscode";
import { ExtensionState } from "./host/extensionState";
import { createStudioDraftStorage } from "./host/studioDraftStorage";
import { createThemeApplyController } from "./controllers/applyController";
import { handleApplyDeeplink } from "./controllers/deeplinkController";
import { createPanelController } from "./controllers/panelController";

// VS Code extension host composition root. This only wires local VS Code side effects;
// Huefy's backend API boundary lives outside the extension host.
const AUTO_OPEN_FOCUS_PANEL_ENV = "HUEFY_AUTO_OPEN_FOCUS_PANEL";
const AUTO_APPLY_PREVIEW_TYPOGRAPHY_ENV = "HUEFY_AUTO_APPLY_PREVIEW_TYPOGRAPHY";
const AUTO_APPLY_QA_FULL_THEME_ENV = "HUEFY_AUTO_APPLY_QA_FULL_THEME";
const AUTO_REVERT_APPLIED_THEME_ENV = "HUEFY_AUTO_REVERT_APPLIED_THEME";
const STUDIO_OPENED_KEY = "huefy.studioOpened";

const state = new ExtensionState();
const studioDraftStorage = createStudioDraftStorage({
  getStore: () => state.context?.globalState ?? null,
  getMirrorDir: () => state.context?.globalStorageUri?.fsPath ?? null,
});
const themeApplyController = createThemeApplyController(state);
const panelController = createPanelController({
  state,
  themeApplyController,
  studioDraftStorage,
  getEditorFontStore: () => state.context?.globalState ?? null,
});

const shouldRegisterQaCommands = (context: vscode.ExtensionContext) =>
  context.extensionMode !== vscode.ExtensionMode.Production;

const installRuntimeWatcher = (context: vscode.ExtensionContext) => {
  state.clearRuntimeWatcher();

  if (context.extensionMode !== vscode.ExtensionMode.Development) {
    return;
  }

  const outUri = vscode.Uri.joinPath(context.extensionUri, "out");
  const pattern = new vscode.RelativePattern(vscode.Uri.file(outUri.fsPath), "**/*.js");
  const watcher = vscode.workspace.createFileSystemWatcher(pattern);

  const scheduleReload = () => {
    if (state.runtimeReloadTriggered) return;

    if (state.runtimeReloadTimer) {
      clearTimeout(state.runtimeReloadTimer);
    }

    state.runtimeReloadTimer = setTimeout(async () => {
      state.runtimeReloadTriggered = true;
      await vscode.commands.executeCommand("workbench.action.reloadWindow");
    }, 220);
  };

  state.runtimeWatchDisposables = [
    watcher,
    watcher.onDidChange(scheduleReload),
    watcher.onDidCreate(scheduleReload),
  ];
};

export function activate(context: vscode.ExtensionContext) {
  state.attach(context);
  installRuntimeWatcher(context);

  const needsWelcome = () =>
    context.extensionMode === vscode.ExtensionMode.Production &&
    !context.globalState.get<boolean>(STUDIO_OPENED_KEY);
  let pendingWelcome: vscode.Disposable | undefined;
  const groups = vscode.window.tabGroups;
  const detachedTabs = () => {
    if (state.panel || !groups || typeof vscode.TabInputWebview !== "function") return [];
    return groups.all
      .flatMap((group) => group.tabs)
      .filter(
        (tab) =>
          tab.input instanceof vscode.TabInputWebview &&
          ["huefy.panel", "mainThreadWebview-huefy.panel"].includes(tab.input.viewType),
      );
  };
  const openStudio = async (immersive = false) => {
    pendingWelcome?.dispose();
    pendingWelcome = undefined;
    await panelController.openPanel(context, {
      immersive,
      reconnect: immersive ? undefined : detachedTabs(),
    });
    if (state.panel && needsWelcome()) {
      await context.globalState.update(STUDIO_OPENED_KEY, true);
    }
  };

  if (typeof vscode.window.registerWebviewPanelSerializer === "function") {
    context.subscriptions.push(
      vscode.window.registerWebviewPanelSerializer("huefy.panel", {
        deserializeWebviewPanel: async (webviewPanel) => {
          pendingWelcome?.dispose();
          pendingWelcome = undefined;
          await panelController.openPanel(context, { restore: webviewPanel });
        },
      }),
    );
  }

  // Restart Extension Host can leave a visible tab without a controller. Normal
  // window restoration is handled by the serializer; only reconnect a stale owner.
  if (groups && typeof vscode.TabInputWebview === "function") {
    const reconnect = () => {
      const tabs = detachedTabs();
      if (tabs.some((tab) => tab.isActive))
        void panelController.openPanel(context, { reconnect: tabs }).catch(console.error);
    };
    const startup = setTimeout(reconnect, 0);
    context.subscriptions.push(
      { dispose: () => clearTimeout(startup) },
      groups.onDidChangeTabs(({ changed }) => {
        if (changed.some((tab) => tab.isActive && tab.input instanceof vscode.TabInputWebview))
          reconnect();
      }),
    );
  }

  context.subscriptions.push(
    vscode.window.registerUriHandler({
      handleUri: (uri) => {
        void handleApplyDeeplink({
          context,
          state,
          uri,
          openPanel: () => openStudio(),
          flushPendingApplyRecipe: panelController.flushPendingApplyRecipe,
          applyThemePayloadByMode: themeApplyController.applyThemePayloadByMode,
          getLiveApplyQueue: panelController.getLiveApplyQueue,
        });
      },
    }),
  );

  themeApplyController.restoreAppliedState(context);

  context.subscriptions.push(
    vscode.commands.registerCommand("huefy.openPanel", () => openStudio()),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("huefy.openFocusPanel", () => openStudio(true)),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("huefy.revertAppliedTheme", () =>
      panelController.revertAppliedTheme(),
    ),
  );

  if (needsWelcome()) {
    // Wait for actual code, not the Welcome page or an empty workbench.
    const showBesideEditor = () => {
      if (!pendingWelcome || !vscode.window.activeTextEditor?.viewColumn) return;
      if (!needsWelcome()) {
        pendingWelcome.dispose();
        pendingWelcome = undefined;
        return;
      }
      void openStudio().catch((error) => console.error("Huefy: could not open Live Studio", error));
    };
    // Let VS Code finish restoring the active editor before splitting its group.
    const startup = setTimeout(showBesideEditor, 500);
    pendingWelcome = vscode.window.onDidChangeActiveTextEditor(showBesideEditor);
    context.subscriptions.push(pendingWelcome, { dispose: () => clearTimeout(startup) });
  }

  if (shouldRegisterQaCommands(context)) {
    context.subscriptions.push(
      vscode.commands.registerCommand("huefy.applyPreviewTypography", async () => {
        try {
          const { QA_TYPOGRAPHY_PAYLOAD } = await import("./test/fixtures/qaFixtures.js");
          await themeApplyController.applyThemePayload(QA_TYPOGRAPHY_PAYLOAD);
          vscode.window.showInformationMessage(vscode.l10n.t("Huefy typography applied."));
        } catch (error) {
          vscode.window.showErrorMessage(
            vscode.l10n.t("Huefy typography apply failed: {0}", String(error)),
          );
        }
      }),
    );

    context.subscriptions.push(
      vscode.commands.registerCommand("huefy.applyQaFullTheme", async () => {
        try {
          const { QA_FULL_THEME_PAYLOAD } = await import("./test/fixtures/qaFixtures.js");
          await themeApplyController.applyThemePayload(QA_FULL_THEME_PAYLOAD);
          vscode.window.showInformationMessage("Huefy QA full theme applied.");
        } catch (error) {
          vscode.window.showErrorMessage(`Huefy QA theme apply failed: ${String(error)}`);
        }
      }),
    );
  }

  if (shouldRegisterQaCommands(context) && process.env[AUTO_OPEN_FOCUS_PANEL_ENV] === "1") {
    panelController.ensureFocusPanelOpen(context, [1800, 4200, 7000]);
  }

  if (shouldRegisterQaCommands(context) && process.env[AUTO_APPLY_PREVIEW_TYPOGRAPHY_ENV] === "1") {
    setTimeout(() => {
      void import("./test/fixtures/qaFixtures.js")
        .then(({ QA_TYPOGRAPHY_PAYLOAD }) =>
          themeApplyController.applyThemePayload(QA_TYPOGRAPHY_PAYLOAD),
        )
        .catch((error) => {
          vscode.window.showErrorMessage(
            vscode.l10n.t("Huefy typography apply failed: {0}", String(error)),
          );
        });
    }, 1200);
  }

  if (shouldRegisterQaCommands(context) && process.env[AUTO_APPLY_QA_FULL_THEME_ENV] === "1") {
    setTimeout(() => {
      void import("./test/fixtures/qaFixtures.js")
        .then(({ QA_FULL_THEME_PAYLOAD }) =>
          themeApplyController.applyThemePayload(QA_FULL_THEME_PAYLOAD),
        )
        .catch((error) => {
          vscode.window.showErrorMessage(`Huefy QA theme apply failed: ${String(error)}`);
        });
    }, 1200);
  }

  if (shouldRegisterQaCommands(context) && process.env[AUTO_REVERT_APPLIED_THEME_ENV] === "1") {
    setTimeout(() => {
      void panelController.revertAppliedTheme().catch((error) => {
        vscode.window.showErrorMessage(`Huefy QA revert failed: ${String(error)}`);
      });
    }, 1200);
  }

  if (shouldRegisterQaCommands(context)) {
    return {
      state,
      themeApplyController,
      studioDraftStorage,
      panelController,
    };
  }

  return undefined;
}

export function deactivate() {
  panelController.getLiveApplyQueue()?.dispose();
  state.dispose();
}
