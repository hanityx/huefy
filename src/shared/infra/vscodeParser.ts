import {
  parseJsonc as parseVsCodeJsonc,
  stripJsonc as stripJsoncCommentsAndTrailingCommas,
} from "../../../extensions/vscode/src/protocol/jsonc";
import { hexToRgb01, normalizeHex, rgb01ToHex } from "@/shared/domain/colorEngine";
import { hostColorScheme } from "@/shared/infra/colorMode";
import {
  appearanceHint,
  cloneTheme,
  lockedRolesOf,
  touchTheme,
  type Theme,
  type TokenKey,
} from "@/shared/model/models";

type TokenRule = {
  scope?: unknown;
  settings?: { foreground?: unknown };
};

type ParsedVsCodeTheme = {
  type?: unknown;
  uiTheme?: unknown;
  name?: unknown;
  colors?: unknown;
  tokenColors?: unknown;
  semanticTokenColors?: unknown;
  "editor.fontFamily"?: unknown;
  "editor.fontSize"?: unknown;
  "editor.lineHeight"?: unknown;
  "editor.fontLigatures"?: unknown;
  "terminal.integrated.fontFamily"?: unknown;
  "terminal.integrated.fontSize"?: unknown;
  "terminal.integrated.lineHeight"?: unknown;
};

type UiColorRoleKey = keyof Theme["ui"];

const UI_COLOR_KEY_BY_ROLE: Readonly<Record<UiColorRoleKey, string>> = Object.freeze({
  background: "editor.background",
  foreground: "editor.foreground",
  selection: "editor.selectionBackground",
  activeLine: "editor.lineHighlightBackground",
});

export { parseVsCodeJsonc, stripJsoncCommentsAndTrailingCommas };

export const classifyTextMateScope = (scope: string): TokenKey | null => {
  const normalized = scope.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized.includes("keyword.operator") || normalized.includes("operator")) {
    return "operator";
  }
  if (normalized.includes("keyword")) return "keyword";
  if (normalized.includes("string")) return "string";
  if (normalized.includes("comment")) return "comment";
  if (
    normalized.includes("type") ||
    normalized.includes("entity.name.class") ||
    normalized.includes("support.class") ||
    normalized.includes("entity.name.struct") ||
    normalized.includes("entity.name.interface") ||
    normalized.includes("entity.name.enum")
  ) {
    return "type";
  }
  if (normalized.includes("function") || normalized.includes("method")) return "function";
  if (normalized.includes("property") || normalized.includes("member")) return "property";
  if (normalized.includes("variable")) return "variable";
  if (normalized.includes("number") || normalized.includes("constant")) return "number";
  if (normalized.includes("invalid") || normalized.includes("error")) return "error";
  return null;
};

export const classifySemanticTokenRule = (scope: string): TokenKey | null => {
  const normalized = scope.trim().toLowerCase();
  if (!normalized) return null;
  const withoutLanguage = normalized.split(":")[0] ?? "";
  const base = withoutLanguage.split(".")[0] ?? "";

  if (base === "keyword") return "keyword";
  if (base === "string") return "string";
  if (base === "number" || base === "enummember") return "number";
  if (base === "comment") return "comment";
  if (
    base === "type" ||
    base === "class" ||
    base === "interface" ||
    base === "enum" ||
    base === "struct" ||
    base === "typeparameter"
  ) {
    return "type";
  }
  if (base === "function" || base === "method") return "function";
  if (base === "variable" || base === "parameter") return "variable";
  if (base === "property") return "property";
  if (base === "operator") return "operator";
  return null;
};

const toScopeList = (scope: unknown): string[] => {
  if (typeof scope === "string") {
    return scope
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }
  if (!Array.isArray(scope)) return [];
  return scope
    .filter((item): item is string => typeof item === "string")
    .flatMap((item) => item.split(","))
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
};

const readStringRecordField = (input: unknown, key: string): string | undefined => {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  if (!Object.prototype.hasOwnProperty.call(input, key)) return undefined;
  const value = (input as Record<string, unknown>)[key];
  return typeof value === "string" ? value : undefined;
};

const readTrimmedStringField = (input: unknown, key: string): string | undefined => {
  const value = readStringRecordField(input, key);
  return value && value.trim() ? value.trim() : undefined;
};

