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

export type KeyBackup = {
  existed: boolean;
  value?: unknown;
  appliedValue?: unknown;
  pendingAppliedValue?: unknown;
};

export type OwnedTextMateRule = {
  scope: string | string[];
  settings: Record<string, unknown>;
};

export type SemanticBackupEntry = {
  path: string[];
  existed: boolean;
  value?: unknown;
  appliedValue?: unknown;
  pendingAppliedValue?: unknown;
};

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
  pendingOwnedTextMateRules?: (OwnedTextMateRule & { expectedCopies?: number })[];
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

const sanitizeOwnedTextMateRule = (input: unknown, pending: boolean) => {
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

  return {
    scope,
    settings: { ...input.settings },
    ...(pending &&
    typeof input.expectedCopies === "number" &&
    Number.isSafeInteger(input.expectedCopies) &&
    input.expectedCopies > 1
      ? { expectedCopies: input.expectedCopies }
      : {}),
  };
};

const sanitizeOwnedTextMateRules = (input: unknown, pending = false) => {
  if (!Array.isArray(input)) return undefined;
  const list = input
    .map((rule) => sanitizeOwnedTextMateRule(rule, pending))
    .filter((item) => item !== null);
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
  if (!path || typeof input.existed !== "boolean") return null;
  const hasValue = Object.prototype.hasOwnProperty.call(input, "value");
  const hasAppliedValue = Object.prototype.hasOwnProperty.call(input, "appliedValue");
  const hasPendingAppliedValue = Object.prototype.hasOwnProperty.call(input, "pendingAppliedValue");
  return {
    path,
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

export const sanitizeAppliedState = (input: unknown): AppliedState | null => {
  const raw = toRecord(input);
  if (Object.keys(raw).length === 0) return null;

  const workbench = sanitizeBackupMap(raw.workbench);
  const token = sanitizeBackupMap(raw.token);
  const semantic = sanitizeBackupMap(raw.semantic);
  const settings = sanitizeBackupMap(raw.settings);
  const colorTheme = sanitizeKeyBackup(raw.colorTheme);
  const ownedTextMateRules = sanitizeOwnedTextMateRules(raw.ownedTextMateRules);
  const pendingOwnedTextMateRules = sanitizeOwnedTextMateRules(raw.pendingOwnedTextMateRules, true);
  const textMateRulesExisted =
    typeof raw.textMateRulesExisted === "boolean" ? raw.textMateRulesExisted : undefined;
  const semanticEntries = sanitizeSemanticEntries(raw.semanticEntries);
  const semanticContainers = sanitizeSemanticContainers(raw.semanticContainers);
  const rootExisted = sanitizeRootExisted(raw.rootExisted);
  const version =
    typeof raw.version === "number" && Number.isFinite(raw.version) ? raw.version : undefined;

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
