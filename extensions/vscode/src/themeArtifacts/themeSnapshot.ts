import * as fs from "node:fs/promises";
import * as path from "node:path";

import {
  parseJsonc as parseJsoncText,
  stripJsonc as stripJsonCommentsAndTrailingCommas,
} from "../protocol/jsonc";
import { BASE_COLOR_THEME } from "./themeApply";

const MAX_THEME_INCLUDE_DEPTH = 16;

export type LoadedThemeDoc = {
  colors: Record<string, unknown>;
  tokenColors: Record<string, unknown>[];
  semanticTokenColors: Record<string, unknown>;
};

type ThemeContribution = {
  label?: string;
  id?: string;
  uiTheme?: string;
  path?: string;
};

export type ThemeExtension = {
  extensionId?: string;
  extensionName?: string;
  extensionPath: string;
  themes: ThemeContribution[];
};

type LoadThemeDocumentOptions = {
  allowedRootDir?: string;
  maxDepth?: number;
};

type ThemeWorkbenchConfig = {
  colorTheme?: string;
  colorCustomizations?: unknown;
};

type ThemeEditorConfig = {
  tokenColorCustomizations?: unknown;
  semanticTokenColorCustomizations?: unknown;
  fontFamily?: string;
  fontSize?: number;
  lineHeight?: number;
  fontLigatures?: boolean;
};

type ThemeTerminalConfig = {
  fontFamily?: string;
  fontSize?: number;
  lineHeight?: number;
};

const EMPTY_THEME_DOC: LoadedThemeDoc = {
  colors: {},
  tokenColors: [],
  semanticTokenColors: {},
};

const SHORTHAND_TOKEN_SCOPES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  comments: ["comment", "punctuation.definition.comment"],
  strings: ["string"],
  keywords: ["keyword", "storage.type", "storage.modifier"],
  numbers: ["constant.numeric"],
  types: ["entity.name.type", "entity.name.class", "support.type", "support.class"],
  functions: ["entity.name.function", "support.function"],
  variables: ["variable", "entity.name.variable"],
});

const TM_THEME_GLOBAL_COLOR_MAP: Readonly<Record<string, string>> = Object.freeze({
  background: "editor.background",
  foreground: "editor.foreground",
  selection: "editor.selectionBackground",
  lineHighlight: "editor.lineHighlightBackground",
  caret: "editorCursor.foreground",
  invisibles: "editorWhitespace.foreground",
  gutter: "editorGutter.background",
  gutterForeground: "editorLineNumber.foreground",
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const sanitizeTextMateRules = (value: unknown): Record<string, unknown>[] => {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is Record<string, unknown> => isRecord(entry));
};

const sanitizeSemanticRules = (value: unknown): Record<string, unknown> => {
  if (!isRecord(value)) return {};
  return value;
};

const USABLE_HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const isUsableHexColor = (value: unknown): boolean =>
  typeof value === "string" && USABLE_HEX_COLOR_RE.test(value.trim());

const hasLoadedThemeData = (doc: LoadedThemeDoc): boolean => {
  for (const value of Object.values(doc.colors)) {
    if (isUsableHexColor(value)) return true;
  }
  for (const rule of doc.tokenColors) {
    if (isRecord(rule.settings) && isUsableHexColor(rule.settings.foreground)) {
      return true;
    }
  }
  for (const value of Object.values(doc.semanticTokenColors)) {
    if (isUsableHexColor(value)) return true;
    if (isRecord(value) && isUsableHexColor(value.foreground)) return true;
  }
  return false;
};

const stripWinExtendedPrefix = (input: string): string =>
  input.startsWith("\\\\?\\") ? input.slice(4) : input;

const isRealPathStrictlyWithinRoot = (realCandidate: string, realRoot: string): boolean => {
  const normalizedRoot = stripWinExtendedPrefix(realRoot);
  const normalizedCandidate = stripWinExtendedPrefix(realCandidate);
  const relative = path.relative(normalizedRoot, normalizedCandidate);
  return (
    relative !== "" &&
    relative !== "." &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !relative.startsWith("../") &&
    !relative.startsWith("..\\") &&
    !path.isAbsolute(relative)
  );
};

/**
 * Resolve canonical realpath and verify strict containment inside allowedRootDir
 * (blocking both lexical `..` traversal and symlinks pointing outside the extension root).
 */
const resolveCanonicalPathWithinRoot = async (
  candidatePath: string,
  allowedRootDir?: string,
): Promise<string> => {
  const resolvedCandidate = path.resolve(candidatePath);
  const realCandidate = await fs.realpath(resolvedCandidate);
  if (allowedRootDir) {
    const realRoot = await fs.realpath(path.resolve(allowedRootDir));
    if (!isRealPathStrictlyWithinRoot(realCandidate, realRoot)) {
      throw new Error(`Theme file path escapes allowed extension root: ${candidatePath}`);
    }
  }
  return realCandidate;
};

export { parseJsoncText, stripJsonCommentsAndTrailingCommas };

const decodeXmlEntities = (value: string): string =>
  value.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (_match, entity: string) => {
    if (entity === "amp") return "&";
    if (entity === "lt") return "<";
    if (entity === "gt") return ">";
    if (entity === "quot") return '"';
    if (entity === "apos") return "'";
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    }
    if (entity.startsWith("#")) {
      const code = parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    }
    return "";
  });

