import { describe, expect, it } from "vitest";
import {
  buildFineTuneSettingsPatch,
  getChangedFineTuneRoles,
  hasFineTunePatchEntries,
} from "../../../src/shared/infra/vscode";
import { cloneTheme, defaultTheme, scopeMap } from "../../../src/shared/model/models";
import { sanitizeThemePayload } from "../../../extensions/vscode/src/protocol/stateGuards";
import {
  buildApplyPlan,
  buildRevertPlan,
} from "../../../extensions/vscode/src/themeArtifacts/themeApply";

describe("buildFineTuneSettingsPatch (B1 14-role minimal overlay)", () => {
  it("emits ONLY changed supported color roles without touching fonts, terminal, or unrelated workbench keys", () => {
    const source = cloneTheme(defaultTheme);
    const editing = cloneTheme(defaultTheme);
    editing.ui.background = "#101420";
    editing.tokens.keyword.color = "#ff5577";
    editing.typography.editorFontFamily = "DifferentFont";
    editing.typography.editorFontSize = 22;
    editing.typography.terminalFontSize = 18;

    const patch = buildFineTuneSettingsPatch(source, editing);

    expect(hasFineTunePatchEntries(patch)).toBe(true);
    expect(patch["workbench.colorCustomizations"]).toEqual({
      "editor.background": "#101420",
    });
    expect(patch["editor.tokenColorCustomizations"]).toEqual({
      textMateRules: [
        {
          scope: [...scopeMap.keyword],
          settings: { foreground: "#ff5577" },
        },
      ],
    });
    expect(patch["editor.semanticTokenColorCustomizations"]).toEqual({
      enabled: true,
      rules: {
        keyword: { foreground: "#ff5577" },
      },
    });
    expect(Object.keys(patch).sort()).toEqual([
      "editor.semanticTokenColorCustomizations",
      "editor.tokenColorCustomizations",
      "workbench.colorCustomizations",
    ]);
  });

  it("includes a role returned back to its source color when listed in previousChangedRoles", () => {
    const source = cloneTheme(defaultTheme);
    const step1 = cloneTheme(defaultTheme);
    step1.ui.selection = "#445566";
    step1.tokens.function.color = "#aabbcc";

    const previouslyChanged = getChangedFineTuneRoles(source, step1);
    expect(previouslyChanged).toEqual(["ui.selection", "token.function"]);

    // User resets function back to source color during the same session.
    const step2 = cloneTheme(step1);
    step2.tokens.function.color = source.tokens.function.color;

    const patch = buildFineTuneSettingsPatch(source, step2, previouslyChanged);

    expect(patch["workbench.colorCustomizations"]).toEqual({
      "editor.selectionBackground": "#445566",
    });
    expect(patch["editor.tokenColorCustomizations"]?.textMateRules).toEqual([
      {
        scope: [...scopeMap.function],
        settings: { foreground: source.tokens.function.color.toLowerCase() },
      },
    ]);
    expect(patch["editor.semanticTokenColorCustomizations"]).toEqual({
      enabled: true,
      rules: {
        function: { foreground: source.tokens.function.color.toLowerCase() },
        method: { foreground: source.tokens.function.color.toLowerCase() },
      },
    });
  });

  it("treats equivalent hex formats (case/3-char) as no-op", () => {
    const source = cloneTheme(defaultTheme);
    source.ui.background = "#112233";
    const editing = cloneTheme(source);
    editing.ui.background = "#123";
    editing.tokens.keyword.color = source.tokens.keyword.color.toUpperCase();

    const patch = buildFineTuneSettingsPatch(source, editing);
    expect(hasFineTunePatchEntries(patch)).toBe(false);
    expect(patch).toEqual({});
  });

  it("maps error token to TextMate invalid scopes without emitting empty semantic rules", () => {
    const source = cloneTheme(defaultTheme);
    const editing = cloneTheme(defaultTheme);
    editing.tokens.error.color = "#ee1122";

    const patch = buildFineTuneSettingsPatch(source, editing);
    expect(patch["workbench.colorCustomizations"]).toBeUndefined();
    expect(patch["editor.semanticTokenColorCustomizations"]).toBeUndefined();
    expect(patch["editor.tokenColorCustomizations"]).toEqual({
      textMateRules: [
        {
          scope: [...scopeMap.error],
          settings: { foreground: "#ee1122" },
        },
      ],
    });
  });
});

