import { hostColorScheme, inferColorScheme } from "@/shared/infra/colorMode";
import { getSurfaceDefaults } from "@/shared/model/surfaceDefaults";
import { findMinimalContrastHex } from "@/shared/domain/wcagAutoFix";
import {
  cloneTheme,
  defaultTheme,
  lockedRolesOf,
  tokenKeys,
  touchTheme,
  withLockedRoles,
  type Theme,
} from "@/shared/model/models";
import { parseVsCodeThemeValue } from "@/shared/infra/vscode";
import type {
  BridgeResultMessage,
  CurrentThemeSnapshotMessage,
  InstalledThemesMessage,
} from "@/shared/infra/vscodeBridge";
import { isPlainObject } from "@/extension/drafts/studioDraftPayload";
import type { StudioSourceKind } from "@/extension/drafts/studioDraftTypes";
import {
  IDLE_SNAPSHOT_IMPORT,
  isSameThemePalette,
  type StudioDraftStoreContext,
} from "@/extension/drafts/studioDraftStoreContext";

const USABLE_SNAPSHOT_HEX_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const isUsableSnapshotHex = (value: unknown): boolean =>
  typeof value === "string" && USABLE_SNAPSHOT_HEX_RE.test(value.trim());

const isUsableThemeSnapshotPayload = (payload: unknown): boolean => {
  if (!isPlainObject(payload)) return false;
  if (isPlainObject(payload.colors)) {
    for (const value of Object.values(payload.colors)) {
      if (isUsableSnapshotHex(value)) {
        return true;
      }
    }
  }
  if (Array.isArray(payload.tokenColors)) {
    for (const entry of payload.tokenColors) {
      if (
        isPlainObject(entry) &&
        isPlainObject(entry.settings) &&
        isUsableSnapshotHex(entry.settings.foreground)
      ) {
        return true;
      }
    }
  }
  if (isPlainObject(payload.semanticTokenColors)) {
    for (const value of Object.values(payload.semanticTokenColors)) {
      if (isUsableSnapshotHex(value)) {
        return true;
      }
      if (isPlainObject(value) && isUsableSnapshotHex(value.foreground)) {
        return true;
      }
    }
  }
  return false;
};

// A sparse source inherits missing roles from its own appearance, not the last preview.
const parseHostSnapshot = (ctx: StudioDraftStoreContext, payload: unknown, id?: string) => {
  const state = ctx.getState();
  const entry = state.installedThemes.themes.find((item) => item.id === id);
  const hint = (isPlainObject(payload) && payload.uiTheme) || entry?.uiTheme;
  const colors = isPlainObject(payload) && payload.colors;
  const background = isPlainObject(colors) && colors["editor.background"];
  const appearance =
    hostColorScheme(hint) ??
    (typeof background === "string"
      ? inferColorScheme(background)
      : (entry?.preview?.kind ?? "dark"));
  const base = cloneTheme(defaultTheme);
  base.typography = { ...state.source.theme.typography };
  base.ui = getSurfaceDefaults(appearance);
  if (hint === "hc-black") base.ui.background = "#000000";
  if (hint === "hc-light") base.ui.foreground = "#292929";
  for (const key of tokenKeys) {
    base.tokens[key].color =
      entry?.preview?.[key] ??
      findMinimalContrastHex(base.tokens[key].color, base.ui.background, 4.5);
  }
  const theme = parseVsCodeThemeValue(payload, base, entry?.uiTheme);
  if (isPlainObject(colors) && typeof colors["editor.foreground"] !== "string") {
    // The host hint sets the chrome, but missing text must suit the imported background.
    const scheme = inferColorScheme(theme.ui.background);
    const fallback =
      scheme === appearance ? base.ui.foreground : getSurfaceDefaults(scheme).foreground;
    theme.ui.foreground = findMinimalContrastHex(fallback, theme.ui.background, 4.5);
  }
  return theme;
};

