import { describe, expect, it } from "vitest";
import { buildHuefyMonacoThemeData } from "../../../src/features/editor/monacoThemeData";
import { buildVsCodeThemeJson } from "../../../src/shared/infra/vscode";
import { defaultTheme } from "../../../src/shared/model/models";

const findRule = (rules: ReturnType<typeof buildHuefyMonacoThemeData>["rules"], token: string) => {
  const rule = rules.find((entry) => entry.token === token);
  expect(rule, token).toBeTruthy();
  return rule!;
};

const colorSourceAliases: Record<string, string> = {
  "editorGutter.background": "editor.background",
};

describe("Monaco theme data", () => {
  it("uses the light Monaco base for light VS Code theme backgrounds", () => {
    const lightTheme = {
      ...defaultTheme,
      ui: {
        ...defaultTheme.ui,
        background: "#f8f5ef",
        foreground: "#172033",
      },
    };

    expect(buildHuefyMonacoThemeData(lightTheme).base).toBe("vs");
  });

  it("derives editor chrome colors from the VS Code theme json source", () => {
    const vscodeTheme = buildVsCodeThemeJson(defaultTheme);
    const monacoTheme = buildHuefyMonacoThemeData(defaultTheme);

    expect(monacoTheme.colors["editor.background"]).toBe(vscodeTheme.colors["editor.background"]);
    expect(monacoTheme.colors["editor.foreground"]).toBe(vscodeTheme.colors["editor.foreground"]);
    expect(monacoTheme.colors["editorCursor.foreground"]).toBe(
      vscodeTheme.colors["editorCursor.foreground"],
    );
    expect(monacoTheme.colors["editorBracketMatch.background"]).toBe(
      vscodeTheme.colors["editorBracketMatch.background"],
    );
  });

  it("mirrors high-impact VS Code editor surface colors in Monaco", () => {
    const vscodeTheme = buildVsCodeThemeJson(defaultTheme);
    const monacoTheme = buildHuefyMonacoThemeData(defaultTheme);
    const keys = [
      "editorBracketHighlight.foreground1",
      "editorBracketHighlight.foreground2",
      "editorBracketHighlight.foreground3",
      "editorBracketHighlight.foreground4",
      "editorBracketHighlight.foreground5",
      "editorBracketHighlight.foreground6",
      "editor.selectionBackground",
      "editor.inactiveSelectionBackground",
      "editor.findMatchBackground",
      "editor.findMatchHighlightBackground",
      "editor.selectionHighlightBackground",
      "editor.wordHighlightBackground",
      "diffEditor.insertedTextBackground",
      "diffEditor.removedTextBackground",
      "editorSuggestWidget.selectedBackground",
      "editorSuggestWidget.selectedForeground",
      "editorSuggestWidget.highlightForeground",
      "scrollbarSlider.background",
    ];

    for (const key of keys) {
      expect(vscodeTheme.colors[key], `VS Code ${key}`).toBeTruthy();
      expect(monacoTheme.colors[key], `Monaco ${key}`).toBeTruthy();
      expect(monacoTheme.colors[key], key).toBe(vscodeTheme.colors[key]);
    }
  });

  it("mirrors VS Code editor widget and overview colors in Monaco", () => {
    const vscodeTheme = buildVsCodeThemeJson(defaultTheme);
    const monacoTheme = buildHuefyMonacoThemeData(defaultTheme);
    const keys = [
      "editorWidget.background",
      "editorWidget.foreground",
      "editorWidget.border",
      "editorHoverWidget.background",
      "editorHoverWidget.foreground",
      "editorHoverWidget.border",
      "editor.findRangeHighlightBackground",
      "editor.rangeHighlightBackground",
      "editor.hoverHighlightBackground",
      "diffEditor.insertedLineBackground",
      "diffEditor.removedLineBackground",
      "editorOverviewRuler.errorForeground",
      "editorOverviewRuler.warningForeground",
      "minimap.selectionHighlight",
      "minimap.findMatchHighlight",
      "minimap.errorHighlight",
    ];

    for (const key of keys) {
      expect(vscodeTheme.colors[key], `VS Code ${key}`).toBeTruthy();
      expect(monacoTheme.colors[key], `Monaco ${key}`).toBe(vscodeTheme.colors[key]);
    }
  });

  it("mirrors VS Code diagnostics, gutter, and minimap gutter colors in Monaco", () => {
    const vscodeTheme = buildVsCodeThemeJson(defaultTheme);
    const monacoTheme = buildHuefyMonacoThemeData(defaultTheme);
    const keys = [
      "editorError.foreground",
      "editorWarning.foreground",
      "editorInfo.foreground",
      "editorHint.foreground",
      "editorGutter.modifiedBackground",
      "editorGutter.addedBackground",
      "editorGutter.deletedBackground",
      "editorOverviewRuler.modifiedForeground",
      "editorOverviewRuler.addedForeground",
      "editorOverviewRuler.deletedForeground",
      "minimapGutter.modifiedBackground",
      "minimapGutter.addedBackground",
      "minimapGutter.deletedBackground",
      "diffEditor.diagonalFill",
    ];

    for (const key of keys) {
      expect(vscodeTheme.colors[key], `VS Code ${key}`).toBeTruthy();
      expect(monacoTheme.colors[key], `Monaco ${key}`).toBe(vscodeTheme.colors[key]);
    }
  });

  it("mirrors remaining VS Code editor-affecting colors supported by Monaco", () => {
    const vscodeTheme = buildVsCodeThemeJson(defaultTheme);
    const monacoTheme = buildHuefyMonacoThemeData(defaultTheme);
    const keys = [
      "editorBracketHighlight.unexpectedBracket.foreground",
      "editorOverviewRuler.border",
      "editorSuggestWidget.focusHighlightForeground",
      "editorLink.activeForeground",
      "editorCodeLens.foreground",
      "editorInlayHint.background",
      "editorInlayHint.foreground",
    ];

    for (const key of keys) {
      expect(vscodeTheme.colors[key], `VS Code ${key}`).toBeTruthy();
      expect(monacoTheme.colors[key], `Monaco ${key}`).toBe(vscodeTheme.colors[key]);
    }
  });

  it("does not emit empty Monaco colors or rule foregrounds", () => {
    const monacoTheme = buildHuefyMonacoThemeData(defaultTheme);

    for (const [key, value] of Object.entries(monacoTheme.colors)) {
      expect(value, key).toBeTruthy();
    }
    for (const entry of monacoTheme.rules) {
      expect(entry.foreground, entry.token).toBeTruthy();
      expect(entry.foreground, entry.token).not.toMatch(/^#/);
    }
  });

  it("does not emit duplicate Monaco token rules", () => {
    const monacoTheme = buildHuefyMonacoThemeData(defaultTheme);
    const seen = new Set<string>();

    for (const entry of monacoTheme.rules) {
      expect(seen.has(entry.token), entry.token).toBe(false);
      seen.add(entry.token);
    }
  });

  it("keeps every explicit Monaco color mapped to VS Code theme json data", () => {
    const vscodeTheme = buildVsCodeThemeJson(defaultTheme);
    const monacoTheme = buildHuefyMonacoThemeData(defaultTheme);

    for (const [key, value] of Object.entries(monacoTheme.colors)) {
      const sourceKey = colorSourceAliases[key] ?? key;
      expect(vscodeTheme.colors[sourceKey], `VS Code ${sourceKey}`).toBeTruthy();
      expect(value, `Monaco ${key}`).toBe(vscodeTheme.colors[sourceKey]);
    }
  });

  it("uses VS Code semantic and TextMate colors for Monaco token rules", () => {
    const vscodeTheme = buildVsCodeThemeJson(defaultTheme);
    const monacoTheme = buildHuefyMonacoThemeData(defaultTheme);

    expect(findRule(monacoTheme.rules, "method").foreground).toBe(
      vscodeTheme.semanticTokenColors.method.foreground.replace(/^#/, ""),
    );
    expect(findRule(monacoTheme.rules, "property").foreground).toBe(
      vscodeTheme.semanticTokenColors.property.foreground.replace(/^#/, ""),
    );
    expect(findRule(monacoTheme.rules, "parameter").foreground).toBe(
      vscodeTheme.semanticTokenColors.parameter.foreground.replace(/^#/, ""),
    );
    expect(findRule(monacoTheme.rules, "keyword.operator").foreground).toBe(
      defaultTheme.tokens.operator.color.replace(/^#/, ""),
    );
    expect(findRule(monacoTheme.rules, "invalid").foreground).toBe(
      vscodeTheme.tokenColors
        .find((rule) => rule.scope.includes("invalid"))!
        .settings.foreground.replace(/^#/, ""),
    );
  });

  it("emits Monaco rules for every VS Code TextMate scope alias", () => {
    const vscodeTheme = buildVsCodeThemeJson(defaultTheme);
    const monacoTheme = buildHuefyMonacoThemeData(defaultTheme);

    for (const textMateRule of vscodeTheme.tokenColors) {
      for (const scope of textMateRule.scope) {
        expect(findRule(monacoTheme.rules, scope).foreground, scope).toBe(
          textMateRule.settings.foreground.replace(/^#/, ""),
        );
      }
    }
  });

  it("does not invent comment font styles that are absent from VS Code theme data", () => {
    const vscodeTheme = buildVsCodeThemeJson(defaultTheme);
    const commentTextMateRule = vscodeTheme.tokenColors.find((rule) =>
      rule.scope.includes("comment"),
    );
    expect(commentTextMateRule?.settings).not.toHaveProperty("fontStyle");

    const monacoTheme = buildHuefyMonacoThemeData(defaultTheme);
    expect(findRule(monacoTheme.rules, "comment").fontStyle).toBeUndefined();
    expect(findRule(monacoTheme.rules, "comment.doc").fontStyle).toBeUndefined();
  });
});
