import {
  adjustOklch,
  findMinimalContrastHex,
  hexToOklch,
  oklchToHex,
} from "@/shared/domain/colorEngine";
import { deriveAnsiPalette } from "@/shared/domain/ansiPalette";
import { inferColorScheme } from "@/shared/infra/colorMode";
import { normalizeHexStrict } from "@/shared/model/hexUtils";
import {
  mutedForeground,
  scopeMap,
  tokenKeys,
  type TextMateRule,
  type Theme,
  type TokenKey,
} from "@/shared/model/models";

export type SettingsPayload = {
  "workbench.colorCustomizations": Record<string, string>;
  "editor.tokenColorCustomizations": {
    textMateRules: TextMateRule[];
  };
  "editor.semanticTokenColorCustomizations": {
    enabled: true;
    rules: Record<string, { foreground: string }>;
  };
  "editor.fontFamily": string;
  "editor.fontSize": number;
  "editor.lineHeight": number;
  "editor.fontLigatures": boolean;
  "terminal.integrated.fontFamily": string;
  "terminal.integrated.fontSize": number;
  "terminal.integrated.lineHeight": number;
};

const buildSemanticTokenRules = (theme: Theme) => ({
  keyword: { foreground: theme.tokens.keyword.color },
  string: { foreground: theme.tokens.string.color },
  number: { foreground: theme.tokens.number.color },
  comment: { foreground: theme.tokens.comment.color },
  type: { foreground: theme.tokens.type.color },
  class: { foreground: theme.tokens.type.color },
  interface: { foreground: theme.tokens.type.color },
  enum: { foreground: theme.tokens.type.color },
  function: { foreground: theme.tokens.function.color },
  method: { foreground: theme.tokens.function.color },
  variable: { foreground: theme.tokens.variable.color },
  parameter: { foreground: theme.tokens.variable.color },
  property: { foreground: theme.tokens.property.color },
  operator: { foreground: theme.tokens.operator.color },
});

