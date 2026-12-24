import type { SettingsPayload } from "@/shared/infra/vscode";
import type { Theme } from "@/shared/model/models";

export type FineTuneSettingsPayload = Partial<
  Pick<
    SettingsPayload,
    | "workbench.colorCustomizations"
    | "editor.tokenColorCustomizations"
    | "editor.semanticTokenColorCustomizations"
  >
> &
  Partial<SettingsPayload>;

export type VsCodeApplyPayload = SettingsPayload | FineTuneSettingsPayload;

export type ApplyThemeMessageOptions = {
  colorsOnly?: boolean;
  live?: boolean;
  expectedHostThemeId?: string;
};

export type StudioDraftSourceKind = "active" | "installed" | "sample" | "default";

export type StudioDraftVariant = {
  id: string;
  name: string;
  theme: Theme;
  sourceTheme?: Theme;
  sourceLabel?: string;
  sourceId?: string;
  sourceKind?: StudioDraftSourceKind;
  updatedAt: number;
};

export type StudioDraftPayload = {
  version: 1;
  sourceTheme: Theme;
  editingTheme: Theme;
  sourceLabel?: string;
  sourceId?: string;
  sourceKind?: StudioDraftSourceKind;
  savedVariants?: StudioDraftVariant[];
  updatedAt: number;
  revision?: number;
  baseRevision?: number;
  afterRequestId?: string;
  editId?: string;
  deletedVariantIds?: string[];
  replacedSource?: boolean;
};