export const applyLiveSyncSnapshotIfClean = (
  ctx: StudioDraftStoreContext,
  message: CurrentThemeSnapshotMessage,
) => {
  if (message.type !== "current-theme-snapshot") return;
  if (!isUsableThemeSnapshotPayload(message.payload)) return;
  if (typeof message.syncSeq === "number") {
    if (message.syncSeq < ctx.latestLiveSyncSeq) return;
    ctx.latestLiveSyncSeq = message.syncSeq;
  }

  const state = ctx.getState();
  const syncedTheme = parseHostSnapshot(ctx, message.payload, message.themeId);
  const nextHostActive = {
    id:
      message.themeId ??
      (state.hostActiveTheme.label === syncedTheme.name ? state.hostActiveTheme.id : null),
    label: syncedTheme.name,
  };

  const hostActiveChanged =
    nextHostActive.id !== state.hostActiveTheme.id ||
    nextHostActive.label !== state.hostActiveTheme.label;

  const isExplicitExternalSource =
    state.source.kind === "installed" ||
    state.source.kind === "sample" ||
    (state.source.kind === undefined && Boolean(state.source.id));
  const canAdoptAsCleanSource =
    state.snapshotImport.pendingRequestId === null &&
    !state.editing.hasChangesFromSource &&
    state.editing.changedRoles.length === 0 &&
    !ctx.persistence.blocksAmbientSync() &&
    !isExplicitExternalSource;

  // The installed list and the current snapshot label the same theme
  // differently. A Live echo after Undo must not start a new history.
  const sameSource =
    state.source.kind === "active" &&
    (nextHostActive.id === null || state.source.id === nextHostActive.id) &&
    (state.source.label ?? state.source.theme.name) === syncedTheme.name &&
    isSameThemePalette(state.source.theme, syncedTheme);
  if (!canAdoptAsCleanSource || sameSource) {
    if (hostActiveChanged) {
      const mismatchResolved =
        state.hostApply.mismatch !== null &&
        Boolean(state.source.id) &&
        nextHostActive.id === state.source.id;
      ctx.setState({
        ...state,
        hostActiveTheme: nextHostActive,
        ...(mismatchResolved ? { hostApply: { ...state.hostApply, mismatch: null } } : {}),
      });
    }
    return;
  }

  const timestamp = ctx.now();
  const clonedSource = touchTheme(cloneTheme(syncedTheme), timestamp);
  // The user changed the theme in VS Code, not the locks set here.
  const clonedEditing = withLockedRoles(
    cloneTheme(clonedSource),
    lockedRolesOf(state.editing.theme),
  );
  ctx.setState({
    ...state,
    hostActiveTheme: nextHostActive,
    source: {
      theme: clonedSource,
      label: syncedTheme.name,
      ...(nextHostActive.id ? { id: nextHostActive.id } : {}),
      kind: "active",
    },
    editing: {
      theme: clonedEditing,
      changedRoles: [],
      updatedAt: timestamp,
      hasChangesFromSource: false,
    },
    hostApply: {
      ...state.hostApply,
      mismatch: null,
    },
  });
};

export const handleBridgeResult = (ctx: StudioDraftStoreContext, message: BridgeResultMessage) => {
  // Packs shares the VS Code overlay, not Studio's draft or pending request.
  if (
    (message.type === "apply-result" || message.type === "revert-result") &&
    message.requestId.startsWith("explore-apply-")
  ) {
    const state = ctx.getState();
    if (message.ok && !state.hostApply.pendingRequestId) {
      ctx.setState({
        ...state,
        hostApply: {
          ...state.hostApply,
          status: "idle",
          hasHostAppliedState:
            message.type === "apply-result" &&
            (message.hasAppliedState ?? message.changed !== false),
          lastAppliedAt: null,
          lastAppliedSignature: null,
          lastAckedRequestId: null,
        },
      });
    }
    return;
  }
  switch (message.type) {
    case "revert-result":
      if (ctx.getState().hostApply.pendingRequestId !== message.requestId) return;
      ctx.hostApply.handleResult(message);
      if (message.ok && !ctx.getState().hostApply.liveEnabled)
        ctx.options.onRevert?.(message.reverted !== false);
      break;
    case "apply-result":
      ctx.hostApply.handleResult(message);
      break;
    case "studio-draft-result":
      ctx.persistence.handleSaveReceipt(message);
      break;
  }
};