const parseXmlPlistValue = (rawXml: string): unknown => {
  const stripped = rawXml
    .replace(/^\uFEFF/, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "");

  type ContainerFrame =
    | { kind: "plist" }
    | { kind: "dict"; obj: Record<string, unknown>; pendingKey: string | null }
    | { kind: "array"; arr: unknown[] };

  const stack: ContainerFrame[] = [];
  let rootValue: unknown = undefined;
  let sawClosedPlist = false;

  const ensureInsideOpenPlist = () => {
    if (sawClosedPlist || stack.length === 0 || stack[0]?.kind !== "plist") {
      throw new SyntaxError("Malformed plist: element outside <plist> root");
    }
  };

  const attachValue = (val: unknown) => {
    const top = stack[stack.length - 1];
    if (!top) {
      throw new SyntaxError("Malformed plist: value outside <plist> root");
    }
    if (top.kind === "plist") {
      if (rootValue !== undefined) {
        throw new SyntaxError("Malformed plist: multiple root values inside <plist>");
      }
      rootValue = val;
      return;
    }
    if (top.kind === "array") {
      top.arr.push(val);
      return;
    }
    if (top.pendingKey === null) {
      throw new SyntaxError("Malformed plist: value without preceding <key> in <dict>");
    }
    top.obj[top.pendingKey] = val;
    top.pendingKey = null;
  };

  const tagRegex = /<\s*(\/)?\s*([A-Za-z0-9_:-]+)(?:\s+[^<>]*?)?\s*(\/)?\s*>/g;
  let pos = 0;

  while (pos < stripped.length) {
    tagRegex.lastIndex = pos;
    const match = tagRegex.exec(stripped);
    if (!match) {
      if (stripped.indexOf("<", pos) !== -1) {
        throw new SyntaxError("Malformed plist: truncated tag");
      }
      break;
    }

    const isClose = Boolean(match[1]);
    const tag = match[2].toLowerCase();
    const isSelfClose = Boolean(match[3]);
    pos = tagRegex.lastIndex;

    if (tag === "plist") {
      if (isClose) {
        const frame = stack.pop();
        if (!frame || frame.kind !== "plist") {
          throw new SyntaxError("Malformed plist: mismatched </plist>");
        }
        sawClosedPlist = true;
      } else if (isSelfClose) {
        if (stack.length !== 0 || sawClosedPlist) {
          throw new SyntaxError("Malformed plist: nested or duplicate <plist>");
        }
        sawClosedPlist = true;
      } else {
        if (stack.length !== 0 || sawClosedPlist) {
          throw new SyntaxError("Malformed plist: nested or duplicate <plist>");
        }
        stack.push({ kind: "plist" });
      }
      continue;
    }

    ensureInsideOpenPlist();

    if (tag === "dict") {
      if (isClose) {
        const frame = stack.pop();
        if (!frame || frame.kind !== "dict") {
          throw new SyntaxError("Malformed plist: mismatched </dict>");
        }
        if (frame.pendingKey !== null) {
          throw new SyntaxError("Malformed plist: dangling <key> without value");
        }
        attachValue(frame.obj);
      } else if (isSelfClose) {
        attachValue({});
      } else {
        stack.push({ kind: "dict", obj: {}, pendingKey: null });
      }
      continue;
    }

    if (tag === "array") {
      if (isClose) {
        const frame = stack.pop();
        if (!frame || frame.kind !== "array") {
          throw new SyntaxError("Malformed plist: mismatched </array>");
        }
        attachValue(frame.arr);
      } else if (isSelfClose) {
        attachValue([]);
      } else {
        stack.push({ kind: "array", arr: [] });
      }
      continue;
    }

    if (tag === "true") {
      if (isClose) {
        throw new SyntaxError("Malformed plist: unexpected </true>");
      }
      attachValue(true);
      continue;
    }

    if (tag === "false") {
      if (isClose) {
        throw new SyntaxError("Malformed plist: unexpected </false>");
      }
      attachValue(false);
      continue;
    }

    if (
      tag === "key" ||
      tag === "string" ||
      tag === "integer" ||
      tag === "real" ||
      tag === "data"
    ) {
      if (isClose) {
        throw new SyntaxError(`Malformed plist: unexpected closing </${tag}>`);
      }
      let text = "";
      if (!isSelfClose) {
        const closeToken = `</${tag}>`;
        const closeIdx = stripped.toLowerCase().indexOf(closeToken, pos);
        if (closeIdx === -1) {
          throw new SyntaxError(`Malformed plist: unclosed <${tag}>`);
        }
        const rawInner = stripped.slice(pos, closeIdx);
        if (rawInner.includes("<")) {
          throw new SyntaxError(`Malformed plist: unexpected '<' inside <${tag}>`);
        }
        text = decodeXmlEntities(rawInner);
        pos = closeIdx + closeToken.length;
      }

      if (tag === "key") {
        const top = stack[stack.length - 1];
        if (!top || top.kind !== "dict") {
          throw new SyntaxError("Malformed plist: <key> outside <dict>");
        }
        if (top.pendingKey !== null) {
          throw new SyntaxError("Malformed plist: consecutive <key> without value");
        }
        top.pendingKey = text.trim();
      } else if (tag === "integer" || tag === "real") {
        const num = Number(text.trim());
        attachValue(Number.isFinite(num) ? num : text.trim());
      } else {
        attachValue(text);
      }
    }
  }

  if (stack.length > 0 || !sawClosedPlist) {
    throw new SyntaxError("Malformed plist: unclosed or missing </plist>");
  }
  return rootValue;
};

