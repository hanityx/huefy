import * as path from "node:path";
import { BASE_COLOR_THEME } from "./themeApply";
import {
  buildThemeDocumentSnapshot,
  loadThemeDocument,
  type LoadedThemeDoc,
} from "./themeSnapshot";

type InstalledThemePreview = {
  kind: "dark" | "light";
  bg: string;
  fg: string;
  keyword: string;
  function: string;
  string: string;
  number: string;
  comment: string;
  type: string;
  variable: string;
  operator: string;
  property: string;
  error: string;
  rolesFound: number;
};

type InstalledThemeEntry = {
  id: string;
  label: string;
  uiTheme?: string;
  extensionId: string;
  extensionName?: string;
  isActive?: boolean;
  preview?: InstalledThemePreview;
};

export type InstalledThemeContribution = {
  id?: unknown;
  label?: unknown;
  uiTheme?: unknown;
  path?: unknown;
};

export type InstalledThemeExtensionSource = {
  extensionId: string;
  extensionName?: string;
  extensionPath: string;
  themes: InstalledThemeContribution[];
};

type ResolvedInstalledTheme = InstalledThemeEntry & {
  extensionPath: string;
  themeFilePath: string;
  contributionId?: string;
};

type TokenSlot =
  | "keyword"
  | "function"
  | "string"
  | "number"
  | "comment"
  | "type"
  | "variable"
  | "operator"
  | "property"
  | "error";

const FALLBACK_DARK_PREVIEW: Omit<InstalledThemePreview, "rolesFound"> = Object.freeze({
  kind: "dark",
  bg: "#121418",
  fg: "#dde1e7",
  keyword: "#8ab4f8",
  function: "#5fd4d0",
  string: "#b5e28a",
  number: "#ffb36b",
  comment: "#8a94a2",
  type: "#f2cf7a",
  variable: "#dde1e7",
  operator: "#94a0b2",
  property: "#c8d0da",
  error: "#ff7a85",
});

const FALLBACK_LIGHT_PREVIEW: Omit<InstalledThemePreview, "rolesFound"> = Object.freeze({
  kind: "light",
  bg: "#ffffff",
  fg: "#181c24",
  keyword: "#2952c7",
  function: "#00838f",
  string: "#2e7d32",
  number: "#b3261e",
  comment: "#5c6470",
  type: "#6a3fc2",
  variable: "#181c24",
  operator: "#5c636e",
  property: "#3a4452",
  error: "#c62828",
});

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const parseHexRgba = (raw: string): { r: number; g: number; b: number; alpha: number } | null => {
  const trimmed = raw.trim();
  const hex6 = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
  if (hex6) {
    const n = parseInt(hex6[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, alpha: 1 };
  }
  const hex8 = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})$/.exec(trimmed);
  if (hex8) {
    const n = parseInt(hex8[1], 16);
    return {
      r: (n >> 16) & 255,
      g: (n >> 8) & 255,
      b: n & 255,
      alpha: parseInt(hex8[2], 16) / 255,
    };
  }
  const hex3 = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(trimmed);
  if (hex3) {
    return {
      r: parseInt(hex3[1] + hex3[1], 16),
      g: parseInt(hex3[2] + hex3[2], 16),
      b: parseInt(hex3[3] + hex3[3], 16),
      alpha: 1,
    };
  }
  const hex4 = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(trimmed);
  if (hex4) {
    return {
      r: parseInt(hex4[1] + hex4[1], 16),
      g: parseInt(hex4[2] + hex4[2], 16),
      b: parseInt(hex4[3] + hex4[3], 16),
      alpha: parseInt(hex4[4] + hex4[4], 16) / 255,
    };
  }
  return null;
};

const toHex = (r: number, g: number, b: number): string => {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    "#" +
    clamp(r).toString(16).padStart(2, "0") +
    clamp(g).toString(16).padStart(2, "0") +
    clamp(b).toString(16).padStart(2, "0")
  );
};