const readNumberField = (input: unknown, key: string): number | undefined => {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const value = (input as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
};

const readBooleanField = (input: unknown, key: string): boolean | undefined => {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const value = (input as Record<string, unknown>)[key];
  return typeof value === "boolean" ? value : undefined;
};

const isTokenRule = (input: unknown): input is TokenRule =>
  Boolean(input) && typeof input === "object" && !Array.isArray(input);

const stripPrimaryFontFamily = (value: string | undefined) =>
  value?.split(",")[0]?.replace(/^['"]|['"]$/g, "");

const extractSemanticForeground = (value: unknown): string | null => {
  if (typeof value === "string" && value.trim().length > 0) {
    return value;
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const foreground = (value as { foreground?: unknown }).foreground;
    if (typeof foreground === "string" && foreground.trim().length > 0) {
      return foreground;
    }
  }
  return null;
};

const parseAlphaHex = (raw: string): { rgbHex: string; alpha: number } | null => {
  const trimmed = raw.trim();
  const hex8 = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})$/.exec(trimmed);
  if (hex8) {
    return {
      rgbHex: `#${hex8[1]}`,
      alpha: parseInt(hex8[2], 16) / 255,
    };
  }
  const hex4 = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(trimmed);
  if (hex4) {
    return {
      rgbHex: `#${hex4[1]}${hex4[1]}${hex4[2]}${hex4[2]}${hex4[3]}${hex4[3]}`,
      alpha: parseInt(`${hex4[4]}${hex4[4]}`, 16) / 255,
    };
  }
  return null;
};

const compositeColorOverBackground = (
  incoming: string,
  background: string,
  fallback: string,
): string => {
  const alphaHex = parseAlphaHex(incoming);
  if (!alphaHex || alphaHex.alpha >= 0.999) {
    return normalizeHex(incoming, fallback);
  }
  const fg = hexToRgb01(alphaHex.rgbHex);
  const bg = hexToRgb01(background);
  if (!fg || !bg) {
    return normalizeHex(incoming, fallback);
  }
  const a = alphaHex.alpha;
  return rgb01ToHex({
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
  });
};

// Always bind directly by explicit TokenKey — never reverse-map by RGB/HEX color value.
const applyImportedTokenColor = (next: Theme, key: TokenKey, foreground: string) => {
  if (lockedRolesOf(next).includes(key)) return;
  const current = next.tokens[key];
  next.tokens[key] = {
    ...current,
    color: compositeColorOverBackground(foreground, next.ui.background, current.color),
  };
};

// Always bind directly by explicit UI role key — never reverse-map by RGB/HEX color value.
const applyUiColors = (next: Theme, parsed: ParsedVsCodeTheme) => {
  const locks = lockedRolesOf(next);
  const incomingBg = readStringRecordField(parsed.colors, UI_COLOR_KEY_BY_ROLE.background);
  if (incomingBg !== undefined && !locks.includes("background")) {
    next.ui.background = normalizeHex(incomingBg, next.ui.background);
  }

  const overlayRoles: readonly Exclude<UiColorRoleKey, "background">[] = [
    "foreground",
    "selection",
    "activeLine",
  ];

  for (const roleKey of overlayRoles) {
    if (locks.includes(roleKey)) continue;
    const vsCodeColorKey = UI_COLOR_KEY_BY_ROLE[roleKey];
    const incoming = readStringRecordField(parsed.colors, vsCodeColorKey);
    if (incoming === undefined) continue;
    next.ui[roleKey] = compositeColorOverBackground(incoming, next.ui.background, next.ui[roleKey]);
  }
};

const applyTextMateTokenRules = (next: Theme, parsed: ParsedVsCodeTheme) => {
  const tokenColors = Array.isArray(parsed.tokenColors)
    ? parsed.tokenColors.filter(isTokenRule)
    : [];

  tokenColors.forEach((rule) => {
    const foreground = rule.settings?.foreground;
    if (typeof foreground !== "string" || !foreground) return;

    toScopeList(rule.scope).forEach((scope) => {
      const key = classifyTextMateScope(scope);
      if (!key) return;
      applyImportedTokenColor(next, key, foreground);
    });
  });
};

const applySemanticTokenRules = (next: Theme, parsed: ParsedVsCodeTheme) => {
  if (
    !parsed.semanticTokenColors ||
    typeof parsed.semanticTokenColors !== "object" ||
    Array.isArray(parsed.semanticTokenColors)
  ) {
    return;
  }

  Object.entries(parsed.semanticTokenColors as Record<string, unknown>).forEach(
    ([scope, value]) => {
      const key = classifySemanticTokenRule(scope);
      if (!key) return;

      const foreground = extractSemanticForeground(value);
      if (!foreground) return;

      applyImportedTokenColor(next, key, foreground);
    },
  );
};

const applyTypography = (next: Theme, parsed: ParsedVsCodeTheme) => {
  next.typography.editorFontFamily =
    stripPrimaryFontFamily(readTrimmedStringField(parsed, "editor.fontFamily")) ??
    next.typography.editorFontFamily;

  next.typography.editorFontSize =
    readNumberField(parsed, "editor.fontSize") ?? next.typography.editorFontSize;

  const editorLineHeight = readNumberField(parsed, "editor.lineHeight");
  if (editorLineHeight) {
    next.typography.editorLineHeight =
      editorLineHeight > 4
        ? Number((editorLineHeight / next.typography.editorFontSize).toFixed(2))
        : editorLineHeight;
  }

  next.typography.editorLigatures =
    readBooleanField(parsed, "editor.fontLigatures") ?? next.typography.editorLigatures;

  next.typography.terminalFontFamily =
    stripPrimaryFontFamily(readTrimmedStringField(parsed, "terminal.integrated.fontFamily")) ??
    next.typography.terminalFontFamily;

  next.typography.terminalFontSize =
    readNumberField(parsed, "terminal.integrated.fontSize") ?? next.typography.terminalFontSize;

  next.typography.terminalLineHeight =
    readNumberField(parsed, "terminal.integrated.lineHeight") ?? next.typography.terminalLineHeight;
};

// Both import validation and the picker count only convertible colors. A
// role repeated across TextMate and semantic scopes must count just once.
function* convertibleRoles(value: unknown): Generator<string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const parsed = value as ParsedVsCodeTheme;
  const isColor = (color: unknown) =>
    typeof color === "string" &&
    /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color.trim());

  for (const key of Object.values(UI_COLOR_KEY_BY_ROLE)) {
    if (isColor(readStringRecordField(parsed.colors, key))) yield key;
  }
  if (Array.isArray(parsed.tokenColors)) {
    for (const rule of parsed.tokenColors) {
      if (!isTokenRule(rule) || !isColor(rule.settings?.foreground)) continue;
      for (const scope of toScopeList(rule.scope)) {
        const role = classifyTextMateScope(scope);
        if (role) yield role;
      }
    }
  }
  const semantic = parsed.semanticTokenColors;
  if (!semantic || typeof semantic !== "object" || Array.isArray(semantic)) return;
  for (const [scope, rule] of Object.entries(semantic)) {
    const role = classifySemanticTokenRule(scope);
    if (role && isColor(extractSemanticForeground(rule))) yield role;
  }
}