export const parseTmThemePlist = (rawXml: string): LoadedThemeDoc => {
  const root = parseXmlPlistValue(rawXml);
  if (!isRecord(root)) {
    throw new SyntaxError("Invalid .tmTheme plist: root must be a <dict>");
  }

  const rawSettings = Array.isArray(root.settings) ? root.settings : [];
  const colors: Record<string, unknown> = {};
  const tokenColors: Record<string, unknown>[] = [];

  for (const entry of rawSettings) {
    if (!isRecord(entry) || !isRecord(entry.settings)) continue;
    const scope = typeof entry.scope === "string" ? entry.scope.trim() : "";

    if (!scope) {
      for (const [tmKey, vsKey] of Object.entries(TM_THEME_GLOBAL_COLOR_MAP)) {
        const val = entry.settings[tmKey];
        if (typeof val === "string" && val.trim().length > 0) {
          colors[vsKey] = val.trim();
        }
      }
      continue;
    }

    const rule: Record<string, unknown> = {
      scope,
      settings: entry.settings,
    };
    if (typeof entry.name === "string" && entry.name.trim().length > 0) {
      rule.name = entry.name.trim();
    }
    tokenColors.push(rule);
  }

  return {
    colors,
    tokenColors,
    semanticTokenColors: {},
  };
};

