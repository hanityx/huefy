import { inferColorScheme } from "@/shared/infra/colorMode";
import { buildVsCodeThemeJson } from "@/shared/infra/vscodePayload";
import type { TextMateRule, Theme } from "@/shared/model/models";

type HuefyMonacoThemeRule = {
  token: string;
  foreground: string;
  fontStyle?: string;
};

export type HuefyMonacoThemeData = {
  base: "vs" | "vs-dark";
  inherit: true;
  rules: HuefyMonacoThemeRule[];
  colors: Record<string, string>;
};

const stripHash = (color: string) => color.replace(/^#/, "");

const buildTextMateScopeColorLookup = (rules: TextMateRule[]) => {
  const lookup = new Map<string, string>();
  rules.forEach((rule) => {
    rule.scope.forEach((scope) => {
      lookup.set(scope, rule.settings.foreground);
    });
  });
  return lookup;
};

export const buildHuefyMonacoThemeData = (theme: Theme): HuefyMonacoThemeData => {
  const vscodeTheme = buildVsCodeThemeJson(theme);
  const textMateColors = buildTextMateScopeColorLookup(vscodeTheme.tokenColors);
  const semanticColors = vscodeTheme.semanticTokenColors;
  const colors = vscodeTheme.colors;

  const colorFor = (
    semanticKey: keyof typeof semanticColors | null,
    textMateScopes: string[],
    fallback: string,
  ) =>
    (semanticKey ? semanticColors[semanticKey]?.foreground : undefined) ??
    textMateScopes.map((scope) => textMateColors.get(scope)).find(Boolean) ??
    fallback;

  const rule = (
    token: string,
    semanticKey: keyof typeof semanticColors | null,
    textMateScopes: string[],
    fallback: string,
    fontStyle?: string,
  ): HuefyMonacoThemeRule => ({
    token,
    foreground: stripHash(colorFor(semanticKey, textMateScopes, fallback)),
    ...(fontStyle ? { fontStyle } : {}),
  });

  const keyword = rule("keyword", "keyword", ["keyword"], theme.tokens.keyword.color);
  const string = rule("string", "string", ["string"], theme.tokens.string.color);
  const number = rule("number", "number", ["constant.numeric"], theme.tokens.number.color);
  const comment = rule("comment", "comment", ["comment"], theme.tokens.comment.color);
  const type = rule("type", "type", ["entity.name.type"], theme.tokens.type.color);
  const fn = rule("function", "function", ["entity.name.function"], theme.tokens.function.color);
  const variable = rule("variable", "variable", ["variable"], theme.tokens.variable.color);
  const operator = rule("operator", "operator", ["keyword.operator"], theme.tokens.operator.color);
  const property = rule(
    "property",
    "property",
    ["variable.other.property"],
    theme.tokens.property.color,
  );
  const parameter = rule(
    "parameter",
    "parameter",
    ["variable.parameter", "meta.parameter"],
    theme.tokens.variable.color,
  );
  const invalid = rule("invalid", null, ["invalid"], theme.tokens.error.color);
  const baseRules: HuefyMonacoThemeRule[] = [
    { token: "", foreground: stripHash(colors["editor.foreground"]) },
    keyword,
    { ...keyword, token: "keyword.flow" },
    { ...keyword, token: "keyword.json" },
    { ...keyword, token: "keyword.control" },
    { ...operator, token: "keyword.operator" },
    string,
    { ...property, token: "string.key" },
    { ...property, token: "string.key.json" },
    { ...string, token: "string.quote" },
    { ...string, token: "regexp" },
    number,
    { ...number, token: "constant" },
    { ...number, token: "constant.numeric" },
    comment,
    { ...comment, token: "comment.doc" },
    type,
    { ...type, token: "class", foreground: stripHash(semanticColors.class.foreground) },
    { ...type, token: "interface", foreground: stripHash(semanticColors.interface.foreground) },
    { ...type, token: "enum", foreground: stripHash(semanticColors.enum.foreground) },
    { ...type, token: "namespace" },
    fn,
    { ...fn, token: "function.call" },
    { ...fn, token: "method", foreground: stripHash(semanticColors.method.foreground) },
    { ...property, token: "member" },
    variable,
    { ...variable, token: "variable.predefined" },
    { ...variable, token: "identifier" },
    { ...variable, token: "support.variable" },
    parameter,
    { ...keyword, token: "tag" },
    { ...keyword, token: "tag.id" },
    operator,
    { ...operator, token: "delimiter.bracket" },
    { ...operator, token: "delimiter.parenthesis" },
    { ...operator, token: "delimiter.square" },
    { ...operator, token: "delimiter" },
    property,
    { ...property, token: "attribute" },
    { ...property, token: "attribute.name" },
    { ...property, token: "key" },
    invalid,
    { ...invalid, token: "invalid.illegal" },
  ];
  const coveredTokens = new Set(baseRules.map((entry) => entry.token));
  const textMateAliasRules = vscodeTheme.tokenColors.flatMap((textMateRule) =>
    textMateRule.scope
      .filter((scope) => !coveredTokens.has(scope))
      .map((scope) => ({
        token: scope,
        foreground: stripHash(textMateRule.settings.foreground),
      })),
  );

  return {
    base: inferColorScheme(colors["editor.background"]) === "dark" ? "vs-dark" : "vs",
    inherit: true,
    rules: [...baseRules, ...textMateAliasRules],
    colors: {
      "editor.background": colors["editor.background"],
      "editor.foreground": colors["editor.foreground"],
      "editor.lineHighlightBackground": colors["editor.lineHighlightBackground"],
      "editor.selectionBackground": colors["editor.selectionBackground"],
      "editor.inactiveSelectionBackground": colors["editor.inactiveSelectionBackground"],
      "editorCursor.foreground": colors["editorCursor.foreground"],
      "editorLineNumber.foreground": colors["editorLineNumber.foreground"],
      "editorLineNumber.activeForeground": colors["editorLineNumber.activeForeground"],
      "editorGutter.background": colors["editor.background"],
      "editorBracketHighlight.foreground1": colors["editorBracketHighlight.foreground1"],
      "editorBracketHighlight.foreground2": colors["editorBracketHighlight.foreground2"],
      "editorBracketHighlight.foreground3": colors["editorBracketHighlight.foreground3"],
      "editorBracketHighlight.foreground4": colors["editorBracketHighlight.foreground4"],
      "editorBracketHighlight.foreground5": colors["editorBracketHighlight.foreground5"],
      "editorBracketHighlight.foreground6": colors["editorBracketHighlight.foreground6"],
      "editorBracketHighlight.unexpectedBracket.foreground":
        colors["editorBracketHighlight.unexpectedBracket.foreground"],
      "editorBracketMatch.background": colors["editorBracketMatch.background"],
      "editorBracketMatch.border": colors["editorBracketMatch.border"],
      "editorIndentGuide.background1": colors["editorIndentGuide.background1"],
      "editorIndentGuide.activeBackground1": colors["editorIndentGuide.activeBackground1"],
      "editorWhitespace.foreground": colors["editorWhitespace.foreground"],
      "editor.findMatchBackground": colors["editor.findMatchBackground"],
      "editor.findMatchHighlightBackground": colors["editor.findMatchHighlightBackground"],
      "editor.findRangeHighlightBackground": colors["editor.findRangeHighlightBackground"],
      "editor.selectionHighlightBackground": colors["editor.selectionHighlightBackground"],
      "editor.rangeHighlightBackground": colors["editor.rangeHighlightBackground"],
      "editor.hoverHighlightBackground": colors["editor.hoverHighlightBackground"],
      "editor.wordHighlightBackground": colors["editor.wordHighlightBackground"],
      "editor.wordHighlightStrongBackground": colors["editor.wordHighlightStrongBackground"],
      "diffEditor.insertedTextBackground": colors["diffEditor.insertedTextBackground"],
      "diffEditor.removedTextBackground": colors["diffEditor.removedTextBackground"],
      "diffEditor.insertedLineBackground": colors["diffEditor.insertedLineBackground"],
      "diffEditor.removedLineBackground": colors["diffEditor.removedLineBackground"],
      "editorWidget.background": colors["editorWidget.background"],
      "editorWidget.foreground": colors["editorWidget.foreground"],
      "editorWidget.border": colors["editorWidget.border"],
      "editorHoverWidget.background": colors["editorHoverWidget.background"],
      "editorHoverWidget.foreground": colors["editorHoverWidget.foreground"],
      "editorHoverWidget.border": colors["editorHoverWidget.border"],
      "editorSuggestWidget.background": colors["editorSuggestWidget.background"],
      "editorSuggestWidget.foreground": colors["editorSuggestWidget.foreground"],
      "editorSuggestWidget.border": colors["editorSuggestWidget.border"],
      "editorSuggestWidget.selectedBackground": colors["editorSuggestWidget.selectedBackground"],
      "editorSuggestWidget.selectedForeground": colors["editorSuggestWidget.selectedForeground"],
      "editorSuggestWidget.highlightForeground": colors["editorSuggestWidget.highlightForeground"],
      "editorSuggestWidget.focusHighlightForeground":
        colors["editorSuggestWidget.focusHighlightForeground"],
      "editorError.foreground": colors["editorError.foreground"],
      "editorWarning.foreground": colors["editorWarning.foreground"],
      "editorInfo.foreground": colors["editorInfo.foreground"],
      "editorHint.foreground": colors["editorHint.foreground"],
      "editorGutter.modifiedBackground": colors["editorGutter.modifiedBackground"],
      "editorGutter.addedBackground": colors["editorGutter.addedBackground"],
      "editorGutter.deletedBackground": colors["editorGutter.deletedBackground"],
      "editorOverviewRuler.border": colors["editorOverviewRuler.border"],
      "editorOverviewRuler.modifiedForeground": colors["editorOverviewRuler.modifiedForeground"],
      "editorOverviewRuler.addedForeground": colors["editorOverviewRuler.addedForeground"],
      "editorOverviewRuler.deletedForeground": colors["editorOverviewRuler.deletedForeground"],
      "editorOverviewRuler.errorForeground": colors["editorOverviewRuler.errorForeground"],
      "editorOverviewRuler.warningForeground": colors["editorOverviewRuler.warningForeground"],
      "minimap.selectionHighlight": colors["minimap.selectionHighlight"],
      "minimap.findMatchHighlight": colors["minimap.findMatchHighlight"],
      "minimap.errorHighlight": colors["minimap.errorHighlight"],
      "minimapGutter.modifiedBackground": colors["minimapGutter.modifiedBackground"],
      "minimapGutter.addedBackground": colors["minimapGutter.addedBackground"],
      "minimapGutter.deletedBackground": colors["minimapGutter.deletedBackground"],
      "diffEditor.diagonalFill": colors["diffEditor.diagonalFill"],
      "scrollbarSlider.background": colors["scrollbarSlider.background"],
      "scrollbarSlider.hoverBackground": colors["scrollbarSlider.hoverBackground"],
      "scrollbarSlider.activeBackground": colors["scrollbarSlider.activeBackground"],
      "editorLink.activeForeground": colors["editorLink.activeForeground"],
      "editorCodeLens.foreground": colors["editorCodeLens.foreground"],
      "editorInlayHint.background": colors["editorInlayHint.background"],
      "editorInlayHint.foreground": colors["editorInlayHint.foreground"],
    },
  };
};