export const hasConvertibleVsCodePalette = (value: unknown): boolean =>
  !convertibleRoles(value).next().done;

export const countVsCodeThemeRoles = (value: unknown): number =>
  new Set(convertibleRoles(value)).size;

export const parseVsCodeThemeValue = (
  parsedRaw: unknown,
  current: Theme,
  hostHint?: string,
): Theme => {
  const parsed: ParsedVsCodeTheme =
    parsedRaw && typeof parsedRaw === "object" ? (parsedRaw as ParsedVsCodeTheme) : {};
  const next = cloneTheme(current);

  if (typeof parsed.name === "string" && parsed.name.trim()) {
    next.name = parsed.name.trim();
  }

  applyUiColors(next, parsed);
  next.appearanceHint = appearanceHint(
    hostColorScheme(parsed.uiTheme ?? hostHint) ?? parsed.type,
    next.ui.background,
  );
  applyTextMateTokenRules(next, parsed);
  applySemanticTokenRules(next, parsed);
  applyTypography(next, parsed);

  return touchTheme(next);
};

export const parseVsCodeTheme = (raw: string, current: Theme): Theme => {
  try {
    return parseVsCodeThemeValue(parseVsCodeJsonc(raw), current);
  } catch {
    return touchTheme(cloneTheme(current));
  }
};