export const buildWorkbenchColorCustomizations = (theme: Theme) => {
  const isDark = inferColorScheme(theme.ui.background) === "dark";
  const bg = theme.ui.background;
  const fg = theme.ui.foreground;
  const selection = theme.ui.selection;
  const activeLine = theme.ui.activeLine;
  const accent = theme.tokens.keyword.color;
  const accentSecondary = theme.tokens.property.color;
  const error = theme.tokens.error.color;
  const tokString = theme.tokens.string.color;
  const tokFunction = theme.tokens.function.color;
  const tokType = theme.tokens.type.color;
  const tokNumber = theme.tokens.number.color;
  const deriveWorkbenchSurface = (dl: number, dc: number): string => {
    const base = hexToOklch(bg, { l: isDark ? 0.12 : 1, c: 0, h: 250 });
    const nextL = Math.min(1, Math.max(0, base.l + dl));
    if (!isDark) {
      // Keep Light workbench rails/surfaces strictly cool neutral (B >= R);
      // pure white (#ffffff) has undefined OKLCH hue (0 deg = blush) so anchor at cool slate 250 deg.
      const keepCoolHue = base.c >= 0.015 && base.h >= 200 && base.h <= 275;
      const coolHue = keepCoolHue ? base.h : 250;
      const nextC =
        dc < 0
          ? Math.max(0, Math.min(0.006, base.c + dc))
          : Math.min(0.006, Math.max(0.003, base.c + dc * 0.4));
      return oklchToHex({ l: nextL, c: nextC, h: coolHue });
    }
    if (base.c < 0.003) {
      return oklchToHex({ l: nextL, c: 0, h: 250 });
    }
    return adjustOklch(bg, { dl, dc });
  };

  const listHover = deriveWorkbenchSurface(isDark ? 0.05 : -0.05, 0.01);
  const surfaceMuted = deriveWorkbenchSurface(isDark ? 0.03 : -0.03, 0.005);
  const surfaceRaised = deriveWorkbenchSurface(isDark ? 0.06 : -0.06, 0.01);
  const surfaceStrong = deriveWorkbenchSurface(isDark ? 0.1 : -0.1, 0.015);
  const border = deriveWorkbenchSurface(isDark ? 0.14 : -0.14, -0.01);
  const onBackground = (background: string) => findMinimalContrastHex(fg, background, 4.5);
  const onAccent = onBackground(accent);
  const onSelection = onBackground(selection);
  const debuggingBackground = adjustOklch(accent, { dl: isDark ? -0.08 : 0.08, dc: 0.02 });
  // VS Code shares one button foreground across both states. Fit the derived
  // hover fill to that text, never the user's accent to the hover fill.
  const hoverShift = isDark ? 0.06 : -0.06;
  const buttonHover = (dl: number) =>
    findMinimalContrastHex(adjustOklch(accent, { dl, dc: 0.01 }), onAccent, 4.5);
  const hoverBackground = buttonHover(hoverShift);
  const subtleRaised = findMinimalContrastHex(mutedForeground(theme), surfaceRaised, 4.5);
  const subtleMuted = findMinimalContrastHex(subtleRaised, surfaceMuted, 4.5);
  const subtleEditor = findMinimalContrastHex(subtleRaised, bg, 4.5);
  const inactive = adjustOklch(fg, { dl: isDark ? -0.18 : 0.18, dc: -0.03 });
  const inactiveForeground = findMinimalContrastHex(inactive, surfaceRaised, 3.2);
  const inactiveMuted = findMinimalContrastHex(inactiveForeground, surfaceMuted, 3.2);

  return {
    focusBorder: accent,
    foreground: fg,
    descriptionForeground: subtleRaised,
    errorForeground: error,
    "textLink.foreground": accentSecondary,
    "textLink.activeForeground": accent,
    "button.background": accent,
    "button.foreground": onAccent,
    "button.hoverBackground":
      hoverBackground === accent ? buttonHover(-hoverShift) : hoverBackground,
    "badge.background": accent,
    "badge.foreground": onAccent,
    "input.background": surfaceMuted,
    "input.foreground": fg,
    "input.border": border,
    "input.placeholderForeground": subtleMuted,
    "dropdown.background": surfaceMuted,
    "dropdown.foreground": fg,
    "dropdown.border": border,
    "editor.background": bg,
    "editor.foreground": fg,
    "editor.selectionBackground": selection,
    "editor.lineHighlightBackground": activeLine,
    "editorCursor.foreground": accent,
    "editorWidget.background": surfaceRaised,
    "editorWidget.foreground": fg,
    "editorWidget.border": border,
    "editorHoverWidget.background": surfaceRaised,
    "editorHoverWidget.foreground": fg,
    "editorHoverWidget.border": border,
    "peekViewEditor.background": bg,
    "peekViewEditor.matchHighlightBackground": selection,
    "peekViewResult.background": surfaceRaised,
    "peekViewResult.selectionBackground": selection,
    "peekView.border": border,
    "editorLineNumber.foreground": subtleEditor,
    "editorLineNumber.activeForeground": fg,
    "editorIndentGuide.background1": border,
    "editorIndentGuide.activeBackground1": accentSecondary,
    "editorGroupHeader.tabsBackground": surfaceMuted,
    "editorGroup.border": border,
    "editorPane.background": bg,
    "tab.activeBackground": bg,
    "tab.activeForeground": fg,
    "tab.inactiveBackground": surfaceMuted,
    "tab.inactiveForeground": inactiveMuted,
    "tab.border": border,
    "tab.activeBorderTop": accent,
    "tab.unfocusedActiveBorderTop": accentSecondary,
    "sideBar.background": surfaceMuted,
    "sideBar.foreground": fg,
    "sideBar.border": border,
    "sideBarSectionHeader.background": surfaceRaised,
    "sideBarSectionHeader.foreground": fg,
    "activityBar.background": surfaceRaised,
    "activityBar.foreground": fg,
    "activityBar.inactiveForeground": inactiveForeground,
    "activityBar.border": border,
    "activityBarBadge.background": accent,
    "activityBarBadge.foreground": onAccent,
    "titleBar.activeBackground": surfaceRaised,
    "titleBar.activeForeground": fg,
    "titleBar.inactiveBackground": surfaceMuted,
    "titleBar.inactiveForeground": inactiveMuted,
    "statusBar.background": surfaceStrong,
    "statusBar.foreground": onBackground(surfaceStrong),
    "statusBar.border": border,
    "panel.background": surfaceRaised,
    "panel.border": border,
    "panelTitle.activeForeground": fg,
    "panelTitle.inactiveForeground": inactiveForeground,
    "panelTitle.activeBorder": accent,
    "panelSection.border": border,
    "panelSectionHeader.background": surfaceMuted,
    "panelSectionHeader.foreground": fg,
    "list.activeSelectionBackground": selection,
    "list.activeSelectionForeground": onSelection,
    "list.inactiveSelectionBackground": activeLine,
    "list.inactiveSelectionForeground": onBackground(activeLine),
    "list.hoverBackground": listHover,
    "list.hoverForeground": onBackground(listHover),
    "list.focusOutline": accent,
    "quickInput.background": surfaceRaised,
    "quickInput.foreground": fg,
    "quickInputList.focusBackground": selection,
    "quickInputList.focusForeground": onSelection,
    "quickInputTitle.background": surfaceMuted,
    "menu.background": surfaceRaised,
    "menu.foreground": fg,
    "menu.selectionBackground": selection,
    "menu.selectionForeground": onSelection,
    "commandCenter.background": surfaceRaised,
    "commandCenter.foreground": fg,
    "commandCenter.border": border,
    "notificationCenterHeader.background": surfaceMuted,
    "notifications.background": surfaceRaised,
    "notifications.foreground": fg,
    "notifications.border": border,
    "settings.headerForeground": fg,
    "settings.modifiedItemIndicator": accent,
    // Bracket pair colorization — reuse contrast-checked token hues so nesting
    // reads against the same background the rest of the theme is tuned for.
    "editorBracketHighlight.foreground1": accent,
    "editorBracketHighlight.foreground2": tokFunction,
    "editorBracketHighlight.foreground3": tokType,
    "editorBracketHighlight.foreground4": tokString,
    "editorBracketHighlight.foreground5": tokNumber,
    "editorBracketHighlight.foreground6": accentSecondary,
    "editorBracketHighlight.unexpectedBracket.foreground": error,
    "editorBracketMatch.background": `${accent}33`,
    "editorBracketMatch.border": accent,
    // Diagnostics squiggles + gutter / inline marks.
    "editorError.foreground": error,
    "editorWarning.foreground": tokNumber,
    "editorInfo.foreground": accentSecondary,
    "editorHint.foreground": subtleEditor,
    "editorGutter.modifiedBackground": accentSecondary,
    "editorGutter.addedBackground": tokString,
    "editorGutter.deletedBackground": error,
    "editorOverviewRuler.border": border,
    "editorOverviewRuler.modifiedForeground": accentSecondary,
    "editorOverviewRuler.addedForeground": tokString,
    "editorOverviewRuler.deletedForeground": error,
    "editorOverviewRuler.errorForeground": error,
    "editorOverviewRuler.warningForeground": tokNumber,
    // Search / occurrence highlights (translucent so text stays readable).
    "editor.findMatchBackground": `${accent}66`,
    "editor.findMatchHighlightBackground": `${accentSecondary}44`,
    "editor.findRangeHighlightBackground": activeLine,
    "editor.wordHighlightBackground": `${accentSecondary}33`,
    "editor.wordHighlightStrongBackground": `${accent}33`,
    "editor.inactiveSelectionBackground": `${selection.slice(0, 7)}88`,
    "editor.selectionHighlightBackground": `${selection}99`,
    "editor.rangeHighlightBackground": activeLine,
    "editor.hoverHighlightBackground": `${accent}26`,
    "editorWhitespace.foreground": border,
    // Git decorations in the explorer / SCM views.
    "gitDecoration.modifiedResourceForeground": accentSecondary,
    "gitDecoration.addedResourceForeground": tokString,
    "gitDecoration.deletedResourceForeground": error,
    "gitDecoration.untrackedResourceForeground": tokFunction,
    "gitDecoration.ignoredResourceForeground": inactiveForeground,
    "gitDecoration.conflictingResourceForeground": tokNumber,
    "gitDecoration.stageModifiedResourceForeground": accent,
    "gitDecoration.stageDeletedResourceForeground": error,
    // Diff editor (translucent fills layered over the editor background).
    "diffEditor.insertedTextBackground": `${tokString}26`,
    "diffEditor.removedTextBackground": `${error}26`,
    "diffEditor.insertedLineBackground": `${tokString}1a`,
    "diffEditor.removedLineBackground": `${error}1a`,
    "diffEditor.diagonalFill": border,
    // Suggest / autocomplete widget.
    "editorSuggestWidget.background": surfaceRaised,
    "editorSuggestWidget.foreground": fg,
    "editorSuggestWidget.border": border,
    "editorSuggestWidget.selectedBackground": selection,
    "editorSuggestWidget.selectedForeground": onSelection,
    "editorSuggestWidget.highlightForeground": accent,
    "editorSuggestWidget.focusHighlightForeground": accent,
    // Breadcrumbs.
    "breadcrumb.foreground": subtleEditor,
    "breadcrumb.focusForeground": fg,
    "breadcrumb.activeSelectionForeground": accent,
    "breadcrumb.background": bg,
    "breadcrumbPicker.background": surfaceRaised,
    // Minimap.
    "minimap.selectionHighlight": selection,
    "minimap.findMatchHighlight": accent,
    "minimap.errorHighlight": error,
    "minimapGutter.modifiedBackground": accentSecondary,
    "minimapGutter.addedBackground": tokString,
    "minimapGutter.deletedBackground": error,
    // Scrollbar slider (translucent foreground so content shows through).
    "scrollbarSlider.background": `${fg}22`,
    "scrollbarSlider.hoverBackground": `${fg}33`,
    "scrollbarSlider.activeBackground": `${fg}44`,
    // Input validation states.
    "inputValidation.errorBackground": surfaceRaised,
    "inputValidation.errorBorder": error,
    "inputValidation.warningBackground": surfaceRaised,
    "inputValidation.warningBorder": tokNumber,
    "inputValidation.infoBackground": surfaceRaised,
    "inputValidation.infoBorder": accentSecondary,
    // List status foregrounds + drag/drop.
    "list.errorForeground": error,
    "list.warningForeground": tokNumber,
    "list.highlightForeground": accent,
    "list.dropBackground": listHover,
    // Misc surfaces commonly left unset, which is what makes a theme feel "half done".
    "progressBar.background": accent,
    "widget.shadow": "#00000040",
    "sash.hoverBorder": accent,
    "selection.background": `${selection}cc`,
    "editorLink.activeForeground": accent,
    "editorCodeLens.foreground": subtleEditor,
    "editorInlayHint.background": surfaceMuted,
    "editorInlayHint.foreground": subtleMuted,
    "keybindingLabel.background": surfaceMuted,
    "keybindingLabel.foreground": fg,
    "keybindingLabel.border": border,
    "tab.activeModifiedBorder": accentSecondary,
    "tab.unfocusedActiveBackground": surfaceMuted,
    "statusBarItem.hoverBackground": `${fg}1a`,
    "statusBarItem.remoteBackground": accent,
    "statusBarItem.remoteForeground": onAccent,
    "statusBar.debuggingBackground": debuggingBackground,
    "statusBar.debuggingForeground": onBackground(debuggingBackground),
    "panelInput.border": border,
    "terminal.background": bg,
    "terminal.foreground": fg,
    "terminalCursor.foreground": fg,
    "terminalCursor.background": bg,
    "terminal.selectionBackground": selection,
  } satisfies Record<string, string>;
};

