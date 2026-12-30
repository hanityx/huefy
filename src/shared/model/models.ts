import { SURFACE_DEFAULTS } from "./surfaceDefaults.js";

export type TokenKey =
  | "keyword"
  | "string"
  | "number"
  | "comment"
  | "type"
  | "function"
  | "variable"
  | "operator"
  | "property"
  | "error";

export type ThemeAppearance = "dark" | "light";
export type PortableSourceRole = "background" | "selection" | "comment";
export type PortableSourceEdits = Partial<Record<PortableSourceRole, string>>;

type TokenColor = {
  color: string;
};

export type ThemeRole = keyof Theme["ui"] | TokenKey;

export type Theme = {
  name: string;
  /** An imported mode describes its own canvas, not a replacement background. */
  appearanceHint?: { mode: ThemeAppearance; background: string };
  ui: {
    background: string;
    foreground: string;
    selection: string;
    activeLine: string;
  };
  typography: {
    editorFontFamily: string;
    editorFontSize: number;
    editorLineHeight: number;
    editorLigatures: boolean;
    terminalFontFamily: string;
    terminalFontSize: number;
    terminalLineHeight: number;
  };
  tokens: Record<TokenKey, TokenColor>;
  meta: {
    createdAt: number;
    updatedAt: number;
    pinId?: string;
    lockedRoles?: readonly ThemeRole[];
    paletteBase?: Pick<Theme, "name" | "ui" | "tokens" | "appearanceHint">;
    portableSource?: { id: string; edits: PortableSourceEdits };
  };
};

export type TextMateRule = {
  scope: string[];
  settings: { foreground: string };
};

export const tokenKeys = Object.freeze<TokenKey[]>([
  "keyword",
  "string",
  "number",
  "comment",
  "type",
  "function",
  "variable",
  "operator",
  "property",
  "error",
]);

export const themeRoles: readonly ThemeRole[] = Object.freeze([
  "background",
  "foreground",
  "selection",
  "activeLine",
  ...tokenKeys,
]);

export const isTokenRole = (role: ThemeRole): role is TokenKey =>
  tokenKeys.includes(role as TokenKey);

const NO_LOCKS: readonly ThemeRole[] = Object.freeze([]);

export const lockedRolesOf = (theme: Theme): readonly ThemeRole[] =>
  theme.meta?.lockedRoles ?? NO_LOCKS;

export const withLockedRoles = (theme: Theme, roles: readonly ThemeRole[]): Theme => {
  const next = themeRoles.filter((role) => roles.includes(role));
  const meta = { ...theme.meta };
  if (next.length) meta.lockedRoles = next;
  else delete meta.lockedRoles;
  return { ...theme, meta };
};

export const sameLocks = (left: Theme, right: Theme): boolean => {
  const a = lockedRolesOf(left);
  const b = lockedRolesOf(right);
  return a === b || (a.every((role) => b.includes(role)) && b.every((role) => a.includes(role)));
};

export const MAX_PIN_COUNT = 10;
export const MAX_HISTORY_COUNT = 100;

export const resolveTokenKey = (input: string): TokenKey =>
  tokenKeys.find((key) => key === input) ?? "keyword";

export const scopeMap: Record<TokenKey, string[]> = {
  keyword: [
    "keyword",
    "keyword.control",
    "keyword.control.conditional",
    "keyword.control.flow",
    "keyword.control.loop",
    "keyword.control.import",
    "keyword.control.export",
    "storage.type",
    "storage.modifier",
  ],
  string: ["string", "string.quoted", "meta.string"],
  number: ["constant.numeric", "meta.number"],
  comment: ["comment", "punctuation.definition.comment"],
  type: ["entity.name.type", "support.type"],
  function: ["entity.name.function", "support.function"],
  variable: ["variable", "variable.other.readwrite"],
  operator: ["keyword.operator", "meta.operator"],
  property: ["variable.other.property", "meta.property"],
  error: ["invalid", "invalid.illegal"],
};

export const createThemeMeta = (now = Date.now()) => ({
  createdAt: now,
  updatedAt: now,
});

export const appearanceHint = (mode: unknown, background: unknown): Theme["appearanceHint"] =>
  (mode === "dark" || mode === "light") &&
  typeof background === "string" &&
  /^#[0-9a-f]{6}$/i.test(background)
    ? { mode, background: background.toLowerCase() }
    : undefined;

export const cloneTheme = (theme: Theme): Theme => ({
  name: theme.name,
  ...(theme.appearanceHint && { appearanceHint: theme.appearanceHint }),
  ui: { ...theme.ui },
  typography: { ...theme.typography },
  tokens: tokenKeys.reduce(
    (acc, key) => {
      acc[key] = { ...theme.tokens[key] };
      return acc;
    },
    {} as Theme["tokens"],
  ),
  meta: {
    ...theme.meta,
    ...(theme.meta.lockedRoles?.length ? { lockedRoles: [...theme.meta.lockedRoles] } : {}),
  },
});

// Keep comparison colors with the draft, never the imported document or another snapshot.
export const withPaletteBase = (theme: Theme, original = theme): Theme => {
  const { name, ui, tokens, appearanceHint } = cloneTheme(original);
  return { ...theme, meta: { ...theme.meta, paletteBase: { name, ui, tokens, appearanceHint } } };
};

// Pins and stock palettes intentionally do not inherit the active raw source.
export const withoutPortableSource = (theme: Theme): Theme => {
  if (!theme.meta.portableSource) return theme;
  const meta = { ...theme.meta };
  delete meta.portableSource;
  return { ...theme, meta };
};

export const touchTheme = (theme: Theme, updatedAt = Date.now()): Theme => ({
  ...cloneTheme(theme),
  meta: { ...theme.meta, updatedAt },
});

export const defaultTheme: Theme = {
  name: "Huefy",
  ui: {
    ...SURFACE_DEFAULTS.dark,
    foreground: "#dce4f0",
  },
  typography: {
    editorFontFamily: "Geist Mono",
    editorFontSize: 15,
    editorLineHeight: 1.6,
    editorLigatures: true,
    terminalFontFamily: "Geist Mono",
    terminalFontSize: 14,
    terminalLineHeight: 1.2,
  },
  tokens: {
    keyword: { color: "#7cd4c6" },
    string: { color: "#a8dadc" },
    number: { color: "#f1faee" },
    comment: { color: "#8a94a2" },
    type: { color: "#ee5a6f" },
    function: { color: "#f7b731" },
    variable: { color: "#dfe8f5" },
    operator: { color: "#dfe8f5" },
    property: { color: "#9cdcfe" },
    error: { color: "#ff6b6b" },
  },
  meta: createThemeMeta(),
};

export const referenceSeed: Theme = {
  name: "Reference Theme",
  ui: {
    background: "#1e1e1e",
    foreground: "#d4d4d4",
    selection: "#264f78",
    activeLine: "#2d2d30",
  },
  typography: {
    editorFontFamily: "Geist Mono",
    editorFontSize: 14,
    editorLineHeight: 1.55,
    editorLigatures: true,
    terminalFontFamily: "Geist Mono",
    terminalFontSize: 13,
    terminalLineHeight: 1.15,
  },
  tokens: {
    keyword: { color: "#569cd6" },
    string: { color: "#ce9178" },
    number: { color: "#b5cea8" },
    comment: { color: "#6a9955" },
    type: { color: "#4ec9b0" },
    function: { color: "#dcdcaa" },
    variable: { color: "#9cdcfe" },
    operator: { color: "#d4d4d4" },
    property: { color: "#9cdcfe" },
    error: { color: "#f44747" },
  },
  meta: createThemeMeta(),
};