export type InstalledThemePreview = {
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

export type InstalledThemeEntry = {
  id: string;
  label: string;
  uiTheme?: string;
  extensionId: string;
  extensionName?: string;
  isActive?: boolean;
  preview?: InstalledThemePreview;
};

export type InstalledFontEntry = {
  family: string;
  isActive?: boolean;
};

export type VsCodeBridgeMessage =
  | {
      type: "apply-theme";
      payload: VsCodeApplyPayload;
      requestId?: string;
      colorsOnly?: boolean;
      live?: boolean;
      expectedHostThemeId?: string;
    }
  | { type: "revert-theme"; requestId?: string }
  | { type: "clear-live-apply" }
  | { type: "request-current-theme-snapshot"; requestId?: string }
  | { type: "list-installed-themes"; requestId?: string }
  | { type: "load-installed-theme"; themeId: string; requestId?: string }
  | { type: "list-installed-fonts"; requestId?: string }
  | { type: "set-editor-font"; fontFamily: string; restoreRaw?: boolean; requestId?: string }
  | { type: "request-studio-draft"; requestId?: string; draft?: StudioDraftPayload }
  | { type: "checkpoint-studio-draft"; draft: StudioDraftPayload }
  | { type: "save-studio-draft"; draft: StudioDraftPayload; requestId: string }
  | { type: "clear-studio-draft"; requestId?: string }
  | { type: "copy-text"; text: string; requestId?: string }
  | { type: "webview-ready" }
  | { type: "recipe-consumed"; commandId: string };

export type CurrentThemeSnapshotMessage =
  | {
      type: "current-theme-snapshot";
      payload: unknown;
      requestId?: string;
      themeId?: string;
      liveSync?: boolean;
      syncSeq?: number;
    }
  | {
      type: "current-theme-snapshot-error";
      error?: string;
      requestId?: string;
      themeId?: string;
    };

export type InstalledThemesMessage = {
  type: "installed-themes";
  themes: InstalledThemeEntry[];
  activeThemeId?: string;
  activeThemeLabel?: string;
  requestId?: string;
  syncSeq?: number;
  error?: string;
};

export type InstalledFontsMessage = {
  type: "installed-fonts";
  ok: boolean;
  fonts: InstalledFontEntry[];
  activeFontFamily: string;
  rawFontFamily: string;
  hasExplicitSetting: boolean;
  /** Workspace or folder settings override the User value Huefy writes. */
  hasWorkspaceOverride?: boolean;
  /** Host-authoritative restore availability; older hosts omit it. */
  canRestoreOriginal?: boolean;
  requestId?: string;
  error?: string;
};

export type StudioDraftStateMessage = {
  type: "studio-draft-state";
  ok: boolean;
  draft: StudioDraftPayload | null;
  clearedRevision?: number;
  resolvedEditIds?: string[];
  awaitingDecision?: boolean;
  hasAppliedState?: boolean;
  activeThemeId?: string;
  activeThemeLabel?: string;
  requestId?: string;
  error?: string;
};

export type BridgeResultMessage =
  | {
      type: "apply-result";
      requestId: string;
      ok: boolean;
      error?: string;
      reason?: "host-theme-mismatch" | "settings-conflict";
      changed?: boolean;
      hasAppliedState?: boolean;
      activeHostThemeId?: string;
      activeHostThemeLabel?: string;
      colorsOnly?: boolean;
      live?: boolean;
      appliedAt?: number;
    }
  | {
      type: "revert-result";
      requestId: string;
      ok: boolean;
      error?: string;
      reverted?: boolean;
      revertedAt?: number;
    }
  | {
      type: "studio-draft-result";
      requestId: string;
      ok: boolean;
      error?: string;
      savedAt?: number;
      revision?: number;
      conflict?: boolean;
      currentRevision?: number;
    }
  | { type: "copy-text-result"; requestId: string; ok: boolean; error?: string }
  | {
      type: "set-editor-font-result";
      requestId: string;
      ok: boolean;
      error?: string;
      activeFontFamily?: string;
      rawFontFamily?: string;
      hasExplicitSetting?: boolean;
      hasWorkspaceOverride?: boolean;
      canRestoreOriginal?: boolean;
    };

/** Extension → webview: host-initiated revert completed (e.g. Command Palette). */
export type HostRevertedMessage = {
  type: "host-reverted";
  reverted?: boolean;
  revertedAt?: number;
};

/** Extension → webview: load a shared recipe (base64) and apply it (deeplink). */
export type LoadRecipeMessage = { type: "load-recipe"; recipe: string; commandId?: string };
export const MAX_LOAD_RECIPE_MESSAGE_CHARS = 4096;

type BridgeMessageRecord = Record<string, unknown> & { type: string };

const isBridgeMessageRecord = (input: unknown): input is BridgeMessageRecord => {
  return (
    Boolean(input) &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    typeof (input as { type?: unknown }).type === "string"
  );
};

const withOptionalRequestId = <T extends object>(message: T, requestId?: string) =>
  requestId ? { ...message, requestId } : message;

export const buildApplyThemeMessage = (
  payload: VsCodeApplyPayload,
  requestId?: string,
  options?: ApplyThemeMessageOptions,
): VsCodeBridgeMessage => ({
  type: "apply-theme" as const,
  payload,
  ...(requestId ? { requestId } : {}),
  ...(options?.colorsOnly !== undefined ? { colorsOnly: options.colorsOnly } : {}),
  ...(options?.live !== undefined ? { live: options.live } : {}),
  ...(options?.expectedHostThemeId ? { expectedHostThemeId: options.expectedHostThemeId } : {}),
});

export const buildRevertThemeMessage = (requestId?: string): VsCodeBridgeMessage =>
  withOptionalRequestId(
    {
      type: "revert-theme" as const,
    },
    requestId,
  );

export const buildClearLiveApplyMessage = (): VsCodeBridgeMessage => ({
  type: "clear-live-apply" as const,
});

export const buildRequestCurrentThemeSnapshotMessage = (requestId?: string): VsCodeBridgeMessage =>
  withOptionalRequestId(
    {
      type: "request-current-theme-snapshot" as const,
    },
    requestId,
  );

export const buildListInstalledThemesMessage = (requestId?: string): VsCodeBridgeMessage =>
  withOptionalRequestId(
    {
      type: "list-installed-themes" as const,
    },
    requestId,
  );

export const buildLoadInstalledThemeMessage = (
  themeId: string,
  requestId?: string,
): VsCodeBridgeMessage =>
  withOptionalRequestId(
    {
      type: "load-installed-theme" as const,
      themeId,
    },
    requestId,
  );

export const buildListInstalledFontsMessage = (requestId?: string): VsCodeBridgeMessage =>
  withOptionalRequestId(
    {
      type: "list-installed-fonts" as const,
    },
    requestId,
  );

export const buildSetEditorFontMessage = (
  fontFamily: string,
  requestId?: string,
  options?: { restoreRaw?: boolean },
): VsCodeBridgeMessage =>
  withOptionalRequestId(
    {
      type: "set-editor-font" as const,
      fontFamily,
      ...(options?.restoreRaw ? { restoreRaw: true } : {}),
    },
    requestId,
  );

export const buildRequestStudioDraftMessage = (
  requestId?: string,
  cachedPending?: StudioDraftPayload,
): VsCodeBridgeMessage =>
  withOptionalRequestId(
    {
      type: "request-studio-draft" as const,
      ...(cachedPending ? { draft: cachedPending } : {}),
    },
    requestId,
  );

export const buildSaveStudioDraftMessage = (
  draft: StudioDraftPayload,
  requestId: string,
): VsCodeBridgeMessage => ({
  type: "save-studio-draft" as const,
  draft,
  requestId,
});

export const buildClearStudioDraftMessage = (requestId?: string): VsCodeBridgeMessage =>
  withOptionalRequestId(
    {
      type: "clear-studio-draft" as const,
    },
    requestId,
  );

export const buildCopyTextMessage = (text: string, requestId?: string): VsCodeBridgeMessage =>
  withOptionalRequestId(
    {
      type: "copy-text" as const,
      text,
    },
    requestId,
  );

export const buildWebviewReadyMessage = (): VsCodeBridgeMessage => ({
  type: "webview-ready" as const,
});

export const buildRecipeConsumedMessage = (commandId: string): VsCodeBridgeMessage => ({
  type: "recipe-consumed" as const,
  commandId,
});

export const parseLoadRecipeMessage = (data: unknown): LoadRecipeMessage | null => {
  if (!isBridgeMessageRecord(data) || data.type !== "load-recipe") return null;
  const recipe = (data as { recipe?: unknown }).recipe;
  if (typeof recipe !== "string" || recipe.length === 0) return null;
  if (recipe.length > MAX_LOAD_RECIPE_MESSAGE_CHARS) return null;
  const rawCommandId = (data as { commandId?: unknown }).commandId;
  const commandId =
    typeof rawCommandId === "string" &&
    rawCommandId.trim().length > 0 &&
    rawCommandId.trim().length <= 128
      ? rawCommandId.trim()
      : undefined;
  return {
    type: "load-recipe",
    recipe,
    ...(commandId ? { commandId } : {}),
  };
};

export const parseCurrentThemeSnapshotMessage = (
  data: unknown,
): CurrentThemeSnapshotMessage | null => {
  if (!isBridgeMessageRecord(data)) return null;

  const requestId =
    typeof data.requestId === "string" && data.requestId.length > 0 ? data.requestId : undefined;
  const themeId =
    typeof data.themeId === "string" && data.themeId.length > 0 ? data.themeId : undefined;

  if (data.type === "current-theme-snapshot") {
    if (!("payload" in data)) return null;
    const syncSeq =
      typeof data.syncSeq === "number" && Number.isFinite(data.syncSeq) && data.syncSeq >= 0
        ? data.syncSeq
        : undefined;
    return {
      type: "current-theme-snapshot",
      payload: data.payload,
      ...(requestId ? { requestId } : {}),
      ...(themeId ? { themeId } : {}),
      ...(data.liveSync === true ? { liveSync: true } : {}),
      ...(syncSeq !== undefined ? { syncSeq } : {}),
    };
  }

  if (data.type !== "current-theme-snapshot-error") return null;

  return {
    type: "current-theme-snapshot-error",
    error: typeof data.error === "string" ? data.error : undefined,
    ...(requestId ? { requestId } : {}),
    ...(themeId ? { themeId } : {}),
  };
};

const isInstalledThemeEntry = (input: unknown): input is InstalledThemeEntry => {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const candidate = input as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    candidate.id.length > 0 &&
    typeof candidate.label === "string" &&
    candidate.label.length > 0 &&
    typeof candidate.extensionId === "string" &&
    candidate.extensionId.length > 0
  );
};