const buildTerminalAnsiColors = (theme: Theme): Record<string, string> => {
  const ansi = deriveAnsiPalette(theme);
  return {
    "terminal.background": ansi.background,
    "terminal.foreground": ansi.foreground,
    "terminalCursor.foreground": ansi.cursor,
    "terminalCursor.background": ansi.background,
    "terminal.selectionBackground": theme.ui.selection,
    "terminal.ansiBlack": ansi.black,
    "terminal.ansiRed": ansi.red,
    "terminal.ansiGreen": ansi.green,
    "terminal.ansiYellow": ansi.yellow,
    "terminal.ansiBlue": ansi.blue,
    "terminal.ansiMagenta": ansi.magenta,
    "terminal.ansiCyan": ansi.cyan,
    "terminal.ansiWhite": ansi.white,
    "terminal.ansiBrightBlack": ansi.brightBlack,
    "terminal.ansiBrightRed": ansi.brightRed,
    "terminal.ansiBrightGreen": ansi.brightGreen,
    "terminal.ansiBrightYellow": ansi.brightYellow,
    "terminal.ansiBrightBlue": ansi.brightBlue,
    "terminal.ansiBrightMagenta": ansi.brightMagenta,
    "terminal.ansiBrightCyan": ansi.brightCyan,
    "terminal.ansiBrightWhite": ansi.brightWhite,
  };
};

