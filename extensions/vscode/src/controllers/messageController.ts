import * as vscode from "vscode";
import type { ExtensionState } from "../host/extensionState";
import type { StudioDraftStorage } from "../host/studioDraftStorage";
import {
  createWebviewMessageHandler,
  type ApplyModeOptions,
  type QueuedLiveApplyItem,
} from "../protocol/messageHandler";
import type { ThemePayload } from "../protocol/stateGuards";

export type { QueuedLiveApplyItem };

type RegisterWebviewMessageControllerOptions = {
  state: ExtensionState;
  panel: vscode.WebviewPanel;
  panelId: number;
  postToPanel: (message: unknown) => Promise<boolean>;
  applyLiveThemePayload: (payload: ThemePayload) => Promise<void>;
  applyThemePayloadByMode: (payload: ThemePayload, options?: ApplyModeOptions) => Promise<void>;
  revertTheme: () => Promise<boolean | void>;
  postCurrentThemeSnapshot: (requestId?: string) => Promise<void>;
  postInstalledThemes: (requestId?: string) => Promise<void>;
  postInstalledThemeSnapshot: (themeId: string, requestId?: string) => Promise<void>;
  postInstalledFonts?: (requestId?: string) => Promise<void>;
  setEditorFont?: (
    fontFamily: string,
    options?: { restoreRaw?: boolean },
  ) => Promise<{
    activeFontFamily: string;
    rawFontFamily: string;
    hasExplicitSetting: boolean;
    hasWorkspaceOverride?: boolean;
    canRestoreOriginal?: boolean;
  }>;
  studioDraftStorage: StudioDraftStorage;
  hasAppliedState: () => boolean;
  flushPendingApplyRecipe: () => Promise<void>;
  onWebviewReady?: () => Promise<void>;
  acknowledgePendingApplyRecipe?: (commandId: string) => void;
  getActiveHostTheme?: () => { id?: string; label?: string };
};

export const registerWebviewMessageController = ({
  state,
  panel,
  panelId,
  postToPanel,
  applyLiveThemePayload,
  applyThemePayloadByMode,
  revertTheme,
  postCurrentThemeSnapshot,
  postInstalledThemes,
  postInstalledThemeSnapshot,
  postInstalledFonts,
  setEditorFont,
  studioDraftStorage,
  hasAppliedState,
  flushPendingApplyRecipe,
  onWebviewReady,
  acknowledgePendingApplyRecipe,
  getActiveHostTheme,
}: RegisterWebviewMessageControllerOptions) => {
  if (!state.panel || state.panel !== panel || state.panelId !== panelId) {
    throw new Error("Huefy: webview panel unavailable");
  }

  const handler = createWebviewMessageHandler({
    postToPanel,
    applyLiveThemePayload,
    applyThemePayloadByMode,
    revertTheme,
    postCurrentThemeSnapshot,
    postInstalledThemes,
    postInstalledThemeSnapshot,
    postInstalledFonts,
    setEditorFont,
    studioDraftStorage,
    hasAppliedState,
    localize: (message, ...args) => vscode.l10n.t(message, ...args),
    resolveDraftConflict: async ({ conflicts, overflow, draft, unconfirmedCache }) => {
      if (state.panel !== panel || state.panelId !== panelId) return undefined;
      const recover = vscode.l10n.t("Recover changes");
      const discard = vscode.l10n.t("Discard pending");
      const preview = vscode.l10n.t("Open pending copy");
      const detail = unconfirmedCache
        ? vscode.l10n.t(
            "This cached edit is older than the saved draft. Recovering it may replace newer changes to the same fields.",
          )
        : overflow
          ? vscode.l10n.t(
              "All 10 variant slots are full. Open the pending copy to save it separately.",
            )
          : vscode.l10n.t(
              "Another window changed the same fields. Recovering uses your pending values here:",
            ) +
            "\n" +
            conflicts.join("\n");
      const choice = await vscode.window.showWarningMessage(
        vscode.l10n.t("Huefy has unsaved draft changes."),
        { modal: true, detail },
        ...(overflow ? [] : [recover]),
        preview,
        discard,
      );
      if (choice === preview) {
        const doc = await vscode.workspace.openTextDocument({
          language: "json",
          content: JSON.stringify(draft, null, 2),
        });
        await vscode.window.showTextDocument(doc);
      }
      if (choice === recover) return "recover";
      if (choice === discard) return "discard";
      return undefined; // Cancel or preview keeps the pending file until a deliberate decision.
    },
    copyText: async (text) => {
      await vscode.env.clipboard.writeText(text);
    },
    flushPendingApplyRecipe,
    onWebviewReady,
    acknowledgePendingApplyRecipe,
    getActiveHostTheme,
    onWarning: (msg) => {
      vscode.window.showWarningMessage(msg);
    },
    onError: (msg) => {
      vscode.window.showErrorMessage(msg);
    },
  });

  const disposable = panel.webview.onDidReceiveMessage((rawMessage: unknown) => {
    void handler.handleMessage(rawMessage);
  });

  return {
    disposable,
    liveApplyQueue: handler.liveApplyQueue,
    dispose: () => {
      void handler.disposeDrafts().catch(() => {
        vscode.window.showWarningMessage(
          vscode.l10n.t("Huefy could not finalize draft recovery. Reopen the panel to retry."),
        );
      });
      handler.liveApplyQueue.dispose();
      disposable.dispose();
    },
  };
};