const PREVIEW_HEX_RE = /^#[0-9a-fA-F]{6}$/;

const parseInstalledThemePreview = (input: unknown): InstalledThemePreview | undefined => {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const p = input as Record<string, unknown>;
  if (p.kind !== "dark" && p.kind !== "light") return undefined;
  const colorKeys = [
    "bg",
    "fg",
    "keyword",
    "function",
    "string",
    "number",
    "comment",
    "type",
    "variable",
    "operator",
    "property",
    "error",
  ] as const;
  for (const key of colorKeys) {
    if (typeof p[key] !== "string" || !PREVIEW_HEX_RE.test(p[key])) return undefined;
  }
  if (
    typeof p.rolesFound !== "number" ||
    !Number.isFinite(p.rolesFound) ||
    p.rolesFound < 0 ||
    p.rolesFound > 14
  ) {
    return undefined;
  }
  return {
    kind: p.kind,
    bg: p.bg as string,
    fg: p.fg as string,
    keyword: p.keyword as string,
    function: p.function as string,
    string: p.string as string,
    number: p.number as string,
    comment: p.comment as string,
    type: p.type as string,
    variable: p.variable as string,
    operator: p.operator as string,
    property: p.property as string,
    error: p.error as string,
    rolesFound: Math.round(p.rolesFound),
  };
};