// Full overlays replace the canvas. More specific rules from the host theme would
// otherwise leave light text on light backgrounds (and vice versa).
const overlayScopes: Partial<Record<TokenKey, string[]>> = {
  keyword: [
    "constant.language",
    "entity.name.tag",
    "markup.heading",
    "markup.bold",
    "markup.italic",
  ],
  property: [
    "support.type.property-name",
    "support.type.vendored.property-name",
    "entity.other.attribute-name",
    "meta.object-literal.key",
    "source.css variable",
  ],
  type: [
    "storage.type.string.go",
    "storage.type.numeric.go",
    "storage.type.boolean.go",
    "storage.type.byte.go",
    "storage.type.rune.go",
    "storage.type.error.go",
    "entity.other.attribute-name.class.css",
    "entity.other.attribute-name.id.css",
    "entity.name.tag.css",
  ],
  string: [
    "markup.inline.raw",
    "support.constant.property-value",
    "support.constant.color",
    "constant.other.color.rgb-value",
  ],
  number: ["keyword.other.unit"],
  variable: ["meta.embedded", "variable.other.constant"],
  operator: ["punctuation.definition.tag"],
};
const tokenScopes = (key: TokenKey, full: boolean) =>
  full ? [...scopeMap[key], ...(overlayScopes[key] ?? [])] : [...scopeMap[key]];

