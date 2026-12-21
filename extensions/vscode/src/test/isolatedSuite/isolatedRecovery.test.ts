import * as assert from "node:assert";
import * as vscode from "vscode";
import type { ThemeApplyController } from "../../controllers/applyController";
import type { StoredStudioDraftPayload, StudioDraftStorage } from "../../host/studioDraftStorage";
import type { ThemePayload } from "../../protocol/stateGuards";

type DevExtensionApi = {
  themeApplyController: ThemeApplyController;
  studioDraftStorage: StudioDraftStorage;
};

const activateHuefy = async (): Promise<DevExtensionApi> => {
  const ext = vscode.extensions.getExtension<DevExtensionApi>("huefy.huefy");
  assert.ok(ext, "huefy.huefy extension should be installed");
  const api = ext.isActive ? ext.exports : await ext.activate();
  assert.ok(
    api && api.themeApplyController && api.studioDraftStorage,
    "dev API should be exported",
  );
  return api;
};

const makeEmptyPayload = (): ThemePayload => ({
  "workbench.colorCustomizations": {},
  "editor.tokenColorCustomizations": {},
  "editor.semanticTokenColorCustomizations": {},
  "editor.fontFamily": undefined,
  "editor.fontSize": undefined,
  "editor.lineHeight": undefined,
  "editor.fontLigatures": undefined,
  "terminal.integrated.fontFamily": undefined,
  "terminal.integrated.fontSize": undefined,
  "terminal.integrated.lineHeight": undefined,
});

const SAMPLE_DRAFT: StoredStudioDraftPayload = {
  version: 1,
  sourceLabel: "Default Dark Modern",
  sourceTheme: {
    name: "Default Dark Modern",
    ui: {
      background: "#1a1b26",
      foreground: "#c0caf5",
      selection: "#283457",
      activeLine: "#292e42",
    },
    typography: {
      editorFontFamily: "UserGlobalMono",
      editorFontSize: 15,
      editorLineHeight: 1.5,
      editorLigatures: true,
      terminalFontFamily: "UserGlobalMono",
      terminalFontSize: 13,
      terminalLineHeight: 1.2,
    },
    tokens: {
      keyword: { color: "#bb9af7" },
      string: { color: "#9ece6a" },
      number: { color: "#ff9e64" },
      comment: { color: "#565f89" },
      type: { color: "#2ac3de" },
      function: { color: "#7aa2f7" },
      variable: { color: "#c0caf5" },
      operator: { color: "#89ddff" },
      property: { color: "#73daca" },
      error: { color: "#f7768e" },
    },
    meta: { createdAt: 1700000000000, updatedAt: 1700000000000 },
  },
  editingTheme: {
    name: "Default Dark Modern",
    ui: {
      background: "#101420",
      foreground: "#c0caf5",
      selection: "#334466",
      activeLine: "#292e42",
    },
    typography: {
      editorFontFamily: "UserGlobalMono",
      editorFontSize: 15,
      editorLineHeight: 1.5,
      editorLigatures: true,
      terminalFontFamily: "UserGlobalMono",
      terminalFontSize: 13,
      terminalLineHeight: 1.2,
    },
    tokens: {
      keyword: { color: "#cc88ff" },
      string: { color: "#9ece6a" },
      number: { color: "#ff9e64" },
      comment: { color: "#7080a0" },
      type: { color: "#2ac3de" },
      function: { color: "#88bbff" },
      variable: { color: "#c0caf5" },
      operator: { color: "#89ddff" },
      property: { color: "#73daca" },
      error: { color: "#f7768e" },
    },
    meta: { createdAt: 1700000000000, updatedAt: 1700000005000 },
  },
  savedVariants: [
    {
      id: "variant-host-1",
      name: "Midnight Draft",
      theme: {
        name: "Midnight Draft",
        ui: {
          background: "#101420",
          foreground: "#c0caf5",
          selection: "#334466",
          activeLine: "#292e42",
        },
        typography: {
          editorFontFamily: "UserGlobalMono",
          editorFontSize: 15,
          editorLineHeight: 1.5,
          editorLigatures: true,
          terminalFontFamily: "UserGlobalMono",
          terminalFontSize: 13,
          terminalLineHeight: 1.2,
        },
        tokens: {
          keyword: { color: "#cc88ff" },
          string: { color: "#9ece6a" },
          number: { color: "#ff9e64" },
          comment: { color: "#7080a0" },
          type: { color: "#2ac3de" },
          function: { color: "#88bbff" },
          variable: { color: "#c0caf5" },
          operator: { color: "#89ddff" },
          property: { color: "#73daca" },
          error: { color: "#f7768e" },
        },
        meta: { createdAt: 1700000000000, updatedAt: 1700000005000 },
      },
      updatedAt: 1700000005000,
    },
  ],
  updatedAt: 1700000005000,
};

