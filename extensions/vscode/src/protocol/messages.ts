import type { StoredStudioDraftPayload, StoredStudioDraftVariant } from "./studioDraft";

export type ApplyThemeMessageOptions = {
  colorsOnly?: boolean;
  live?: boolean;
  expectedHostThemeId?: string;
};

export type StudioDraftVariant = StoredStudioDraftVariant;
export type StudioDraftPayload = StoredStudioDraftPayload & {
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

export type WebviewToHostMessage<TApplyPayload = Record<string, unknown>> =
  | {
      type: "apply-theme";
      payload: TApplyPayload;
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

export const WEBVIEW_TO_HOST_MESSAGE_TYPES = [
  "apply-theme",
  "revert-theme",
  "clear-live-apply",
  "request-current-theme-snapshot",
  "list-installed-themes",
  "load-installed-theme",
  "list-installed-fonts",
  "set-editor-font",
  "request-studio-draft",
  "checkpoint-studio-draft",
  "save-studio-draft",
  "clear-studio-draft",
  "copy-text",
  "webview-ready",
  "recipe-consumed",
] as const satisfies readonly WebviewToHostMessage["type"][];

export type WebviewToHostMessageType = (typeof WEBVIEW_TO_HOST_MESSAGE_TYPES)[number];

export type ThemeMessage = {
  type: WebviewToHostMessageType;
  requestId?: string;
  payload?: unknown;
  colorsOnly?: boolean;
  live?: boolean;
  expectedHostThemeId?: string;
  commandId?: string;
  themeId?: string;
  fontFamily?: string;
  restoreRaw?: boolean;
  draft?: unknown;
  text?: string;
};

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
      reason?: "host-theme-mismatch" | "settings-conflict" | "live-dropped";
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

export type ApplyResultMessage = Extract<BridgeResultMessage, { type: "apply-result" }>;

/** Extension -> webview: host-initiated revert completed (e.g. Command Palette). */
export type HostRevertedMessage = {
  type: "host-reverted";
  reverted?: boolean;
  revertedAt?: number;
};

/** Extension -> webview: load a shared recipe (base64) and apply it (deeplink). */
export type LoadRecipeMessage = { type: "load-recipe"; recipe: string; commandId?: string };
export const MAX_LOAD_RECIPE_MESSAGE_CHARS = 4096;

/** Extension -> webview: host heartbeat while the panel is visible and ready. */
export type HostAliveMessage = { type: "host-alive" };

export type HostToWebviewMessage =
  | CurrentThemeSnapshotMessage
  | InstalledThemesMessage
  | InstalledFontsMessage
  | StudioDraftStateMessage
  | BridgeResultMessage
  | HostRevertedMessage
  | LoadRecipeMessage
  | HostAliveMessage;