const buildTextMateRules = (theme: Theme, full = false): TextMateRule[] =>
  tokenKeys.map((key) => ({
    scope: tokenScopes(key, full),
    settings: { foreground: theme.tokens[key].color },
  }));

export const buildSettingsPayload = (theme: Theme): SettingsPayload => {
  return {
    "workbench.colorCustomizations": {
      ...buildWorkbenchColorCustomizations(theme),
      ...buildTerminalAnsiColors(theme),
    },
    "editor.tokenColorCustomizations": {
      textMateRules: buildTextMateRules(theme, true),
    },
    "editor.semanticTokenColorCustomizations": {
      enabled: true,
      rules: buildSemanticTokenRules(theme),
    },
    "editor.fontFamily": `'${theme.typography.editorFontFamily}', 'SF Mono', Consolas, monospace`,
    "editor.fontSize": theme.typography.editorFontSize,
    "editor.lineHeight": Math.round(
      theme.typography.editorLineHeight * theme.typography.editorFontSize,
    ),
    "editor.fontLigatures": theme.typography.editorLigatures,
    "terminal.integrated.fontFamily": `'${theme.typography.terminalFontFamily}', 'SF Mono', monospace`,
    "terminal.integrated.fontSize": theme.typography.terminalFontSize,
    "terminal.integrated.lineHeight": theme.typography.terminalLineHeight,
  };
};

