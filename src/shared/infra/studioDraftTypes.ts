import type { Theme } from "@/shared/model/models";
import type { FineTuneRoleKey } from "@/shared/infra/vscode";
import type {
  BridgeResultMessage,
  CurrentThemeSnapshotMessage,
  FineTuneSettingsPayload,
  HostRevertedMessage,
  InstalledThemeEntry,
  InstalledThemesMessage,
  StudioDraftPayload,
  StudioDraftStateMessage,
  StudioDraftVariant,
} from "@/shared/infra/vscodeBridge";

type DraftPersistenceStatus = "idle" | "restoring" | "saving" | "saved" | "error";
export type HostApplyStatus =
  "idle" | "pending" | "applied" | "unchanged" | "unapplied" | "unknown" | "error";
type SnapshotImportStatus = "idle" | "loading" | "error";
type InstalledThemesStatus = "idle" | "loading" | "ready" | "error";
export type StudioSourceKind = "active" | "installed" | "sample" | "default";

export type HostThemeMismatchState = {
  sourceLabel: string;
  sourceId: string | null;
  activeHostThemeId: string | null;
  activeHostThemeLabel: string | null;
};

export type StudioDraftState = {
  canUndo: boolean;
  canRedo: boolean;
  source: {
    theme: Theme;
    label?: string;
    id?: string;
    kind?: StudioSourceKind;
  };
  hostActiveTheme: {
    id: string | null;
    label: string | null;
  };
  editing: {
    theme: Theme;
    changedRoles: FineTuneRoleKey[];
    sessionTouchedRoles: FineTuneRoleKey[];
    updatedAt: number;
    hasChangesFromSource: boolean;
  };
  draftPersistence: {
    status: DraftPersistenceStatus;
    hydrated: boolean;
    confirmedUpdatedAt: number | null;
    pendingRequestId: string | null;
    failedAction: "restore" | "save" | "clear" | null;
    canRetry: boolean;
    lastError: string | null;
    cachedInWebview: boolean;
  };
  hostApply: {
    status: HostApplyStatus;
    liveEnabled: boolean;
    hasHostAppliedState: boolean;
    pendingRequestId: string | null;
    pendingKind: "apply" | "live" | "revert" | null;
    lastAckedRequestId: string | null;
    lastAppliedAt: number | null;
    lastAppliedSignature: string | null;
    lastError: string | null;
    mismatch: HostThemeMismatchState | null;
  };
  savedVariants: StudioDraftVariant[];
  snapshotImport: {
    status: SnapshotImportStatus;
    pendingRequestId: string | null;
    pendingThemeId: string | null;
    lastError: string | null;
  };
  installedThemes: {
    status: InstalledThemesStatus;
    themes: InstalledThemeEntry[];
    activeThemeId: string | null;
    activeThemeLabel: string | null;
    pendingRequestId: string | null;
    lastError: string | null;
  };
  editGeneration: number;
};

export type StudioDraftTransport = {
  isAvailable: () => boolean;
  readCachedDraft: () => unknown;
  writeCachedDraft: (draft: StudioDraftPayload | undefined) => boolean;
  postApplyFineTune: (
    payload: FineTuneSettingsPayload,
    requestId: string,
    live: boolean,
    options?: { expectedHostThemeId?: string },
  ) => boolean;
  postRevertTheme: (requestId: string) => boolean;
  postClearLiveApplyQueue: () => boolean;
  requestStudioDraft: (requestId: string, cached?: StudioDraftPayload) => boolean;
  checkpointStudioDraft?: (draft: StudioDraftPayload) => boolean;
  saveStudioDraft: (draft: StudioDraftPayload, requestId: string) => boolean;
  clearStudioDraft: (requestId: string) => boolean;
  requestCurrentThemeSnapshot: (requestId: string) => boolean;
  listInstalledThemes: (requestId: string) => boolean;
  loadInstalledTheme: (themeId: string, requestId: string) => boolean;
  subscribeResults: (onMessage: (message: BridgeResultMessage) => void) => () => void;
  subscribeDraftState: (onMessage: (message: StudioDraftStateMessage) => void) => () => void;
  subscribeSnapshot: (onMessage: (message: CurrentThemeSnapshotMessage) => void) => () => void;
  subscribeInstalledThemes: (onMessage: (message: InstalledThemesMessage) => void) => () => void;
  subscribeHostReverted?: (onMessage: (message: HostRevertedMessage) => void) => () => void;
};

export type CreateStudioDraftStoreOptions = {
  onRevert?: (reverted: boolean) => void;
  initialTheme?: Theme;
  initialSourceLabel?: string;
  initialSourceId?: string;
  timeoutMs?: number;
  now?: () => number;
  transport?: Partial<StudioDraftTransport>;
};
