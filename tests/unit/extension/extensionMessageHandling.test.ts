import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("VS Code extension message handling", () => {
  it("acknowledges empty apply requests instead of leaving the webview pending", () => {
    const source = readFileSync("extensions/vscode/src/protocol/messageHandler.ts", "utf8");
    const guardIndex = source.indexOf("if (!hasThemePayloadEntries(payload))");
    const applyResultIndex = source.indexOf('type: "apply-result"', guardIndex);
    const emptyPayloadIndex = source.indexOf('error: "empty apply payload"', guardIndex);

    expect(guardIndex).toBeGreaterThanOrEqual(0);
    expect(applyResultIndex).toBeGreaterThan(guardIndex);
    expect(emptyPayloadIndex).toBeGreaterThan(applyResultIndex);
  });

  it("flushes deeplink recipes only when the target panel is ready and retains them until consumed", () => {
    const source = readFileSync("extensions/vscode/src/controllers/deeplinkController.ts", "utf8");
    const panelSource = readFileSync(
      "extensions/vscode/src/controllers/panelController.ts",
      "utf8",
    );
    const staleColumnGuard = source.indexOf("panelWasLive");
    const commandIdIndex = source.indexOf("state.nextRecipeCommandId()");
    const openPanelIndex = source.indexOf("await openPanel(context);", commandIdIndex);
    const readyGuard = source.indexOf("state.readyPanelId === state.panelId", openPanelIndex);
    const flushIndex = source.indexOf("await flushPendingApplyRecipe();", readyGuard);
    const messageHandler = readFileSync("extensions/vscode/src/protocol/messageHandler.ts", "utf8");
    const webviewReadyIndex = messageHandler.indexOf('message.type === "webview-ready"');
    const consumedIndex = messageHandler.indexOf('message.type === "recipe-consumed"');

    expect(staleColumnGuard).toBe(-1);
    expect(commandIdIndex).toBeGreaterThanOrEqual(0);
    expect(openPanelIndex).toBeGreaterThan(commandIdIndex);
    expect(readyGuard).toBeGreaterThan(openPanelIndex);
    expect(flushIndex).toBeGreaterThan(readyGuard);
    expect(webviewReadyIndex).toBeGreaterThanOrEqual(0);
    expect(consumedIndex).toBeGreaterThan(webviewReadyIndex);
    expect(panelSource).toContain("acknowledgePendingApplyRecipe");
    expect(panelSource).toContain("state.readyPanelId = panelId");
  });

  it("keeps deeplink recipe handling and consumption tracking mounted at the webview shell level", () => {
    const shell = readFileSync("src/product/WebviewShell.tsx", "utf8");
    const studio = readFileSync("src/product/ExtensionStudio.tsx", "utf8");

    expect(shell).toContain("subscribeToLoadRecipeMessages");
    expect(shell).toContain('setView("create")');
    expect(shell).toContain("postWebviewReadyToVsCode");
    expect(shell).toContain("postRecipeConsumedToVsCode");
    expect(shell).toContain("consumedRecipeCommandsRef");
    expect(shell).toContain("deeplinkRecipe={deeplinkRecipe}");
    expect(shell).toContain("onConsumeDeeplinkRecipe={handleConsumeDeeplinkRecipe}");
    expect(studio).toContain("applyIncomingRecipe(");
    expect(studio).toContain("deeplinkRecipe.recipe");
    expect(studio).toContain("onConsumeDeeplinkRecipe");
    expect(studio).not.toContain("subscribeToLoadRecipeMessages");
  });

  it("routes all apply/revert operations through a single serial transaction chain and panel queue barriers", () => {
    const applyController = readFileSync(
      "extensions/vscode/src/controllers/applyController.ts",
      "utf8",
    );
    const messageHandler = readFileSync("extensions/vscode/src/protocol/messageHandler.ts", "utf8");
    const panelController = readFileSync(
      "extensions/vscode/src/controllers/panelController.ts",
      "utf8",
    );

    expect(applyController).toContain("createSettingsTransactionManager");
    expect(applyController).toContain("inspected.globalValue");

    expect(messageHandler).toContain("createLatestOnlyLiveApplyQueue");
    expect(messageHandler).toContain("liveApplyQueue.enqueue");
    expect(messageHandler).toContain("liveApplyQueue.runExclusive");
    expect(messageHandler).toContain('message.type === "list-installed-themes"');
    expect(messageHandler).toContain('message.type === "load-installed-theme"');
    expect(messageHandler).toContain('message.type === "request-studio-draft"');
    expect(messageHandler).toContain('message.type === "save-studio-draft"');
    expect(messageHandler).toContain('message.type === "clear-studio-draft"');
    expect(messageHandler).toContain('message.type === "copy-text"');

    // Panel ID isolation and dispose cleanup
    expect(panelController).toContain("state.nextPanelId()");
    expect(panelController).toContain("state.panelId !== panelId");
    expect(panelController).toContain("controller.dispose()");
  });

  it("lets the webview clear pending live applies without waiting for explicit apply", () => {
    const source = readFileSync("extensions/vscode/src/protocol/messageHandler.ts", "utf8");
    const typeIndex = source.indexOf('| "clear-live-apply"');
    const branchIndex = source.indexOf('message.type === "clear-live-apply"');
    const clearIndex = source.indexOf("liveApplyQueue.clearPending();", branchIndex);
    const returnIndex = source.indexOf("return;", clearIndex);

    expect(typeIndex).toBeGreaterThanOrEqual(0);
    expect(branchIndex).toBeGreaterThan(typeIndex);
    expect(clearIndex).toBeGreaterThan(branchIndex);
    expect(returnIndex).toBeGreaterThan(clearIndex);
  });
});