const phase = process.env.HUEFY_ISOLATED_PHASE ?? "seed";

suite(`Isolated host two-process recovery (${phase})`, () => {
  if (phase === "seed") {
    test("applies colorsOnly overlay under huefy.applyMode=slot, adds live key, and persists draft", async () => {
      const api = await activateHuefy();

      assert.strictEqual(
        vscode.workspace.getConfiguration("huefy").get<string>("applyMode"),
        "slot",
        "pre-seeded huefy.applyMode must be slot",
      );

      // 1. Explicit colorsOnly:true fine-tune overlay MUST NOT trigger slot mode.
      const fineTunePayload: ThemePayload = {
        ...makeEmptyPayload(),
        "workbench.colorCustomizations": {
          "editor.background": "#101420",
        },
        "editor.tokenColorCustomizations": {
          textMateRules: [
            {
              scope: ["comment", "punctuation.definition.comment"],
              settings: { foreground: "#7080a0" },
            },
          ],
        },
        "editor.semanticTokenColorCustomizations": {
          enabled: true,
          rules: {
            function: { foreground: "#88bbff" },
          },
        },
      };

      await api.themeApplyController.applyThemePayloadByMode(fineTunePayload, {
        colorsOnly: true,
      });

      const config = vscode.workspace.getConfiguration();
      assert.strictEqual(
        vscode.workspace.getConfiguration("huefy").get<string>("applyMode"),
        "slot",
        "huefy.applyMode preference must remain unchanged",
      );
      const seedColorTheme = config.inspect<string>("workbench.colorTheme")?.globalValue;
      assert.ok(
        seedColorTheme === "Default Dark Modern" || seedColorTheme === "Dark Modern",
        `colorsOnly overlay must NEVER switch workbench.colorTheme to Huefy slot (got ${String(seedColorTheme)})`,
      );

      const globalWorkbench = config.inspect<Record<string, unknown>>(
        "workbench.colorCustomizations",
      )?.globalValue;
      assert.strictEqual(globalWorkbench?.["editor.background"], "#101420");
      assert.strictEqual(globalWorkbench?.["sideBar.background"], "#16161e");
      assert.strictEqual(globalWorkbench?.["terminal.background"], "#12121a");

      // Global and workspace font overrides must be untouched.
      assert.strictEqual(
        config.inspect<string>("editor.fontFamily")?.globalValue,
        "UserGlobalMono",
      );
      assert.strictEqual(
        config.inspect<string>("editor.fontFamily")?.workspaceValue,
        "WorkspaceOnlyMono",
      );
      assert.strictEqual(config.inspect<number>("editor.fontSize")?.globalValue, 15);
      assert.strictEqual(config.inspect<number>("editor.fontSize")?.workspaceValue, 19);
      assert.strictEqual(config.inspect<number>("terminal.integrated.fontSize")?.globalValue, 13);

      // Existing user TextMate italic rule and semantic italic style must be preserved.
      const globalToken = config.inspect<{ textMateRules?: Array<Record<string, unknown>> }>(
        "editor.tokenColorCustomizations",
      )?.globalValue;
      assert.ok(Array.isArray(globalToken?.textMateRules));
      assert.strictEqual(globalToken?.textMateRules?.length, 2);
      assert.deepStrictEqual(globalToken?.textMateRules?.[0], {
        scope: "comment",
        settings: { fontStyle: "italic", foreground: "#565f89" },
      });

      const globalSemantic = config.inspect<{
        enabled?: boolean;
        rules?: Record<string, Record<string, unknown>>;
      }>("editor.semanticTokenColorCustomizations")?.globalValue;
      assert.deepStrictEqual(globalSemantic?.rules?.function, {
        foreground: "#88bbff",
        italic: true,
      });

      // 2. Later live key addition updates journal before writing settings.
      const livePayload: ThemePayload = {
        ...makeEmptyPayload(),
        "workbench.colorCustomizations": {
          "editor.selectionBackground": "#334466",
        },
        "editor.semanticTokenColorCustomizations": {
          enabled: true,
          rules: {
            keyword: { foreground: "#cc88ff" },
          },
        },
      };
      await api.themeApplyController.applyLiveThemePayload(livePayload);
      await api.themeApplyController.applyLiveThemePayload({
        ...livePayload,
        "editor.semanticTokenColorCustomizations": {
          rules: { keyword: { foreground: "#1177bb" } },
        },
      });
      const afterLive = vscode.workspace
        .getConfiguration()
        .inspect<{ rules: Record<string, unknown> }>(
          "editor.semanticTokenColorCustomizations",
        )?.globalValue;
      assert.deepStrictEqual(afterLive?.rules.keyword, { foreground: "#1177bb" });

      const postLiveWorkbench = vscode.workspace
        .getConfiguration()
        .inspect<Record<string, unknown>>("workbench.colorCustomizations")?.globalValue;
      assert.strictEqual(postLiveWorkbench?.["editor.selectionBackground"], "#334466");

      // 3. Persist studio draft into real globalState.
      const saveResult = await api.studioDraftStorage.saveDraft(SAMPLE_DRAFT);
      assert.strictEqual(saveResult.ok, true, "studio draft save must succeed");
    });
  } else {
    test("recovers journal and draft in second process, reverts cleanly, and preserves external + workspace edits", async () => {
      const api = await activateHuefy();

      // 1. Draft and saved variants survived process restart.
      const restoredDraft = await api.studioDraftStorage.readDraft();
      assert.strictEqual(restoredDraft.ok, true);
      assert.ok(restoredDraft.ok && restoredDraft.draft);
      assert.strictEqual(restoredDraft.draft.editingTheme.ui.background, "#101420");
      assert.strictEqual(restoredDraft.draft.savedVariants?.length, 1);
      assert.strictEqual(restoredDraft.draft.savedVariants?.[0]?.name, "Midnight Draft");

      // 2. Journal survived process restart.
      assert.strictEqual(api.themeApplyController.hasAppliedState(), true);

      // 3. Revert applied changes.
      await api.themeApplyController.revertTheme(true);
      assert.strictEqual(api.themeApplyController.hasAppliedState(), false);

      const config = vscode.workspace.getConfiguration();
      const revertedWorkbench = config.inspect<Record<string, unknown>>(
        "workbench.colorCustomizations",
      )?.globalValue;
      assert.strictEqual(revertedWorkbench?.["editor.background"], "#1a1b26");
      assert.strictEqual(revertedWorkbench?.["editor.selectionBackground"], undefined);
      assert.strictEqual(revertedWorkbench?.["sideBar.background"], "#16161e");
      assert.strictEqual(revertedWorkbench?.["terminal.background"], "#12121a");
      assert.strictEqual(
        revertedWorkbench?.["activityBar.background"],
        "#223344",
        "later external user workbench edit must be preserved",
      );

      const revertedToken = config.inspect<{ textMateRules?: Array<Record<string, unknown>> }>(
        "editor.tokenColorCustomizations",
      )?.globalValue;
      assert.deepStrictEqual(revertedToken?.textMateRules, [
        {
          scope: "comment",
          settings: { fontStyle: "italic", foreground: "#565f89" },
        },
        {
          scope: "markup.bold",
          settings: { fontStyle: "bold" },
        },
      ]);

      const revertedSemantic = config.inspect<{
        enabled?: boolean;
        rules?: Record<string, unknown>;
      }>("editor.semanticTokenColorCustomizations")?.globalValue;
      assert.deepStrictEqual(revertedSemantic?.rules, {
        function: { foreground: "#7aa2f7", italic: true },
        keyword: { foreground: "#569cd6", italic: true },
      });

      // Global and workspace-only font overrides preserved.
      assert.strictEqual(
        config.inspect<string>("editor.fontFamily")?.globalValue,
        "UserGlobalMono",
      );
      assert.strictEqual(
        config.inspect<string>("editor.fontFamily")?.workspaceValue,
        "WorkspaceOnlyMono",
      );
      assert.strictEqual(config.inspect<number>("editor.fontSize")?.globalValue, 15);
      assert.strictEqual(config.inspect<number>("editor.fontSize")?.workspaceValue, 19);
      const recoveredColorTheme = config.inspect<string>("workbench.colorTheme")?.globalValue;
      assert.ok(
        recoveredColorTheme === "Default Dark Modern" || recoveredColorTheme === "Dark Modern",
        `revert must preserve original dark base theme (got ${String(recoveredColorTheme)})`,
      );
      assert.strictEqual(
        vscode.workspace.getConfiguration("huefy").get<string>("applyMode"),
        "slot",
      );
    });
  }
});