export const parseInstalledThemesMessage = (data: unknown): InstalledThemesMessage | null => {
  if (!isBridgeMessageRecord(data) || data.type !== "installed-themes") return null;
  if (!Array.isArray(data.themes)) return null;
  const themes = data.themes.filter(isInstalledThemeEntry).map((entry) => {
    const preview = parseInstalledThemePreview(entry.preview);
    return {
      id: entry.id,
      label: entry.label,
      extensionId: entry.extensionId,
      ...(typeof entry.uiTheme === "string" ? { uiTheme: entry.uiTheme } : {}),
      ...(typeof entry.extensionName === "string" ? { extensionName: entry.extensionName } : {}),
      ...(typeof entry.isActive === "boolean" ? { isActive: entry.isActive } : {}),
      ...(preview ? { preview } : {}),
    };
  });

  const requestId =
    typeof data.requestId === "string" && data.requestId.length > 0 ? data.requestId : undefined;

  const syncSeq =
    typeof data.syncSeq === "number" && Number.isFinite(data.syncSeq) && data.syncSeq >= 0
      ? data.syncSeq
      : undefined;

  return {
    type: "installed-themes",
    themes,
    ...(typeof data.activeThemeId === "string" && data.activeThemeId.trim()
      ? { activeThemeId: data.activeThemeId.trim() }
      : {}),
    ...(typeof data.activeThemeLabel === "string"
      ? { activeThemeLabel: data.activeThemeLabel }
      : {}),
    ...(requestId ? { requestId } : {}),
    ...(syncSeq !== undefined ? { syncSeq } : {}),
    ...(typeof data.error === "string" ? { error: data.error } : {}),
  };
};

export const parseStudioDraftStateMessage = (data: unknown): StudioDraftStateMessage | null => {
  if (!isBridgeMessageRecord(data) || data.type !== "studio-draft-state") return null;
  if (typeof data.ok !== "boolean") return null;

  const requestId =
    typeof data.requestId === "string" && data.requestId.length > 0 ? data.requestId : undefined;
  const draft =
    data.draft && typeof data.draft === "object" && !Array.isArray(data.draft)
      ? (data.draft as StudioDraftPayload)
      : null;

  return {
    type: "studio-draft-state",
    ok: data.ok,
    draft,
    ...(typeof data.awaitingDecision === "boolean"
      ? { awaitingDecision: data.awaitingDecision }
      : {}),
    ...(typeof data.clearedRevision === "number" &&
    Number.isSafeInteger(data.clearedRevision) &&
    data.clearedRevision >= 0
      ? { clearedRevision: data.clearedRevision }
      : {}),
    ...(Array.isArray(data.resolvedEditIds)
      ? {
          resolvedEditIds: data.resolvedEditIds.filter(
            (id): id is string => typeof id === "string" && /^[a-z0-9-]{1,40}:\d{1,15}$/.test(id),
          ),
        }
      : {}),
    ...(typeof data.hasAppliedState === "boolean" ? { hasAppliedState: data.hasAppliedState } : {}),
    ...(typeof data.activeThemeId === "string" && data.activeThemeId.trim()
      ? { activeThemeId: data.activeThemeId.trim() }
      : {}),
    ...(typeof data.activeThemeLabel === "string" && data.activeThemeLabel.trim()
      ? { activeThemeLabel: data.activeThemeLabel.trim() }
      : {}),
    ...(requestId ? { requestId } : {}),
    ...(typeof data.error === "string" ? { error: data.error } : {}),
  };
};

export const parseInstalledFontsMessage = (data: unknown): InstalledFontsMessage | null => {
  if (!isBridgeMessageRecord(data) || data.type !== "installed-fonts") return null;
  const ok = typeof data.ok === "boolean" ? data.ok : true;
  const rawFonts = Array.isArray(data.fonts) ? data.fonts : [];
  const fonts: InstalledFontEntry[] = [];
  for (const item of rawFonts) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.family !== "string" || !record.family.trim()) continue;
    fonts.push({
      family: record.family.trim(),
      ...(record.isActive === true ? { isActive: true } : {}),
    });
  }
  const requestId =
    typeof data.requestId === "string" && data.requestId.length > 0 ? data.requestId : undefined;
  return {
    type: "installed-fonts",
    ok,
    fonts,
    activeFontFamily: typeof data.activeFontFamily === "string" ? data.activeFontFamily : "",
    rawFontFamily: typeof data.rawFontFamily === "string" ? data.rawFontFamily : "",
    hasExplicitSetting: data.hasExplicitSetting === true,
    ...(typeof data.hasWorkspaceOverride === "boolean"
      ? { hasWorkspaceOverride: data.hasWorkspaceOverride }
      : {}),
    ...(typeof data.canRestoreOriginal === "boolean"
      ? { canRestoreOriginal: data.canRestoreOriginal }
      : {}),
    ...(requestId ? { requestId } : {}),
    ...(typeof data.error === "string" ? { error: data.error } : {}),
  };
};

