// One wire format for the extension host, webview cache and pinned variants.
// This module also runs in the sandboxed webview; keep it free of Node and VS Code imports.
export const MAX_STUDIO_DRAFT_BYTES = 128 * 1024;
export const MAX_STUDIO_SAVED_VARIANTS = 10;

const TOKEN_KEYS = [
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
] as const;

type TokenKey = (typeof TOKEN_KEYS)[number];

export const UI_KEYS = ["background", "foreground", "selection", "activeLine"] as const;
const THEME_ROLES = [...UI_KEYS, ...TOKEN_KEYS] as const;
export type StoredThemeRole = (typeof THEME_ROLES)[number];
const THEME_ROLE_SET: ReadonlySet<string> = new Set(THEME_ROLES);

export type StoredTheme = {
  appearanceHint?: { mode: "dark" | "light"; background: string };
  name: string;
  ui: Record<(typeof UI_KEYS)[number], string>;
  typography: {
    editorFontFamily: string;
    editorFontSize: number;
    editorLineHeight: number;
    editorLigatures: boolean;
    terminalFontFamily: string;
    terminalFontSize: number;
    terminalLineHeight: number;
  };
  tokens: Record<TokenKey, { color: string }>;
  meta: {
    createdAt: number;
    updatedAt: number;
    lockedRoles?: readonly StoredThemeRole[];
  };
};

/** Replays the locks changed from `base` to `edited`; every other role keeps its `latest` lock. */
export const mergeLockedRoles = (
  base: readonly StoredThemeRole[] = [],
  edited: readonly StoredThemeRole[] = [],
  latest: readonly StoredThemeRole[] = [],
): StoredThemeRole[] =>
  THEME_ROLES.filter((role) =>
    (base.includes(role) === edited.includes(role) ? latest : edited).includes(role),
  );

export type StoredSourceKind = "active" | "installed" | "sample" | "default";

export type StoredStudioDraftVariant = {
  id: string;
  name: string;
  theme: StoredTheme;
  sourceTheme?: StoredTheme;
  sourceLabel?: string;
  sourceId?: string;
  sourceKind?: StoredSourceKind;
  updatedAt: number;
};

export type StoredStudioDraftPayload = {
  version: 1;
  sourceTheme: StoredTheme;
  editingTheme: StoredTheme;
  sourceLabel?: string;
  sourceId?: string;
  sourceKind?: StoredSourceKind;
  savedVariants?: StoredStudioDraftVariant[];
  updatedAt: number;
  revision?: number;
  baseRevision?: number;
};

export type StudioDraftValidationResult =
  { ok: true; draft: StoredStudioDraftPayload } | { ok: false; error: string };

const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export const isPlainObject = (input: unknown): input is Record<string, unknown> =>
  Boolean(input) && typeof input === "object" && !Array.isArray(input);

const normalizeHex = (input: unknown): string | null => {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return null;
  if (trimmed.length === 4) {
    const raw = trimmed.slice(1).toLowerCase();
    return `#${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`;
  }
  return trimmed.toLowerCase();
};

const isName = (input: unknown): input is string =>
  typeof input === "string" && input.length <= 160 && input.trim() !== "";

