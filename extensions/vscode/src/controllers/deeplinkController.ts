import * as vscode from "vscode";
import { parseApplyDeeplink } from "../protocol/deeplink";
import type { ExtensionState } from "../host/extensionState";
import type { createLatestOnlyLiveApplyQueue } from "../host/liveApplyQueue";
import { sanitizeThemePayload, type ApplyPayload } from "../protocol/stateGuards";
import { hasThemePayloadEntries } from "../themeArtifacts/themeApply";
import type { QueuedLiveApplyItem } from "./messageController";

// External URI boundary for vscode:// apply links.
type LiveApplyQueue = ReturnType<typeof createLatestOnlyLiveApplyQueue<QueuedLiveApplyItem>>;

type HandleApplyDeeplinkOptions = {
  context: vscode.ExtensionContext;
  state: ExtensionState;
  uri: vscode.Uri;
  openPanel: (context: vscode.ExtensionContext) => Promise<void>;
  flushPendingApplyRecipe: () => Promise<void>;
  applyThemePayloadByMode: ApplyPayload;
  getLiveApplyQueue: () => LiveApplyQueue | null;
};

// vscode://huefy.huefy/apply?p=<base64payload>&r=<base64recipe>
// Apply the payload immediately, then hand the recipe to the webview for editing.
export const handleApplyDeeplink = async ({
  context,
  state,
  uri,
  openPanel,
  flushPendingApplyRecipe,
  applyThemePayloadByMode,
  getLiveApplyQueue,
}: HandleApplyDeeplinkOptions) => {
  const parsed = parseApplyDeeplink(uri.path, uri.query);
  if (!parsed) {
    vscode.window.showWarningMessage(vscode.l10n.t("Huefy: unsupported or malformed deeplink."));
    return;
  }

  if (parsed.payload) {
    // Deeplink direct-apply is strictly color-only and derived from the validated recipe.
    const payload = sanitizeThemePayload(parsed.payload, { colorsOnly: true });
    if (hasThemePayloadEntries(payload)) {
      try {
        const liveApplyQueue = getLiveApplyQueue();
        if (liveApplyQueue && !liveApplyQueue.isDisposed()) {
          await liveApplyQueue.runExclusive(async () => {
            await applyThemePayloadByMode(payload, { colorsOnly: true });
          });
        } else {
          await applyThemePayloadByMode(payload, { colorsOnly: true });
        }
        vscode.window.setStatusBarMessage("Huefy theme applied", 4000);
      } catch (error) {
        vscode.window.showErrorMessage(vscode.l10n.t("Huefy apply failed: {0}", String(error)));
      }
    }
  }

  if (!parsed.recipe) return;

  const commandId = state.nextRecipeCommandId();
  state.pendingApplyRecipe = { commandId, recipe: parsed.recipe };
  await openPanel(context);

  if (state.panel !== null && state.readyPanelId === state.panelId) {
    await flushPendingApplyRecipe();
  }
};