const isLikelyTmTheme = (filePath: string, raw: string): boolean => {
  if (filePath.toLowerCase().endsWith(".tmtheme")) return true;
  const trimmed = raw.replace(/^\uFEFF/, "").trimStart();
  return (
    trimmed.startsWith("<?xml") ||
    trimmed.startsWith("<!DOCTYPE plist") ||
    trimmed.startsWith("<plist")
  );
};

const readThemeFileRaw = async (filePath: string): Promise<string> => fs.readFile(filePath, "utf8");

const resolveTokenColors = async (
  value: unknown,
  rootDir: string,
  allowedRootDir?: string,
): Promise<{ colors: Record<string, unknown>; tokenColors: Record<string, unknown>[] }> => {
  if (Array.isArray(value)) {
    return { colors: {}, tokenColors: sanitizeTextMateRules(value) };
  }

  if (typeof value !== "string" || !value.trim()) {
    return { colors: {}, tokenColors: [] };
  }

  let realTokenPath: string;
  try {
    realTokenPath = await resolveCanonicalPathWithinRoot(
      path.resolve(rootDir, value.trim()),
      allowedRootDir,
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes("escapes allowed extension root")) {
      return { colors: {}, tokenColors: [] };
    }
    throw error;
  }

  const raw = await readThemeFileRaw(realTokenPath);
  if (isLikelyTmTheme(realTokenPath, raw)) {
    const tmDoc = parseTmThemePlist(raw);
    return { colors: tmDoc.colors, tokenColors: tmDoc.tokenColors };
  }
  const parsed = parseJsoncText(raw);
  if (!Array.isArray(parsed)) {
    throw new SyntaxError(`Referenced tokenColors file must be a JSON array: ${value}`);
  }
  return { colors: {}, tokenColors: sanitizeTextMateRules(parsed) };
};

export const loadThemeDocument = async (
  filePath: string,
  seen = new Set<string>(),
  options?: LoadThemeDocumentOptions,
  depth = 0,
): Promise<LoadedThemeDoc> => {
  const maxDepth = options?.maxDepth ?? MAX_THEME_INCLUDE_DEPTH;
  if (depth > maxDepth) {
    return EMPTY_THEME_DOC;
  }

  let realPath: string;
  try {
    realPath = await resolveCanonicalPathWithinRoot(filePath, options?.allowedRootDir);
  } catch (error) {
    if (depth === 0) {
      throw error;
    }
    return EMPTY_THEME_DOC;
  }

  if (seen.has(realPath)) {
    return EMPTY_THEME_DOC;
  }

  const nextSeen = new Set(seen);
  nextSeen.add(realPath);

  let raw: string;
  try {
    raw = await readThemeFileRaw(realPath);
  } catch (error) {
    if (depth === 0) {
      throw error;
    }
    return EMPTY_THEME_DOC;
  }

  if (isLikelyTmTheme(realPath, raw)) {
    let tmDoc: LoadedThemeDoc;
    try {
      tmDoc = parseTmThemePlist(raw);
    } catch (error) {
      if (depth === 0) {
        throw error;
      }
      return EMPTY_THEME_DOC;
    }
    if (depth === 0 && !hasLoadedThemeData(tmDoc)) {
      throw new Error(`Theme file contains no color or token definitions: ${filePath}`);
    }
    return tmDoc;
  }

  let parsed: unknown;
  try {
    parsed = parseJsoncText(raw);
  } catch (error) {
    if (depth === 0) {
      throw error;
    }
    return EMPTY_THEME_DOC;
  }

  if (!isRecord(parsed)) {
    if (depth === 0) {
      throw new Error(`Theme file must parse to a JSON object: ${filePath}`);
    }
    return EMPTY_THEME_DOC;
  }

  const doc = parsed;
  const rootDir = path.dirname(realPath);
  const includeValue =
    typeof doc.include === "string" && doc.include.trim().length > 0 ? doc.include.trim() : null;
  const base = includeValue
    ? await loadThemeDocument(path.resolve(rootDir, includeValue), nextSeen, options, depth + 1)
    : EMPTY_THEME_DOC;

  const resolvedTokens = await resolveTokenColors(
    doc.tokenColors,
    rootDir,
    options?.allowedRootDir,
  );

  const merged: LoadedThemeDoc = {
    colors: {
      ...base.colors,
      ...resolvedTokens.colors,
      ...(isRecord(doc.colors) ? doc.colors : {}),
    },
    tokenColors: [...base.tokenColors, ...resolvedTokens.tokenColors],
    semanticTokenColors: {
      ...base.semanticTokenColors,
      ...(isRecord(doc.semanticTokenColors) ? doc.semanticTokenColors : {}),
    },
  };

  if (depth === 0 && !hasLoadedThemeData(merged)) {
    throw new Error(`Theme file contains no color or token definitions: ${filePath}`);
  }

  return merged;
};