const normalizeAndCompositeHex = (raw: unknown, backgroundHex: string): string | null => {
  if (typeof raw !== "string") return null;
  const fg = parseHexRgba(raw);
  if (!fg) return null;
  if (fg.alpha >= 0.999) {
    return toHex(fg.r, fg.g, fg.b);
  }
  const bg = parseHexRgba(backgroundHex);
  if (!bg) {
    return toHex(fg.r, fg.g, fg.b);
  }
  const a = fg.alpha;
  return toHex(fg.r * a + bg.r * (1 - a), fg.g * a + bg.g * (1 - a), fg.b * a + bg.b * (1 - a));
};

const isLightHex = (hex: string): boolean => {
  const rgb = parseHexRgba(hex);
  if (!rgb) return false;
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
  return lum > 0.179;
};

const isLightHint = (uiTheme?: string, label?: string): boolean => {
  if (uiTheme === "vs" || uiTheme === "hc-light") return true;
  if (uiTheme === "vs-dark" || uiTheme === "hc-black") return false;
  return Boolean(label && /\blight\b/i.test(label));
};

const classifyTextMateScope = (scope: string): TokenSlot | null => {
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

const classifySemanticRule = (ruleKey: string): TokenSlot | null => {
  const base = ruleKey.trim().toLowerCase().split(":")[0].split(".")[0];
  if (!base) return null;
  if (base === "keyword" || base === "modifier") return "keyword";
  if (base === "string" || base === "regexp") return "string";
  if (base === "comment") return "comment";
  if (
    base === "type" ||
    base === "class" ||
    base === "interface" ||
    base === "struct" ||
    base === "enum" ||
    base === "typeparam" ||
    base === "typeparameter"
  ) {
    return "type";
  }
  if (base === "function" || base === "method" || base === "macro") return "function";
  if (base === "property" || base === "enummember") return "property";
  if (base === "variable" || base === "parameter") return "variable";
  if (base === "operator") return "operator";
  if (base === "number") return "number";
  return null;
};

const toScopeList = (scope: unknown): string[] => {
  if (Array.isArray(scope)) {
    return scope.flatMap((entry) =>
      typeof entry === "string" ? entry.split(",").map((part) => part.trim()) : [],
    );
  }
  if (typeof scope === "string") {
    return scope.split(",").map((part) => part.trim());
  }
  return [];
};

const extractSemanticForeground = (value: unknown): string | null => {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const fg = (value as { foreground?: unknown }).foreground;
    if (typeof fg === "string") return fg;
  }
  return null;
};

const extractInstalledThemePreview = (
  doc: LoadedThemeDoc,
  uiTheme?: string,
  label?: string,
): InstalledThemePreview => {
  const foundRoles = new Set<string>();

  const rawBg = doc.colors["editor.background"];
  const parsedBg = typeof rawBg === "string" ? parseHexRgba(rawBg) : null;
  const resolvedBg = parsedBg ? toHex(parsedBg.r, parsedBg.g, parsedBg.b) : null;
  const kind: "dark" | "light" = resolvedBg
    ? isLightHex(resolvedBg)
      ? "light"
      : "dark"
    : isLightHint(uiTheme, label)
      ? "light"
      : "dark";

  const base = kind === "light" ? FALLBACK_LIGHT_PREVIEW : FALLBACK_DARK_PREVIEW;
  const preview: InstalledThemePreview = {
    ...base,
    ...(uiTheme === "hc-black" ? { bg: "#000000", fg: "#ffffff" } : {}),
    ...(uiTheme === "hc-light" ? { bg: "#ffffff", fg: "#292929" } : {}),
    rolesFound: 0,
  };

  if (resolvedBg) {
    preview.bg = resolvedBg;
    foundRoles.add("ui.background");
  }

  const fgHex = normalizeAndCompositeHex(doc.colors["editor.foreground"], preview.bg);
  if (fgHex) {
    preview.fg = fgHex;
    foundRoles.add("ui.foreground");
  }
  if (normalizeAndCompositeHex(doc.colors["editor.selectionBackground"], preview.bg)) {
    foundRoles.add("ui.selection");
  }
  if (normalizeAndCompositeHex(doc.colors["editor.lineHighlightBackground"], preview.bg)) {
    foundRoles.add("ui.activeLine");
  }

  for (const rule of doc.tokenColors) {
    const settings =
      rule.settings && typeof rule.settings === "object" && !Array.isArray(rule.settings)
        ? (rule.settings as { foreground?: unknown })
        : null;
    const hex = settings ? normalizeAndCompositeHex(settings.foreground, preview.bg) : null;
    if (!hex) continue;
    for (const scope of toScopeList(rule.scope)) {
      const slot = classifyTextMateScope(scope);
      if (!slot) continue;
      preview[slot] = hex;
      foundRoles.add(`token.${slot}`);
    }
  }

  for (const [scopeKey, value] of Object.entries(doc.semanticTokenColors)) {
    const slot = classifySemanticRule(scopeKey);
    if (!slot) continue;
    const rawFg = extractSemanticForeground(value);
    const hex = normalizeAndCompositeHex(rawFg, preview.bg);
    if (!hex) continue;
    preview[slot] = hex;
    foundRoles.add(`token.${slot}`);
  }

  preview.rolesFound = foundRoles.size;
  return preview;
};

