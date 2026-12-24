export type ThemePayload = {
  "workbench.colorCustomizations": Record<string, unknown>;
  "editor.tokenColorCustomizations": Record<string, unknown>;
  "editor.semanticTokenColorCustomizations": Record<string, unknown>;
  "editor.fontFamily": string | undefined;
  "editor.fontSize": number | undefined;
  "editor.lineHeight": number | undefined;
  "editor.fontLigatures": boolean | undefined;
  "terminal.integrated.fontFamily": string | undefined;
  "terminal.integrated.fontSize": number | undefined;
  "terminal.integrated.lineHeight": number | undefined;
};

export class SettingsConflictError extends Error {}
export const JOURNAL_VERSION = 2;

export type ApplyModeOptions = { colorsOnly?: boolean; replaceColors?: boolean };
export type ApplyPayload = (
  payload: ThemePayload,
  options?: ApplyModeOptions,
) => Promise<{ changed: boolean } | void>;

export type KeyBackup = {
  existed: boolean;
  value?: unknown;
  appliedValue?: unknown;
  pendingAppliedValue?: unknown;
};

export type OwnedTextMateRule = {
  scope: string | string[];
  settings: Record<string, unknown>;
  /** Journal metadata only. Never write this field into VS Code's settings. */
  expectedCopies?: number;
};

export type SemanticBackupEntry = KeyBackup & { path: string[] };

export type RootExistenceMap = {
  workbench?: boolean;
  token?: boolean;
  semantic?: boolean;
};

export type AppliedState = {
  version?: number;
  workbench: Record<string, KeyBackup>;
  token: Record<string, KeyBackup>;
  semantic: Record<string, KeyBackup>;
  settings: Record<string, KeyBackup>;
  colorTheme: KeyBackup | null;
  ownedTextMateRules?: OwnedTextMateRule[];
  pendingOwnedTextMateRules?: OwnedTextMateRule[];
  textMateRulesExisted?: boolean;
  semanticEntries?: SemanticBackupEntry[];
  semanticContainers?: string[][];
  rootExisted?: RootExistenceMap;
};

export type SanitizeThemePayloadOptions = {
  colorsOnly?: boolean;
};

const isPlainObject = (input: unknown): input is Record<string, unknown> =>
  Boolean(input) && typeof input === "object" && !Array.isArray(input);

const toRecord = (input: unknown): Record<string, unknown> => {
  if (!isPlainObject(input)) return {};
  return input;
};

const toStringOrUndefined = (input: unknown): string | undefined =>
  typeof input === "string" && input.trim().length > 0 ? input : undefined;

const toNumberOrUndefined = (input: unknown): number | undefined =>
  typeof input === "number" && Number.isFinite(input) ? input : undefined;

const toBooleanOrUndefined = (input: unknown): boolean | undefined =>
  typeof input === "boolean" ? input : undefined;

const sanitizeKeyBackup = (input: unknown): KeyBackup | null => {
  if (!isPlainObject(input)) return null;
  if (typeof input.existed !== "boolean") return null;

  const hasValue = Object.prototype.hasOwnProperty.call(input, "value");
  if (input.existed && (!hasValue || input.value === undefined)) return null;
  const hasAppliedValue = Object.prototype.hasOwnProperty.call(input, "appliedValue");
  const hasPendingAppliedValue = Object.prototype.hasOwnProperty.call(input, "pendingAppliedValue");

  return {
    existed: input.existed,
    ...(hasValue ? { value: input.value } : {}),
    ...(hasAppliedValue && input.appliedValue !== undefined
      ? { appliedValue: input.appliedValue }
      : {}),
    ...(hasPendingAppliedValue && input.pendingAppliedValue !== undefined
      ? { pendingAppliedValue: input.pendingAppliedValue }
      : {}),
  };
};

const sanitizeBackupMap = (input: unknown): Record<string, KeyBackup> => {
  const raw = toRecord(input);
  const next: Record<string, KeyBackup> = {};

  for (const [key, value] of Object.entries(raw)) {
    const backup = sanitizeKeyBackup(value);
    if (!backup) continue;
    next[key] = backup;
  }

  return next;
};