export const requestSourceSnapshot = (
  ctx: StudioDraftStoreContext,
  themeId: string | null,
): { sent: boolean; requestId?: string } => {
  if (ctx.disposed || !ctx.transport.isAvailable() || (themeId !== null && !themeId.trim())) {
    return { sent: false };
  }
  const requestId = ctx.nextRequestId(themeId === null ? "snapshot" : "load-theme");
  ctx.snapshotRequestedAtEditGeneration = ctx.getState().editGeneration;
  ctx.clearSnapshotImportTimer();

  const sent =
    themeId === null
      ? ctx.transport.requestCurrentThemeSnapshot(requestId)
      : ctx.transport.loadInstalledTheme(themeId, requestId);
  if (!sent) {
    ctx.setSnapshotImport({
      status: "error",
      pendingRequestId: null,
      pendingThemeId: null,
      lastError:
        themeId === null
          ? "Failed to request current theme snapshot"
          : "Failed to request installed theme load",
    });
    return { sent: false, requestId };
  }

  // A new source chosen by the user takes precedence over a link queued
  // during draft restore. Do this at dispatch, not when the snapshot arrives.
  ctx.pendingPreHydrationDeeplink = null;
  ctx.setSnapshotImport({
    status: "loading",
    pendingRequestId: requestId,
    pendingThemeId: themeId,
    lastError: null,
  });

  ctx.snapshotImportTimer = setTimeout(() => {
    ctx.snapshotImportTimer = null;
    if (ctx.getState().snapshotImport.pendingRequestId !== requestId) return;
    ctx.setSnapshotImport({
      status: "error",
      pendingRequestId: null,
      pendingThemeId: null,
      lastError:
        themeId === null
          ? `Theme snapshot timed out after ${ctx.timeoutMs}ms`
          : `Installed theme load timed out after ${ctx.timeoutMs}ms`,
    });
  }, ctx.timeoutMs);

  return { sent: true, requestId };
};

export const handleCurrentThemeSnapshot = (
  ctx: StudioDraftStoreContext,
  message: CurrentThemeSnapshotMessage,
  onImportedSourceTheme: (
    importedTheme: Theme,
    meta?: { label?: string; id?: string; kind?: StudioSourceKind },
  ) => void,
) => {
  if (ctx.disposed) return;
  const state = ctx.getState();
  if (
    message.type === "current-theme-snapshot" &&
    message.liveSync === true &&
    message.requestId === undefined
  ) {
    if (!isUsableThemeSnapshotPayload(message.payload)) {
      return;
    }
    if (!state.draftPersistence.hydrated) {
      const incomingSeq = message.syncSeq;
      const bufferedSeq =
        ctx.pendingPreHydrationLiveSync?.type === "current-theme-snapshot"
          ? ctx.pendingPreHydrationLiveSync.syncSeq
          : undefined;
      if (
        incomingSeq === undefined ||
        (incomingSeq >= ctx.latestLiveSyncSeq &&
          (bufferedSeq === undefined || incomingSeq >= bufferedSeq))
      ) {
        ctx.pendingPreHydrationLiveSync = message;
      }
      return;
    }
    applyLiveSyncSnapshotIfClean(ctx, message);
    return;
  }
  if (!state.snapshotImport.pendingRequestId) {
    return;
  }
  if (message.requestId !== state.snapshotImport.pendingRequestId) {
    return;
  }

  ctx.clearSnapshotImportTimer();

  if (state.editGeneration !== ctx.snapshotRequestedAtEditGeneration) {
    ctx.setSnapshotImport(IDLE_SNAPSHOT_IMPORT);
    return;
  }

  if (message.type === "current-theme-snapshot-error") {
    ctx.setSnapshotImport({
      status: "error",
      pendingRequestId: null,
      pendingThemeId: null,
      lastError: message.error ?? "Theme snapshot failed",
    });
    return;
  }

  if (!isUsableThemeSnapshotPayload(message.payload)) {
    ctx.setSnapshotImport({
      status: "error",
      pendingRequestId: null,
      pendingThemeId: null,
      lastError: "Theme snapshot contained no usable color definitions",
    });
    return;
  }

  const requestedThemeId = state.snapshotImport.pendingThemeId;
  const loadedId = message.themeId ?? requestedThemeId ?? undefined;
  const parsedTheme = parseHostSnapshot(ctx, message.payload, loadedId);
  const matchedInstalled = loadedId
    ? state.installedThemes.themes.find((entry) => entry.id === loadedId)
    : undefined;
  const isActiveHostTheme = requestedThemeId === null || Boolean(matchedInstalled?.isActive);
  const sourceKind: StudioSourceKind = isActiveHostTheme ? "active" : "installed";
  if (isActiveHostTheme) {
    ctx.patchStateSilent({
      hostActiveTheme: {
        id: loadedId ?? state.hostActiveTheme.id,
        label: parsedTheme.name,
      },
    });
  }
  onImportedSourceTheme(parsedTheme, {
    label: parsedTheme.name,
    ...(loadedId ? { id: loadedId } : {}),
    kind: sourceKind,
  });
};