const resolveSafeThemePath = (extensionPath: string, rawThemePath: string): string | null => {
  if (!isNonEmptyString(extensionPath) || !isNonEmptyString(rawThemePath)) {
    return null;
  }
  const rootDir = path.resolve(extensionPath);
  const normalizedThemePath = rawThemePath.replace(/\\/g, path.sep);
  const resolved = path.resolve(rootDir, normalizedThemePath);
  const relative = path.relative(rootDir, resolved);
  if (
    !relative ||
    relative === "." ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    relative.startsWith("../") ||
    relative.startsWith("..\\") ||
    path.isAbsolute(relative)
  ) {
    return null;
  }
  return resolved;
};

const resolveInstalledThemesInternal = (
  extensions: readonly InstalledThemeExtensionSource[],
  activeColorTheme?: string,
): ResolvedInstalledTheme[] => {
  const activeName = isNonEmptyString(activeColorTheme)
    ? activeColorTheme.trim()
    : BASE_COLOR_THEME;

  const byKey = new Map<string, ResolvedInstalledTheme>();

  for (const extension of extensions) {
    if (!isNonEmptyString(extension.extensionId) || !isNonEmptyString(extension.extensionPath)) {
      continue;
    }
    const extensionId = extension.extensionId.trim();
    const extensionName = isNonEmptyString(extension.extensionName)
      ? extension.extensionName.trim()
      : undefined;

    for (const rawTheme of extension.themes) {
      if (!rawTheme || typeof rawTheme !== "object" || Array.isArray(rawTheme)) continue;
      if (!isNonEmptyString(rawTheme.path)) continue;

      const contributionId = isNonEmptyString(rawTheme.id) ? rawTheme.id.trim() : undefined;
      const label = isNonEmptyString(rawTheme.label) ? rawTheme.label.trim() : contributionId;
      if (!label) continue;

      const themeFilePath = resolveSafeThemePath(extension.extensionPath, rawTheme.path);
      if (!themeFilePath) continue;

      const uiTheme = isNonEmptyString(rawTheme.uiTheme) ? rawTheme.uiTheme.trim() : undefined;
      const id = `${extensionId}::${contributionId ?? label}`;
      const dedupeKey = id.toLowerCase();
      const isActive = label === activeName || contributionId === activeName;

      const candidate: ResolvedInstalledTheme = {
        id,
        label,
        extensionId,
        ...(uiTheme ? { uiTheme } : {}),
        ...(extensionName ? { extensionName } : {}),
        isActive,
        extensionPath: extension.extensionPath,
        themeFilePath,
        ...(contributionId ? { contributionId } : {}),
      };

      const existing = byKey.get(dedupeKey);
      if (!existing || (!existing.isActive && candidate.isActive)) {
        byKey.set(dedupeKey, candidate);
      }
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    const labelCmp = a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
    if (labelCmp !== 0) return labelCmp;
    const extCmp = a.extensionId.localeCompare(b.extensionId, undefined, { sensitivity: "base" });
    if (extCmp !== 0) return extCmp;
    return a.id.localeCompare(b.id, undefined, { sensitivity: "base" });
  });
};