const sanitizeOwnedTextMateRule = (input: unknown) => {
  if (!isPlainObject(input)) return null;
  const rawScope = input.scope;
  let scope: string | string[] | null = null;
  if (typeof rawScope === "string" && rawScope.trim().length > 0) {
    scope = rawScope;
  } else if (Array.isArray(rawScope)) {
    const list = rawScope.filter(
      (item): item is string => typeof item === "string" && item.trim().length > 0,
    );
    if (list.length > 0) scope = list;
  }
  if (!scope) return null;
  if (!isPlainObject(input.settings)) return null;
  const { expectedCopies } = input;
  if (
    expectedCopies !== undefined &&
    (typeof expectedCopies !== "number" ||
      !Number.isSafeInteger(expectedCopies) ||
      expectedCopies < 1)
  )
    return null;
  return {
    scope,
    settings: { ...input.settings },
    ...(expectedCopies !== undefined ? { expectedCopies } : {}),
  };
};

const sanitizeOwnedTextMateRules = (input: unknown) => {
  if (!Array.isArray(input)) return undefined;
  const list = input.map(sanitizeOwnedTextMateRule).filter((item) => item !== null);
  return list.length > 0 ? list : undefined;
};

const sanitizeStringPath = (input: unknown): string[] | null => {
  if (!Array.isArray(input) || input.length === 0) return null;
  const segments = input.filter(
    (segment): segment is string => typeof segment === "string" && segment.length > 0,
  );
  return segments.length === input.length ? segments : null;
};

const sanitizeSemanticBackupEntry = (input: unknown): SemanticBackupEntry | null => {
  if (!isPlainObject(input)) return null;
  const path = sanitizeStringPath(input.path);
  const backup = sanitizeKeyBackup(input);
  return path && backup ? { path, ...backup } : null;
};

const sanitizeSemanticEntries = (input: unknown): SemanticBackupEntry[] | undefined => {
  if (!Array.isArray(input)) return undefined;
  const entries = input
    .map(sanitizeSemanticBackupEntry)
    .filter((item): item is SemanticBackupEntry => item !== null);
  return entries.length > 0 ? entries : undefined;
};

const sanitizeSemanticContainers = (input: unknown): string[][] | undefined => {
  if (!Array.isArray(input)) return undefined;
  const containers = input
    .map(sanitizeStringPath)
    .filter((item): item is string[] => item !== null);
  return containers.length > 0 ? containers : undefined;
};

const sanitizeRootExisted = (input: unknown): RootExistenceMap | undefined => {
  if (!isPlainObject(input)) return undefined;
  const next: RootExistenceMap = {};
  if (typeof input.workbench === "boolean") next.workbench = input.workbench;
  if (typeof input.token === "boolean") next.token = input.token;
  if (typeof input.semantic === "boolean") next.semantic = input.semantic;
  return Object.keys(next).length > 0 ? next : undefined;
};

export const sanitizeThemePayload = (
  payload: unknown,
  options?: SanitizeThemePayloadOptions,
): ThemePayload => {
  const raw = toRecord(payload);
  const colorsOnly = options?.colorsOnly === true;
  return {
    "workbench.colorCustomizations": toRecord(raw["workbench.colorCustomizations"]),
    "editor.tokenColorCustomizations": toRecord(raw["editor.tokenColorCustomizations"]),
    "editor.semanticTokenColorCustomizations": toRecord(
      raw["editor.semanticTokenColorCustomizations"],
    ),
    "editor.fontFamily": colorsOnly ? undefined : toStringOrUndefined(raw["editor.fontFamily"]),
    "editor.fontSize": colorsOnly ? undefined : toNumberOrUndefined(raw["editor.fontSize"]),
    "editor.lineHeight": colorsOnly ? undefined : toNumberOrUndefined(raw["editor.lineHeight"]),
    "editor.fontLigatures": colorsOnly
      ? undefined
      : toBooleanOrUndefined(raw["editor.fontLigatures"]),
    "terminal.integrated.fontFamily": colorsOnly
      ? undefined
      : toStringOrUndefined(raw["terminal.integrated.fontFamily"]),
    "terminal.integrated.fontSize": colorsOnly
      ? undefined
      : toNumberOrUndefined(raw["terminal.integrated.fontSize"]),
    "terminal.integrated.lineHeight": colorsOnly
      ? undefined
      : toNumberOrUndefined(raw["terminal.integrated.lineHeight"]),
  };
};

const supportedJournalVersion = (version: unknown) =>
  version === undefined || version === 1 || version === JOURNAL_VERSION;