export const validateTheme = (input: unknown): StoredTheme | null => {
  if (!isPlainObject(input)) return null;
  if (!isName(input.name)) {
    return null;
  }
  if (
    !isPlainObject(input.ui) ||
    !isPlainObject(input.tokens) ||
    !isPlainObject(input.typography)
  ) {
    return null;
  }
  if (!isPlainObject(input.meta)) return null;

  const ui = {} as StoredTheme["ui"];
  for (const key of UI_KEYS) {
    const color = normalizeHex(input.ui[key]);
    if (!color) return null;
    ui[key] = color;
  }

  const tokens = {} as StoredTheme["tokens"];
  const legacyLocked: StoredThemeRole[] = [];
  for (const key of TOKEN_KEYS) {
    const rawToken = input.tokens[key];
    if (!isPlainObject(rawToken)) return null;
    const color = normalizeHex(rawToken.color);
    if (!color) return null;
    if (rawToken.locked !== undefined && typeof rawToken.locked !== "boolean") return null;
    if (rawToken.locked === true) legacyLocked.push(key);
    tokens[key] = { color };
  }

  const rawTypo = input.typography;
  if (
    typeof rawTypo.editorFontFamily !== "string" ||
    rawTypo.editorFontFamily.length > 200 ||
    typeof rawTypo.editorFontSize !== "number" ||
    !Number.isFinite(rawTypo.editorFontSize) ||
    typeof rawTypo.editorLineHeight !== "number" ||
    !Number.isFinite(rawTypo.editorLineHeight) ||
    typeof rawTypo.editorLigatures !== "boolean" ||
    typeof rawTypo.terminalFontFamily !== "string" ||
    rawTypo.terminalFontFamily.length > 200 ||
    typeof rawTypo.terminalFontSize !== "number" ||
    !Number.isFinite(rawTypo.terminalFontSize) ||
    typeof rawTypo.terminalLineHeight !== "number" ||
    !Number.isFinite(rawTypo.terminalLineHeight)
  ) {
    return null;
  }

  const rawMeta = input.meta;
  if (
    typeof rawMeta.createdAt !== "number" ||
    !Number.isFinite(rawMeta.createdAt) ||
    typeof rawMeta.updatedAt !== "number" ||
    !Number.isFinite(rawMeta.updatedAt)
  ) {
    return null;
  }

  let lockedRoles: StoredThemeRole[] | undefined;
  if (rawMeta.lockedRoles !== undefined) {
    if (!Array.isArray(rawMeta.lockedRoles)) return null;
    const valid = new Set<StoredThemeRole>();
    for (const role of rawMeta.lockedRoles) {
      if (typeof role !== "string" || !THEME_ROLE_SET.has(role)) return null;
      valid.add(role as StoredThemeRole);
    }
    if (valid.size > 0) lockedRoles = THEME_ROLES.filter((role) => valid.has(role));
  } else if (legacyLocked.length > 0) {
    lockedRoles = legacyLocked;
  }

  const hint = input.appearanceHint;
  const background = isPlainObject(hint) && normalizeHex(hint.background);
  return {
    name: input.name.trim(),
    ...(background && (hint.mode === "light" || hint.mode === "dark")
      ? { appearanceHint: { mode: hint.mode, background } }
      : {}),
    ui,
    typography: {
      editorFontFamily: rawTypo.editorFontFamily,
      editorFontSize: rawTypo.editorFontSize,
      editorLineHeight: rawTypo.editorLineHeight,
      editorLigatures: rawTypo.editorLigatures,
      terminalFontFamily: rawTypo.terminalFontFamily,
      terminalFontSize: rawTypo.terminalFontSize,
      terminalLineHeight: rawTypo.terminalLineHeight,
    },
    tokens,
    meta: {
      createdAt: rawMeta.createdAt,
      updatedAt: rawMeta.updatedAt,
      ...(lockedRoles ? { lockedRoles } : {}),
    },
  };
};

const normalizeSourceKind = (input: unknown): StoredSourceKind | undefined =>
  input === "active" || input === "installed" || input === "sample" || input === "default"
    ? input
    : undefined;

export const validateSavedVariant = (input: unknown): StoredStudioDraftVariant | null => {
  if (!isPlainObject(input)) return null;
  if (!isName(input.id)) {
    return null;
  }
  if (!isName(input.name)) {
    return null;
  }
  if (typeof input.updatedAt !== "number" || !Number.isFinite(input.updatedAt)) {
    return null;
  }
  const theme = validateTheme(input.theme);
  if (!theme) return null;

  let sourceTheme: StoredTheme | undefined;
  if (input.sourceTheme !== undefined) {
    const validated = validateTheme(input.sourceTheme);
    if (!validated) return null;
    sourceTheme = validated;
  }

  return {
    id: input.id.trim(),
    name: input.name.trim(),
    theme,
    ...(sourceTheme ? { sourceTheme } : {}),
    ...(sourceTheme &&
    typeof input.sourceLabel === "string" &&
    input.sourceLabel.length <= 200 &&
    input.sourceLabel.trim()
      ? { sourceLabel: input.sourceLabel.trim() }
      : {}),
    ...(sourceTheme &&
    typeof input.sourceId === "string" &&
    input.sourceId.length <= 240 &&
    input.sourceId.trim()
      ? { sourceId: input.sourceId.trim() }
      : {}),
    ...(sourceTheme && normalizeSourceKind(input.sourceKind)
      ? { sourceKind: normalizeSourceKind(input.sourceKind) }
      : {}),
    updatedAt: input.updatedAt,
  };
};