export const buildSettingsSnippet = (theme: Theme) =>
  JSON.stringify(buildSettingsPayload(theme), null, 2);

export const buildVsCodeThemeJson = (theme: Theme) => ({
  name: theme.name,
  type: inferColorScheme(theme.ui.background),
  semanticHighlighting: true,
  colors: {
    ...buildWorkbenchColorCustomizations(theme),
    ...buildTerminalAnsiColors(theme),
  },
  tokenColors: buildTextMateRules(theme),
  semanticTokenColors: buildSemanticTokenRules(theme),
});

export type FineTuneUiRole = keyof Theme["ui"];

export type FineTuneRoleKey = `ui.${FineTuneUiRole}` | `token.${TokenKey}`;

type FineTuneRoleInput = FineTuneRoleKey | FineTuneUiRole | TokenKey | string;

type FineTuneSettingsPatch = Partial<
  Pick<
    SettingsPayload,
    | "workbench.colorCustomizations"
    | "editor.tokenColorCustomizations"
    | "editor.semanticTokenColorCustomizations"
  >
>;

const FINE_TUNE_UI_COLOR_KEYS: Readonly<Record<FineTuneUiRole, string>> = Object.freeze({
  background: "editor.background",
  foreground: "editor.foreground",
  selection: "editor.selectionBackground",
  activeLine: "editor.lineHighlightBackground",
});

const FINE_TUNE_UI_ROLES: readonly FineTuneUiRole[] = Object.freeze([
  "background",
  "foreground",
  "selection",
  "activeLine",
]);

const SEMANTIC_KEYS_BY_TOKEN: Readonly<Record<TokenKey, readonly string[]>> = Object.freeze({
  keyword: ["keyword"],
  string: ["string"],
  number: ["number"],
  comment: ["comment"],
  type: ["type", "class", "interface", "enum"],
  function: ["function", "method"],
  variable: ["variable", "parameter"],
  operator: ["operator"],
  property: ["property"],
  error: [],
});

const UI_ROLE_BY_VSCODE_KEY: Readonly<Record<string, FineTuneUiRole>> = Object.freeze({
  "editor.background": "background",
  "editor.foreground": "foreground",
  "editor.selectionBackground": "selection",
  "editor.lineHighlightBackground": "activeLine",
});

const TOKEN_KEY_SET = new Set<string>(tokenKeys);
const UI_ROLE_SET = new Set<string>(FINE_TUNE_UI_ROLES);

const normalizeFineTuneRole = (input: string): FineTuneRoleKey | null => {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("ui.")) {
    const role = trimmed.slice(3);
    return UI_ROLE_SET.has(role) ? (`ui.${role}` as FineTuneRoleKey) : null;
  }

  if (trimmed.startsWith("token.")) {
    const token = trimmed.slice(6);
    return TOKEN_KEY_SET.has(token) ? (`token.${token}` as FineTuneRoleKey) : null;
  }

  if (UI_ROLE_SET.has(trimmed)) {
    return `ui.${trimmed}` as FineTuneRoleKey;
  }

  if (Object.prototype.hasOwnProperty.call(UI_ROLE_BY_VSCODE_KEY, trimmed)) {
    return `ui.${UI_ROLE_BY_VSCODE_KEY[trimmed]}` as FineTuneRoleKey;
  }

  if (TOKEN_KEY_SET.has(trimmed)) {
    return `token.${trimmed}` as FineTuneRoleKey;
  }

  return null;
};