export const parseAppliedJournal = (input: unknown): AppliedState | null | "future" | "damaged" => {
  if (input === undefined) return null;
  if (!isPlainObject(input)) return "damaged";
  if (typeof input.version === "number" && input.version > JOURNAL_VERSION) return "future";
  if (!supportedJournalVersion(input.version)) return "damaged";
  if (input.cleared === true) {
    return Object.keys(input).every((key) => key === "version" || key === "cleared")
      ? null
      : "damaged";
  }
  return sanitizeAppliedState(input) ?? "damaged";
};

export const sanitizeAppliedState = (input: unknown): AppliedState | null => {
  const raw = toRecord(input);
  if (Object.keys(raw).length === 0) return null;
  if (!supportedJournalVersion(raw.version)) return null;

  const workbench = sanitizeBackupMap(raw.workbench);
  const token = sanitizeBackupMap(raw.token);
  const semantic = sanitizeBackupMap(raw.semantic);
  const settings = sanitizeBackupMap(raw.settings);
  const colorTheme = sanitizeKeyBackup(raw.colorTheme);
  const ownedTextMateRules = sanitizeOwnedTextMateRules(raw.ownedTextMateRules);
  const pendingOwnedTextMateRules = sanitizeOwnedTextMateRules(raw.pendingOwnedTextMateRules);
  const textMateRulesExisted =
    typeof raw.textMateRulesExisted === "boolean" ? raw.textMateRulesExisted : undefined;
  const semanticEntries = sanitizeSemanticEntries(raw.semanticEntries);
  const semanticContainers = sanitizeSemanticContainers(raw.semanticContainers);
  const rootExisted = sanitizeRootExisted(raw.rootExisted);
  const version = raw.version;

  // V2 writes an owner for each overlay entry. Without it, Revert would treat
  // a damaged record as an unconditional legacy restore. The retired theme
  // slot has its own legacy matching rule and is intentionally excluded.
  if (version === JOURNAL_VERSION) {
    const overlays = [workbench, token, semantic, settings].flatMap((map) => Object.values(map));
    if (
      [...overlays, ...(semanticEntries ?? [])].some(
        (entry) => entry.appliedValue === undefined && entry.pendingAppliedValue === undefined,
      )
    )
      return null;
  }

  // Reject partial decoding: writing the sanitized subset would discard backups.
  for (const [key, entries] of Object.entries({ workbench, token, semantic, settings })) {
    const original = raw[key];
    if (
      original !== undefined &&
      (!isPlainObject(original) || Object.keys(original).length !== Object.keys(entries).length)
    )
      return null;
  }
  for (const [key, entries] of Object.entries({
    ownedTextMateRules,
    pendingOwnedTextMateRules,
    semanticEntries,
    semanticContainers,
  })) {
    const original = raw[key];
    if (
      original !== undefined &&
      (!Array.isArray(original) || original.length !== (entries?.length ?? 0))
    )
      return null;
  }
  if (raw.colorTheme != null && !colorTheme) return null;
  if (raw.textMateRulesExisted !== undefined && textMateRulesExisted === undefined) return null;
  if (
    raw.rootExisted !== undefined &&
    (!isPlainObject(raw.rootExisted) ||
      Object.keys(raw.rootExisted).length !== Object.keys(rootExisted ?? {}).length)
  )
    return null;

  if (
    Object.keys(workbench).length === 0 &&
    Object.keys(token).length === 0 &&
    Object.keys(semantic).length === 0 &&
    Object.keys(settings).length === 0 &&
    colorTheme === null &&
    !ownedTextMateRules &&
    !pendingOwnedTextMateRules &&
    !semanticEntries
  ) {
    return null;
  }

  return {
    ...(version !== undefined ? { version } : {}),
    workbench,
    token,
    semantic,
    settings,
    colorTheme,
    ...(ownedTextMateRules ? { ownedTextMateRules } : {}),
    ...(pendingOwnedTextMateRules ? { pendingOwnedTextMateRules } : {}),
    ...(textMateRulesExisted !== undefined ? { textMateRulesExisted } : {}),
    ...(semanticEntries ? { semanticEntries } : {}),
    ...(semanticContainers ? { semanticContainers } : {}),
    ...(rootExisted ? { rootExisted } : {}),
  };
};