const validRevision = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

const utf8 = new TextEncoder();

export const validateStudioDraft = (
  input: unknown,
  maxBytes = MAX_STUDIO_DRAFT_BYTES,
): StudioDraftValidationResult => {
  if (!isPlainObject(input)) {
    return { ok: false, error: "Invalid studio draft payload" };
  }
  if (input.version !== 1) {
    return { ok: false, error: "Unsupported studio draft version" };
  }
  if (typeof input.updatedAt !== "number" || !Number.isFinite(input.updatedAt)) {
    return { ok: false, error: "Invalid studio draft timestamp" };
  }

  const sourceTheme = validateTheme(input.sourceTheme);
  const editingTheme = validateTheme(input.editingTheme);
  if (!sourceTheme || !editingTheme) {
    return { ok: false, error: "Invalid studio draft theme schema" };
  }

  let sourceLabel: string | undefined;
  if (input.sourceLabel !== undefined) {
    if (typeof input.sourceLabel !== "string" || input.sourceLabel.length > 200) {
      return { ok: false, error: "Invalid studio draft sourceLabel" };
    }
    if (input.sourceLabel.trim()) {
      sourceLabel = input.sourceLabel.trim();
    }
  }

  let sourceId: string | undefined;
  if (input.sourceId !== undefined) {
    if (typeof input.sourceId !== "string" || input.sourceId.length > 240) {
      return { ok: false, error: "Invalid studio draft sourceId" };
    }
    if (input.sourceId.trim()) {
      sourceId = input.sourceId.trim();
    }
  }

  let sourceKind: StoredSourceKind | undefined;
  if (input.sourceKind !== undefined) {
    const normalizedKind = normalizeSourceKind(input.sourceKind);
    if (!normalizedKind) {
      return { ok: false, error: "Invalid studio draft sourceKind" };
    }
    sourceKind = normalizedKind;
  }

  let savedVariants: StoredStudioDraftVariant[] | undefined;
  if (input.savedVariants !== undefined) {
    if (!Array.isArray(input.savedVariants)) {
      return { ok: false, error: "Invalid studio draft savedVariants" };
    }
    if (input.savedVariants.length > MAX_STUDIO_SAVED_VARIANTS) {
      return {
        ok: false,
        error: `Too many saved variants (max ${MAX_STUDIO_SAVED_VARIANTS})`,
      };
    }
    const parsedVariants: StoredStudioDraftVariant[] = [];
    for (const rawVariant of input.savedVariants) {
      const validated = validateSavedVariant(rawVariant);
      if (!validated) {
        return { ok: false, error: "Invalid saved variant entry" };
      }
      parsedVariants.push(validated);
    }
    savedVariants = parsedVariants;
  }

  const { revision, baseRevision } = input;
  if (revision !== undefined && !validRevision(revision)) {
    return { ok: false, error: "Invalid studio draft revision" };
  }
  if (baseRevision !== undefined && !validRevision(baseRevision)) {
    return { ok: false, error: "Invalid studio draft baseRevision" };
  }

  const normalized: StoredStudioDraftPayload = {
    version: 1,
    sourceTheme,
    editingTheme,
    ...(sourceLabel ? { sourceLabel } : {}),
    ...(sourceId ? { sourceId } : {}),
    ...(sourceKind ? { sourceKind } : {}),
    ...(savedVariants ? { savedVariants } : {}),
    updatedAt: input.updatedAt,
    ...(revision !== undefined ? { revision } : {}),
    ...(baseRevision !== undefined ? { baseRevision } : {}),
  };

  const serializedBytes = utf8.encode(JSON.stringify(normalized)).byteLength;
  if (serializedBytes > maxBytes) {
    return {
      ok: false,
      error: `Studio draft exceeds maximum size (${serializedBytes} > ${maxBytes} bytes)`,
    };
  }

  return { ok: true, draft: normalized };
};