export const handleInstalledThemes = (
  ctx: StudioDraftStoreContext,
  message: InstalledThemesMessage,
) => {
  if (ctx.disposed) return;
  const state = ctx.getState();
  if (message.requestId !== undefined) {
    if (message.requestId !== state.installedThemes.pendingRequestId) {
      return;
    }
    ctx.clearInstalledThemesTimer();
  } else {
    if (typeof message.syncSeq === "number") {
      if (message.syncSeq < ctx.latestInstalledThemesSeq) return;
      ctx.latestInstalledThemesSeq = message.syncSeq;
    }
    ctx.clearInstalledThemesTimer();
  }

  if (message.error) {
    ctx.setState({
      ...state,
      installedThemes: {
        ...state.installedThemes,
        status: "error",
        pendingRequestId: null,
        lastError: message.error,
      },
    });
    return;
  }

  const activeEntry = message.themes.find((entry) => entry.isActive);
  const nextActiveId = message.activeThemeId ?? activeEntry?.id ?? null;
  const nextActiveLabel = message.activeThemeLabel ?? activeEntry?.label ?? null;
  const mismatchResolved =
    state.hostApply.mismatch !== null &&
    Boolean(state.source.id) &&
    nextActiveId === state.source.id;

  ctx.setState({
    ...state,
    ...(nextActiveId || nextActiveLabel
      ? {
          hostActiveTheme: {
            id: nextActiveId,
            label: nextActiveLabel,
          },
        }
      : {}),
    ...(mismatchResolved ? { hostApply: { ...state.hostApply, mismatch: null } } : {}),
    installedThemes: {
      status: "ready",
      themes: [...message.themes],
      activeThemeId: nextActiveId,
      activeThemeLabel: nextActiveLabel,
      pendingRequestId: null,
      lastError: null,
    },
  });
};

export const requestInstalledThemes = (
  ctx: StudioDraftStoreContext,
): { sent: boolean; requestId?: string } => {
  if (ctx.disposed || !ctx.transport.isAvailable()) return { sent: false };
  const requestId = ctx.nextRequestId("installed-themes");
  ctx.clearInstalledThemesTimer();

  const sent = ctx.transport.listInstalledThemes(requestId);
  if (!sent) {
    const state = ctx.getState();
    ctx.setState({
      ...state,
      installedThemes: {
        ...state.installedThemes,
        status: "error",
        pendingRequestId: null,
        lastError: "Failed to request installed themes",
      },
    });
    return { sent: false, requestId };
  }

  const state = ctx.getState();
  ctx.setState({
    ...state,
    installedThemes: {
      ...state.installedThemes,
      status: "loading",
      pendingRequestId: requestId,
      lastError: null,
    },
  });

  ctx.installedThemesTimer = setTimeout(() => {
    ctx.installedThemesTimer = null;
    const current = ctx.getState();
    if (current.installedThemes.pendingRequestId !== requestId) return;
    ctx.setState({
      ...current,
      installedThemes: {
        ...current.installedThemes,
        status: "error",
        pendingRequestId: null,
        lastError: `Installed themes request timed out after ${ctx.timeoutMs}ms`,
      },
    });
  }, ctx.timeoutMs);

  return { sent: true, requestId };
};