describe("extension overlay preservation of user TextMate, semantic styles, and later additions", () => {
  it("appends foreground TextMate rules without deleting user styles and replaces only Huefy-owned entries", () => {
    const source = cloneTheme(defaultTheme);
    const edit1 = cloneTheme(defaultTheme);
    edit1.tokens.comment.color = "#778899";
    edit1.tokens.function.color = "#88bbff";

    const patch1 = sanitizeThemePayload(buildFineTuneSettingsPatch(source, edit1), {
      colorsOnly: true,
    });

    const userOriginalToken = {
      textMateRules: [
        {
          scope: "comment",
          settings: { fontStyle: "italic", foreground: "#5c6370" },
        },
      ],
    };
    const userOriginalSemantic = {
      enabled: true,
      rules: {
        function: { foreground: "#dcdcaa", italic: true },
        parameter: "#9cdcfe",
        customUserRole: { underline: true },
      },
    };

    const plan1 = buildApplyPlan({
      appliedState: null,
      current: {
        colorTheme: "One Dark Pro",
        workbench: { "sideBar.background": "#21252b" },
        token: userOriginalToken,
        semantic: userOriginalSemantic,
        settings: { "editor.fontFamily": "JetBrains Mono" },
      },
      payload: patch1,
      colorsOnly: true,
    });

    // User's original italic TextMate rule MUST remain untouched at index 0.
    expect(plan1.token.textMateRules).toEqual([
      { scope: "comment", settings: { fontStyle: "italic", foreground: "#5c6370" } },
      { scope: [...scopeMap.comment], settings: { foreground: "#778899" } },
      { scope: [...scopeMap.function], settings: { foreground: "#88bbff" } },
    ]);

    // Semantic merge preserves italic:true on function AND unrelated rules.
    expect(plan1.semantic).toEqual({
      enabled: true,
      rules: {
        comment: { foreground: "#778899" },
        function: { foreground: "#88bbff", italic: true },
        method: { foreground: "#88bbff" },
        parameter: "#9cdcfe",
        customUserRole: { underline: true },
      },
    });
    expect(plan1.shouldWriteColorTheme).toBe(false);
    expect(plan1.appliedState.colorTheme).toBeNull();
    expect(plan1.settings).toEqual([]);

    // Repeated live update replaces ONLY Huefy's owned comment entry and adds a new string entry.
    const edit2 = cloneTheme(edit1);
    edit2.tokens.comment.color = "#99aabb";
    edit2.tokens.string.color = "#aacc88";
    const patch2 = sanitizeThemePayload(buildFineTuneSettingsPatch(source, edit2), {
      colorsOnly: true,
    });

    // User also added a new custom TextMate rule and a semantic rule in between!
    const currentAfterUserAdd = {
      colorTheme: "One Dark Pro",
      workbench: { ...plan1.workbench, "activityBar.background": "#181a1f" },
      token: {
        textMateRules: [
          ...(plan1.token.textMateRules as unknown[]),
          { scope: "markup.bold", settings: { fontStyle: "bold" } },
        ],
      },
      semantic: {
        ...(plan1.semantic as Record<string, unknown>),
        rules: {
          ...(plan1.semantic as { rules: Record<string, unknown> }).rules,
          variable: "#cccccc",
        },
      },
      settings: { "editor.fontFamily": "JetBrains Mono" },
    };

    const plan2 = buildApplyPlan({
      appliedState: plan1.appliedState,
      current: currentAfterUserAdd,
      payload: patch2,
      colorsOnly: true,
    });

    expect(plan2.token.textMateRules).toEqual([
      { scope: "comment", settings: { fontStyle: "italic", foreground: "#5c6370" } },
      { scope: [...scopeMap.comment], settings: { foreground: "#99aabb" } },
      { scope: [...scopeMap.function], settings: { foreground: "#88bbff" } },
      { scope: "markup.bold", settings: { fontStyle: "bold" } },
      { scope: [...scopeMap.string], settings: { foreground: "#aacc88" } },
    ]);

    // Revert removes ONLY Huefy-owned entries and preserves original AND later user edits.
    const revertPlan = buildRevertPlan({
      appliedState: plan2.appliedState,
      current: {
        colorTheme: "One Dark Pro",
        workbench: plan2.workbench,
        token: plan2.token,
        semantic: plan2.semantic,
        settings: { "editor.fontFamily": "JetBrains Mono" },
      },
    });

    expect(revertPlan).not.toBeNull();
    expect(revertPlan?.shouldWriteColorTheme).toBe(false);
    expect(revertPlan?.workbench).toEqual({
      "sideBar.background": "#21252b",
      "activityBar.background": "#181a1f",
    });
    expect(revertPlan?.token.textMateRules).toEqual([
      { scope: "comment", settings: { fontStyle: "italic", foreground: "#5c6370" } },
      { scope: "markup.bold", settings: { fontStyle: "bold" } },
    ]);
    expect(revertPlan?.semantic).toEqual({
      enabled: true,
      rules: {
        function: { foreground: "#dcdcaa", italic: true },
        parameter: "#9cdcfe",
        customUserRole: { underline: true },
        variable: "#cccccc",
      },
    });
  });

  it("preserves user modification to a Huefy-written semantic string rule or TextMate rule on revert", () => {
    const source = cloneTheme(defaultTheme);
    const edit = cloneTheme(defaultTheme);
    edit.tokens.variable.color = "#112233";
    edit.tokens.keyword.color = "#ff0044";
    const patch = sanitizeThemePayload(buildFineTuneSettingsPatch(source, edit), {
      colorsOnly: true,
    });

    const plan = buildApplyPlan({
      appliedState: null,
      current: {
        workbench: {},
        token: {},
        semantic: { enabled: true, rules: { variable: "#9cdcfe" } },
        settings: {},
      },
      payload: patch,
      colorsOnly: true,
    });

    expect(plan.semantic).toEqual({
      enabled: true,
      rules: {
        keyword: { foreground: "#ff0044" },
        variable: { foreground: "#112233" },
        parameter: { foreground: "#112233" },
      },
    });

    // User externally modifies keyword foreground and edits Huefy's keyword TextMate rule.
    const modifiedToken = {
      textMateRules: [
        { scope: [...scopeMap.keyword], settings: { foreground: "#00ff88", fontStyle: "bold" } },
        { scope: [...scopeMap.variable], settings: { foreground: "#112233" } },
      ],
    };
    const modifiedSemantic = {
      enabled: true,
      rules: {
        keyword: { foreground: "#00ff88" },
        variable: { foreground: "#112233" },
        parameter: { foreground: "#112233" },
      },
    };

    const revertPlan = buildRevertPlan({
      appliedState: plan.appliedState,
      current: {
        workbench: {},
        token: modifiedToken,
        semantic: modifiedSemantic,
        settings: {},
      },
    });

    // Unmodified variable reverts back to string "#9cdcfe" and parameter is removed;
    // user-edited keyword rule is preserved in BOTH TextMate and semantic rules!
    expect(revertPlan?.token.textMateRules).toEqual([
      { scope: [...scopeMap.keyword], settings: { foreground: "#00ff88", fontStyle: "bold" } },
    ]);
    expect(revertPlan?.semantic).toEqual({
      enabled: true,
      rules: {
        keyword: { foreground: "#00ff88" },
        variable: "#9cdcfe",
      },
    });
  });

  it("clears stale Pack workbench chrome keys when a narrower Studio overlay supersedes a Theme Pack apply", () => {
    const userOriginalWorkbench = {
      "terminal.background": "#161A23",
    };

    const packPayload = sanitizeThemePayload(
      {
        "workbench.colorCustomizations": {
          "editor.background": "#102030",
          "sideBar.background": "#0c1824",
          "panel.background": "#0e1a28",
          "terminal.background": "#102030",
        },
        "editor.fontFamily": "'Geist Mono', monospace",
      },
      { colorsOnly: true },
    );

    // Pack apply with colorsOnly:true MUST never touch font settings.
    const packPlan = buildApplyPlan({
      appliedState: null,
      current: {
        colorTheme: "Hail",
        workbench: userOriginalWorkbench,
        token: {},
        semantic: {},
        settings: { "editor.fontSize": 14 },
      },
      payload: packPayload,
      colorsOnly: true,
    });

    expect(packPlan.settings).toEqual([]);
    expect(packPlan.workbench).toEqual({
      "terminal.background": "#102030",
      "editor.background": "#102030",
      "sideBar.background": "#0c1824",
      "panel.background": "#0e1a28",
    });

    // Next, Studio applies an editor-only fine-tune overlay.
    const studioPayload = sanitizeThemePayload(
      {
        "workbench.colorCustomizations": {
          "editor.background": "#121418",
          "editor.foreground": "#dde1e7",
        },
      },
      { colorsOnly: true },
    );

    const studioPlan = buildApplyPlan({
      appliedState: packPlan.appliedState,
      current: {
        colorTheme: "Hail",
        workbench: packPlan.workbench,
        token: {},
        semantic: {},
        settings: { "editor.fontSize": 14 },
      },
      payload: studioPayload,
      colorsOnly: true,
    });

    // Stale Pack sideBar/panel keys are removed and user's original terminal.background is restored!
    expect(studioPlan.workbench).toEqual({
      "terminal.background": "#161A23",
      "editor.background": "#121418",
      "editor.foreground": "#dde1e7",
    });
    expect(studioPlan.appliedState.workbench["sideBar.background"]).toBeUndefined();
    expect(studioPlan.appliedState.workbench["panel.background"]).toBeUndefined();
    expect(studioPlan.appliedState.workbench["terminal.background"]).toBeUndefined();

    // Final Revert leaves ONLY the user's original terminal.background.
    const finalRevert = buildRevertPlan({
      appliedState: studioPlan.appliedState,
      current: {
        colorTheme: "Hail",
        workbench: studioPlan.workbench,
        token: {},
        semantic: {},
        settings: { "editor.fontSize": 14 },
      },
    });
    expect(finalRevert?.workbench).toEqual({
      "terminal.background": "#161A23",
    });
  });
});