export const parseHostRevertedMessage = (data: unknown): HostRevertedMessage | null => {
  if (!isBridgeMessageRecord(data) || data.type !== "host-reverted") return null;
  return {
    type: "host-reverted",
    ...(typeof data.reverted === "boolean" ? { reverted: data.reverted } : {}),
    ...(typeof data.revertedAt === "number" && Number.isFinite(data.revertedAt)
      ? { revertedAt: data.revertedAt }
      : {}),
  };
};

export const parseBridgeResultMessage = (data: unknown): BridgeResultMessage | null => {
  if (!isBridgeMessageRecord(data)) return null;
  if (
    data.type !== "apply-result" &&
    data.type !== "revert-result" &&
    data.type !== "studio-draft-result" &&
    data.type !== "copy-text-result" &&
    data.type !== "set-editor-font-result"
  ) {
    return null;
  }
  if (typeof data.requestId !== "string" || data.requestId.length === 0) return null;
  if (typeof data.ok !== "boolean") return null;

  const error = typeof data.error === "string" ? data.error : undefined;

  if (data.type === "apply-result") {
    return {
      type: "apply-result",
      requestId: data.requestId,
      ok: data.ok,
      error,
      ...(data.reason === "host-theme-mismatch" || data.reason === "settings-conflict"
        ? { reason: data.reason }
        : {}),
      ...(typeof data.changed === "boolean" ? { changed: data.changed } : {}),
      ...(typeof data.hasAppliedState === "boolean"
        ? { hasAppliedState: data.hasAppliedState }
        : {}),
      ...(typeof data.activeHostThemeId === "string" && data.activeHostThemeId.trim()
        ? { activeHostThemeId: data.activeHostThemeId.trim() }
        : {}),
      ...(typeof data.activeHostThemeLabel === "string" && data.activeHostThemeLabel.trim()
        ? { activeHostThemeLabel: data.activeHostThemeLabel.trim() }
        : {}),
      ...(typeof data.colorsOnly === "boolean" ? { colorsOnly: data.colorsOnly } : {}),
      ...(typeof data.live === "boolean" ? { live: data.live } : {}),
      ...(typeof data.appliedAt === "number" ? { appliedAt: data.appliedAt } : {}),
    };
  }

  if (data.type === "revert-result") {
    return {
      type: "revert-result",
      requestId: data.requestId,
      ok: data.ok,
      error,
      ...(typeof data.reverted === "boolean" ? { reverted: data.reverted } : {}),
      ...(typeof data.revertedAt === "number" ? { revertedAt: data.revertedAt } : {}),
    };
  }

  if (data.type === "studio-draft-result") {
    return {
      type: "studio-draft-result",
      requestId: data.requestId,
      ok: data.ok,
      error,
      ...(typeof data.savedAt === "number" ? { savedAt: data.savedAt } : {}),
      ...(typeof data.revision === "number" ? { revision: data.revision } : {}),
      ...(typeof data.conflict === "boolean" ? { conflict: data.conflict } : {}),
      ...(typeof data.currentRevision === "number"
        ? { currentRevision: data.currentRevision }
        : {}),
    };
  }

  if (data.type === "set-editor-font-result") {
    return {
      type: "set-editor-font-result",
      requestId: data.requestId,
      ok: data.ok,
      error,
      ...(typeof data.activeFontFamily === "string"
        ? { activeFontFamily: data.activeFontFamily }
        : {}),
      ...(typeof data.rawFontFamily === "string" ? { rawFontFamily: data.rawFontFamily } : {}),
      ...(typeof data.hasExplicitSetting === "boolean"
        ? { hasExplicitSetting: data.hasExplicitSetting }
        : {}),
      ...(typeof data.hasWorkspaceOverride === "boolean"
        ? { hasWorkspaceOverride: data.hasWorkspaceOverride }
        : {}),
      ...(typeof data.canRestoreOriginal === "boolean"
        ? { canRestoreOriginal: data.canRestoreOriginal }
        : {}),
    };
  }

  return {
    type: data.type,
    requestId: data.requestId,
    ok: data.ok,
    error,
  };
};