const findThemeContribution = (themeName: string, extensions: ThemeExtension[]) => {
  for (const extension of extensions) {
    for (const theme of extension.themes) {
      if (typeof theme.path !== "string") continue;
      if (theme.label === themeName || theme.id === themeName) {
        return {
          extensionPath: extension.extensionPath,
          themePath: theme.path,
        };
      }
    }
  }

  return null;
};

const isThemeScopeKey = (key: string): boolean => /^(\[[^\]]+\])+$/.test(key);

const matchesThemeSegment = (segment: string, themeName: string): boolean => {
  if (segment === themeName) return true;
  if (!segment.includes("*")) return false;
  const escaped = segment.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`).test(themeName);
};

const matchesThemeScopeKey = (key: string, themeName: string): boolean => {
  if (!isThemeScopeKey(key)) return false;
  const segments = Array.from(key.matchAll(/\[([^\]]+)\]/g), (m) => m[1]);
  return segments.some((segment) => matchesThemeSegment(segment, themeName));
};

const extractMatchingThemeScopedBlocks = (
  input: Record<string, unknown>,
  themeName: string,
): Record<string, unknown>[] => {
  const blocks: Record<string, unknown>[] = [];
  for (const [key, value] of Object.entries(input)) {
    if (!matchesThemeScopeKey(key, themeName)) continue;
    if (isRecord(value)) {
      blocks.push(value);
    }
  }
  return blocks;
};

export const mergeMatchingThemeScopedMaps = (
  input: Record<string, unknown>,
  themeName: string,
): Record<string, unknown> => {
  const merged: Record<string, unknown> = {};
  for (const block of extractMatchingThemeScopedBlocks(input, themeName)) {
    Object.assign(merged, block);
  }
  return merged;
};

const stripThemeScopedBlocks = (input: Record<string, unknown>): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (isThemeScopeKey(key)) continue;
    out[key] = value;
  }
  return out;
};

const extractShorthandTokenRules = (input: Record<string, unknown>): Record<string, unknown>[] => {
  const rules: Record<string, unknown>[] = [];
  for (const [key, scopes] of Object.entries(SHORTHAND_TOKEN_SCOPES)) {
    const value = input[key];
    if (typeof value === "string" && value.trim().length > 0) {
      rules.push({
        scope: [...scopes],
        settings: { foreground: value.trim() },
      });
    } else if (isRecord(value)) {
      const settings: Record<string, unknown> = {};
      if (typeof value.foreground === "string" && value.foreground.trim().length > 0) {
        settings.foreground = value.foreground.trim();
      }
      if (typeof value.fontStyle === "string") {
        settings.fontStyle = value.fontStyle;
      }
      if (Object.keys(settings).length > 0) {
        rules.push({
          scope: [...scopes],
          settings,
        });
      }
    }
  }
  return rules;
};

export const buildCurrentThemeSnapshot = async ({
  extensions,
  workbench,
  editor,
  terminal,
}: {
  extensions: ThemeExtension[];
  workbench: ThemeWorkbenchConfig;
  editor: ThemeEditorConfig;
  terminal: ThemeTerminalConfig;
}) => {
  const currentThemeName =
    typeof workbench.colorTheme === "string" && workbench.colorTheme.trim().length > 0
      ? workbench.colorTheme.trim()
      : BASE_COLOR_THEME;
  const themeContribution = findThemeContribution(currentThemeName, extensions);
  const baseTheme = themeContribution
    ? await loadThemeDocument(
        path.resolve(themeContribution.extensionPath, themeContribution.themePath),
        new Set<string>(),
        { allowedRootDir: themeContribution.extensionPath },
      )
    : EMPTY_THEME_DOC;

  const rawWorkbenchOverrides = isRecord(workbench.colorCustomizations)
    ? workbench.colorCustomizations
    : {};
  const workbenchOverrides = {
    ...stripThemeScopedBlocks(rawWorkbenchOverrides),
    ...mergeMatchingThemeScopedMaps(rawWorkbenchOverrides, currentThemeName),
  };

  const rawTokenOverrides = isRecord(editor.tokenColorCustomizations)
    ? editor.tokenColorCustomizations
    : {};
  const scopedTokenBlocks = extractMatchingThemeScopedBlocks(rawTokenOverrides, currentThemeName);
  const scopedTokenRules: Record<string, unknown>[] = [];
  for (const block of scopedTokenBlocks) {
    scopedTokenRules.push(...extractShorthandTokenRules(block));
    scopedTokenRules.push(...sanitizeTextMateRules(block.textMateRules));
  }

  const rawSemanticOverrides = isRecord(editor.semanticTokenColorCustomizations)
    ? editor.semanticTokenColorCustomizations
    : {};
  const scopedSemanticBlocks = extractMatchingThemeScopedBlocks(
    rawSemanticOverrides,
    currentThemeName,
  );
  const mergedScopedSemanticRules: Record<string, unknown> = {};
  for (const block of scopedSemanticBlocks) {
    Object.assign(mergedScopedSemanticRules, sanitizeSemanticRules(block.rules));
  }

  return {
    name: `${currentThemeName} (Current)`,
    colors: {
      ...baseTheme.colors,
      ...workbenchOverrides,
    },
    tokenColors: [
      ...baseTheme.tokenColors,
      ...extractShorthandTokenRules(rawTokenOverrides),
      ...sanitizeTextMateRules(rawTokenOverrides.textMateRules),
      ...scopedTokenRules,
    ],
    semanticTokenColors: {
      ...baseTheme.semanticTokenColors,
      ...sanitizeSemanticRules(rawSemanticOverrides.rules),
      ...mergedScopedSemanticRules,
    },
    "editor.fontFamily": editor.fontFamily,
    "editor.fontSize": editor.fontSize,
    "editor.lineHeight": editor.lineHeight,
    "editor.fontLigatures": editor.fontLigatures,
    "terminal.integrated.fontFamily": terminal.fontFamily,
    "terminal.integrated.fontSize": terminal.fontSize,
    "terminal.integrated.lineHeight": terminal.lineHeight,
  };
};

export const buildThemeDocumentSnapshot = async ({
  label,
  themeFilePath,
  extensionRootPath,
}: {
  label: string;
  themeFilePath: string;
  extensionRootPath?: string;
}) => {
  const doc = await loadThemeDocument(
    themeFilePath,
    new Set<string>(),
    extensionRootPath ? { allowedRootDir: extensionRootPath } : undefined,
  );
  return {
    name: label,
    colors: doc.colors,
    tokenColors: doc.tokenColors,
    semanticTokenColors: doc.semanticTokenColors,
  };
};