const normalizeComparableColor = (color: string): string =>
  normalizeHexStrict(color) ?? color.trim().toLowerCase();

export const getChangedFineTuneRoles = (
  sourceTheme: Theme,
  editingTheme: Theme,
): FineTuneRoleKey[] => {
  const changed: FineTuneRoleKey[] = [];

  for (const uiRole of FINE_TUNE_UI_ROLES) {
    if (
      normalizeComparableColor(sourceTheme.ui[uiRole]) !==
      normalizeComparableColor(editingTheme.ui[uiRole])
    ) {
      changed.push(`ui.${uiRole}`);
    }
  }

  for (const tokenKey of tokenKeys) {
    if (
      normalizeComparableColor(sourceTheme.tokens[tokenKey].color) !==
      normalizeComparableColor(editingTheme.tokens[tokenKey].color)
    ) {
      changed.push(`token.${tokenKey}`);
    }
  }

  return changed;
};

export const areThemesColorEqual = (a: Theme, b: Theme): boolean =>
  getChangedFineTuneRoles(a, b).length === 0;

export const hasFineTunePatchEntries = (patch: FineTuneSettingsPatch): boolean => {
  const workbenchCount = patch["workbench.colorCustomizations"]
    ? Object.keys(patch["workbench.colorCustomizations"]).length
    : 0;
  const textMateCount = patch["editor.tokenColorCustomizations"]?.textMateRules?.length ?? 0;
  const semanticCount = patch["editor.semanticTokenColorCustomizations"]?.rules
    ? Object.keys(patch["editor.semanticTokenColorCustomizations"].rules).length
    : 0;
  return workbenchCount > 0 || textMateCount > 0 || semanticCount > 0;
};

export const buildFineTuneSettingsPatch = (
  sourceTheme: Theme,
  editingTheme: Theme,
  previousChangedRoles?: Iterable<FineTuneRoleInput>,
): FineTuneSettingsPatch => {
  const includedRoles = new Set<FineTuneRoleKey>(
    getChangedFineTuneRoles(sourceTheme, editingTheme),
  );

  if (previousChangedRoles) {
    for (const rawRole of previousChangedRoles) {
      const normalized = normalizeFineTuneRole(rawRole);
      if (normalized) {
        includedRoles.add(normalized);
      }
    }
  }

  const workbenchColors: Record<string, string> = {};
  for (const uiRole of FINE_TUNE_UI_ROLES) {
    if (!includedRoles.has(`ui.${uiRole}`)) continue;
    workbenchColors[FINE_TUNE_UI_COLOR_KEYS[uiRole]] = normalizeComparableColor(
      editingTheme.ui[uiRole],
    );
  }

  const full =
    includedRoles.has("ui.background") &&
    tokenKeys.every((key) => includedRoles.has(`token.${key}`));
  const textMateRules: TextMateRule[] = [];
  const semanticRules: Record<string, { foreground: string }> = {};

  for (const tokenKey of tokenKeys) {
    if (!includedRoles.has(`token.${tokenKey}`)) continue;
    const foreground = normalizeComparableColor(editingTheme.tokens[tokenKey].color);
    textMateRules.push({
      scope: tokenScopes(tokenKey, full),
      settings: { foreground },
    });

    for (const semanticKey of SEMANTIC_KEYS_BY_TOKEN[tokenKey]) {
      semanticRules[semanticKey] = { foreground };
    }
  }

  const patch: FineTuneSettingsPatch = {};
  if (Object.keys(workbenchColors).length > 0) {
    patch["workbench.colorCustomizations"] = workbenchColors;
  }
  if (textMateRules.length > 0) {
    patch["editor.tokenColorCustomizations"] = { textMateRules };
  }
  if (Object.keys(semanticRules).length > 0) {
    patch["editor.semanticTokenColorCustomizations"] = {
      enabled: true,
      rules: semanticRules,
    };
  }

  return patch;
};