export const listInstalledThemes = (
  extensions: readonly InstalledThemeExtensionSource[],
  activeColorTheme?: string,
): InstalledThemeEntry[] =>
  resolveInstalledThemesInternal(extensions, activeColorTheme).map((entry) => ({
    id: entry.id,
    label: entry.label,
    extensionId: entry.extensionId,
    ...(entry.uiTheme ? { uiTheme: entry.uiTheme } : {}),
    ...(entry.extensionName ? { extensionName: entry.extensionName } : {}),
    ...(entry.isActive ? { isActive: true } : { isActive: false }),
  }));

export const resolveActiveInstalledTheme = (
  extensions: readonly InstalledThemeExtensionSource[],
  activeColorTheme?: string,
): InstalledThemeEntry | null => {
  const active = listInstalledThemes(extensions, activeColorTheme).find((entry) => entry.isActive);
  return active ?? null;
};

export const listInstalledThemesWithPreviews = async (
  extensions: readonly InstalledThemeExtensionSource[],
  activeColorTheme?: string,
): Promise<InstalledThemeEntry[]> => {
  const resolved = resolveInstalledThemesInternal(extensions, activeColorTheme);
  return Promise.all(
    resolved.map(async (entry): Promise<InstalledThemeEntry> => {
      let preview: InstalledThemePreview | undefined;
      try {
        const doc = await loadThemeDocument(entry.themeFilePath, new Set<string>(), {
          allowedRootDir: entry.extensionPath,
        });
        preview = extractInstalledThemePreview(doc, entry.uiTheme, entry.label);
      } catch {
        // Broken or unreadable theme file stays honest: no fabricated swatches, 0/14 roles.
        const fallback = isLightHint(entry.uiTheme, entry.label)
          ? FALLBACK_LIGHT_PREVIEW
          : FALLBACK_DARK_PREVIEW;
        preview = { ...fallback, rolesFound: 0 };
      }

      return {
        id: entry.id,
        label: entry.label,
        extensionId: entry.extensionId,
        ...(entry.uiTheme ? { uiTheme: entry.uiTheme } : {}),
        ...(entry.extensionName ? { extensionName: entry.extensionName } : {}),
        ...(entry.isActive ? { isActive: true } : { isActive: false }),
        preview,
      };
    }),
  );
};

const findInstalledThemeById = (
  themeId: string,
  extensions: readonly InstalledThemeExtensionSource[],
  activeColorTheme?: string,
): ResolvedInstalledTheme | null => {
  if (!isNonEmptyString(themeId)) return null;
  const target = themeId.trim();
  const resolved = resolveInstalledThemesInternal(extensions, activeColorTheme);

  const exactId = resolved.find((entry) => entry.id === target);
  if (exactId) return exactId;

  const byContributionId = resolved.find((entry) => entry.contributionId === target);
  if (byContributionId) return byContributionId;

  const byLabel = resolved.find((entry) => entry.label === target);
  return byLabel ?? null;
};

export const buildInstalledThemeSnapshot = async ({
  themeId,
  extensions,
  activeColorTheme,
}: {
  themeId: string;
  extensions: readonly InstalledThemeExtensionSource[];
  activeColorTheme?: string;
}) => {
  const match = findInstalledThemeById(themeId, extensions, activeColorTheme);
  if (!match) {
    throw new Error(`Installed theme not found: ${themeId}`);
  }

  const snapshot = await buildThemeDocumentSnapshot({
    label: match.label,
    themeFilePath: match.themeFilePath,
    extensionRootPath: match.extensionPath,
  });
  return {
    ...snapshot,
    ...(match.uiTheme ? { uiTheme: match.uiTheme } : {}),
  };
};
