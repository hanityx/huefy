import { buildWorkbenchColorCustomizations } from "@/shared/infra/vscodePayload";
import { normalizeHexStrict } from "@/shared/model/hexUtils";
import { isFamousThemeId } from "@/shared/model/famousThemes";
import { tokenKeys, type Theme } from "@/shared/model/models";
import { buildFineTuneSettingsPatch, hasFineTunePatchEntries } from "@/shared/infra/vscode";
import { ALL_FINE_TUNE_ROLES, UI_ROLES } from "@/shared/infra/studioDraftPayload";
import type {
  HostApplyStatus,
  HostThemeMismatchState,
  StudioDraftState,
  StudioDraftTransport,
} from "@/shared/infra/studioDraftTypes";
import type { BridgeResultMessage } from "@/shared/infra/vscodeBridge";

type HostApplyPlan =
  | { kind: "partial"; expectedHostThemeId?: string }
  | { kind: "full-preview" }
  | { kind: "host-mismatch"; mismatch: HostThemeMismatchState }
  | { kind: "no-changes" };

type DispatchApplyOptions = {
  forceFullPreview?: boolean;
};

const resolveHostActiveIdentity = (
  state: StudioDraftState,
): { id: string | null; label: string | null } => {
  const activeInstalled = state.installedThemes.themes.find((entry) => entry.isActive);
  return {
    id:
      state.hostActiveTheme.id ??
      state.installedThemes.activeThemeId ??
      activeInstalled?.id ??
      null,
    label:
      state.hostActiveTheme.label ??
      state.installedThemes.activeThemeLabel ??
      activeInstalled?.label ??
      null,
  };
};

const makeMismatch = (
  state: StudioDraftState,
  hostActive: { id: string | null; label: string | null },
): HostThemeMismatchState => ({
  sourceLabel: state.source.label ?? state.source.theme.name,
  sourceId: state.source.id ?? null,
  activeHostThemeId: hostActive.id,
  activeHostThemeLabel: hostActive.label,
});

/**
 * Pure decision boundary: compares the Studio editing base (`source`) against
 * the theme currently active in VS Code (`hostActiveTheme`) to determine
 * whether Apply should write a minimal partial diff, a coherent full 14-role
 * colors-only preview, block for host mismatch, or no-op.
 */
const resolveHostApplyPlan = (
  state: StudioDraftState,
  options?: DispatchApplyOptions,
): HostApplyPlan => {
  if (options?.forceFullPreview) {
    return { kind: "full-preview" };
  }

  const { source } = state;
  const hostActive = resolveHostActiveIdentity(state);
  const edited = state.editing.hasChangesFromSource;

  // Curated MIT starter palettes are never the host's native active theme.
  if (source.kind === "sample" || (source.id && isFamousThemeId(source.id))) {
    return { kind: "full-preview" };
  }

  // Explicitly chosen installed theme (including restored drafts before opening Sources).
  if (source.kind === "installed") {
    if (source.id && hostActive.id && source.id === hostActive.id) {
      return edited
        ? { kind: "partial", expectedHostThemeId: hostActive.id }
        : { kind: "no-changes" };
    }
    return { kind: "full-preview" };
  }

  // Legacy restored draft without persisted sourceKind: never blindly claim no-changes
  // unless exact host identity proves this IS the current active theme.
  if (source.kind === undefined) {
    if (hostActive.id) {
      if (source.id && source.id === hostActive.id) {
        return edited
          ? { kind: "partial", expectedHostThemeId: hostActive.id }
          : { kind: "no-changes" };
      }
      return edited
        ? { kind: "host-mismatch", mismatch: makeMismatch(state, hostActive) }
        : { kind: "full-preview" };
    }
    if (hostActive.label && source.label && source.label !== hostActive.label) {
      return edited
        ? { kind: "host-mismatch", mismatch: makeMismatch(state, hostActive) }
        : { kind: "full-preview" };
    }
    return edited ? { kind: "partial" } : { kind: "full-preview" };
  }

  // Fresh default store before any host snapshot or source selection.
  if (source.kind === "default") {
    if (!hostActive.id && !hostActive.label) {
      return edited ? { kind: "partial" } : { kind: "no-changes" };
    }
    if (source.id && hostActive.id && source.id === hostActive.id) {
      return edited
        ? { kind: "partial", expectedHostThemeId: hostActive.id }
        : { kind: "no-changes" };
    }
    if (!edited && source.label && hostActive.label && source.label === hostActive.label) {
      return { kind: "no-changes" };
    }
    return { kind: "full-preview" };
  }

  // source.kind === "active": captured from the active VS Code theme.
  // Compare strictly by ID whenever any ID is present — never assume identity
  // from display labels alone when IDs differ or one side lacks an ID.
  if (source.id && hostActive.id) {
    if (source.id !== hostActive.id) {
      return { kind: "host-mismatch", mismatch: makeMismatch(state, hostActive) };
    }
    return edited
      ? { kind: "partial", expectedHostThemeId: hostActive.id }
      : { kind: "no-changes" };
  }

  if (hostActive.id && !source.id) {
    return { kind: "host-mismatch", mismatch: makeMismatch(state, hostActive) };
  }

  if (source.id && !hostActive.id && hostActive.label) {
    return { kind: "host-mismatch", mismatch: makeMismatch(state, hostActive) };
  }

  if (source.label && hostActive.label && source.label !== hostActive.label) {
    return { kind: "host-mismatch", mismatch: makeMismatch(state, hostActive) };
  }

  return edited ? { kind: "partial" } : { kind: "no-changes" };
};

const computeThemeColorSignature = (theme: Theme): string => {
  const uiPart = UI_ROLES.map(
    (role) => normalizeHexStrict(theme.ui[role]) ?? theme.ui[role].trim().toLowerCase(),
  ).join("|");
  const tokenPart = tokenKeys
    .map(
      (key) =>
        normalizeHexStrict(theme.tokens[key].color) ?? theme.tokens[key].color.trim().toLowerCase(),
    )
    .join("|");
  return `${uiPart}::${tokenPart}`;
};

type HostApplyOptions = {
  getState: () => StudioDraftState;
  isDisposed: () => boolean;
  nextRequestId: (prefix: string) => string;
  transport: Pick<
    StudioDraftTransport,
    "isAvailable" | "postApplyFineTune" | "postRevertTheme" | "postClearLiveApplyQueue"
  >;
  updateHostApply: (
    update: Partial<StudioDraftState["hostApply"]>,
    hostActiveUpdate?: { id?: string | null; label?: string | null },
  ) => void;
  timeoutMs: number;
  now: () => number;
};

export const createStudioHostApply = ({
  getState,
  isDisposed,
  nextRequestId,
  transport,
  updateHostApply,
  timeoutMs,
  now,
}: HostApplyOptions) => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendingApplySignature: string | null = null;
  // A Revert with no successful acknowledgement should be retried as a
  // Revert, never as a fresh Apply of the current local palette.
  let unresolvedRevert = false;

  const cancelTimeout = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const dispatchApply = (
    live: boolean,
    options?: DispatchApplyOptions,
  ): { sent: boolean; requestId?: string; reason?: string } => {
    if (isDisposed()) return { sent: false, reason: "disposed" };
    const currentState = getState();
    const { draftPersistence, hostApply, source, editing } = currentState;
    if (live && (!draftPersistence.hydrated || !hostApply.liveEnabled)) {
      return { sent: false, reason: "live-disabled" };
    }

    // The host clears queued live writes at the end of a revert. Replay the
    // latest draft after its receipt instead of losing edits in that window.
    if (live && hostApply.pendingKind === "revert") return { sent: false, reason: "reverting" };
    const plan = resolveHostApplyPlan(currentState, options);
    if (plan.kind === "no-changes") {
      // The native base is already correct only if no preview is covering it.
      if (
        hostApply.hasHostAppliedState ||
        hostApply.pendingKind === "live" ||
        hostApply.pendingKind === "apply"
      ) {
        return revertHostTheme(live);
      }
      return { sent: false, reason: "no-changes" };
    }
    if (plan.kind === "host-mismatch") {
      if (live) {
        transport.postClearLiveApplyQueue();
      }
      updateHostApply({
        liveEnabled: false,
        status: editing.hasChangesFromSource ? "unapplied" : "idle",
        pendingRequestId: null,
        pendingKind: null,
        lastError: null,
        mismatch: plan.mismatch,
      });
      return { sent: false, reason: "host-theme-mismatch" };
    }

    const rolesToInclude = plan.kind === "full-preview" ? ALL_FINE_TUNE_ROLES : undefined;

    const patch = buildFineTuneSettingsPatch(source.theme, editing.theme, rolesToInclude);

    if (plan.kind === "full-preview" && patch["workbench.colorCustomizations"]) {
      const colors = buildWorkbenchColorCustomizations(editing.theme);
      for (const [key, color] of Object.entries(colors)) {
        if (
          key.startsWith("editorBracketHighlight.") ||
          key === "editor.inactiveSelectionBackground"
        ) {
          patch["workbench.colorCustomizations"][key] = color;
        }
      }
    }
    if (!hasFineTunePatchEntries(patch)) {
      return { sent: false, reason: "no-changes" };
    }

    unresolvedRevert = false;
    if (!transport.isAvailable()) {
      updateHostApply({
        status: "error",
        pendingRequestId: null,
        pendingKind: null,
        lastError: "VS Code host bridge unavailable",
        mismatch: null,
      });
      return { sent: false, reason: "unavailable" };
    }

    if (!live) {
      transport.postClearLiveApplyQueue();
    }

    const requestId = nextRequestId(live ? "live-apply" : "apply");
    const signature = computeThemeColorSignature(getState().editing.theme);
    cancelTimeout();
    pendingApplySignature = signature;

    const expectedHostThemeId = plan.kind === "partial" ? plan.expectedHostThemeId : undefined;
    const sent = expectedHostThemeId
      ? transport.postApplyFineTune(patch, requestId, live, { expectedHostThemeId })
      : transport.postApplyFineTune(patch, requestId, live);
    if (!sent) {
      pendingApplySignature = null;
      updateHostApply({
        status: "error",
        pendingRequestId: null,
        pendingKind: null,
        lastError: "Failed to post theme apply to VS Code host",
      });
      return { sent: false, requestId, reason: "transport-failed" };
    }

    updateHostApply({
      status: "pending",
      pendingRequestId: requestId,
      pendingKind: live ? "live" : "apply",
      lastError: null,
      mismatch: null,
    });

    timer = setTimeout(() => {
      timer = null;
      if (getState().hostApply.pendingRequestId !== requestId) return;
      pendingApplySignature = null;
      updateHostApply({
        status: "unknown",
        liveEnabled: false,
        pendingRequestId: null,
        pendingKind: null,
        lastError: `VS Code host apply timed out after ${timeoutMs}ms`,
      });
    }, timeoutMs);

    return { sent: true, requestId };
  };

  const handleResult = (
    message: Extract<BridgeResultMessage, { type: "apply-result" | "revert-result" }>,
  ) => {
    if (isDisposed() || getState().hostApply.pendingRequestId !== message.requestId) return;
    cancelTimeout();
    const dispatchedSignature = pendingApplySignature;
    pendingApplySignature = null;

    if (message.type === "apply-result") {
      if (!message.ok) {
        if (message.reason === "host-theme-mismatch") {
          const current = getState();
          const activeHostThemeId = message.activeHostThemeId ?? current.hostActiveTheme.id;
          const activeHostThemeLabel =
            message.activeHostThemeLabel ?? current.hostActiveTheme.label;
          updateHostApply(
            {
              status: current.editing.hasChangesFromSource ? "unapplied" : "idle",
              liveEnabled: false,
              pendingRequestId: null,
              pendingKind: null,
              lastError: null,
              mismatch: {
                sourceLabel: current.source.label ?? current.source.theme.name,
                sourceId: current.source.id ?? null,
                activeHostThemeId,
                activeHostThemeLabel,
              },
            },
            {
              ...(message.activeHostThemeId ? { id: message.activeHostThemeId } : {}),
              ...(message.activeHostThemeLabel ? { label: message.activeHostThemeLabel } : {}),
            },
          );
          return;
        }
        updateHostApply({
          status: "error",
          pendingRequestId: null,
          pendingKind: null,
          lastError: message.error ?? "VS Code apply failed",
        });
        return;
      }

      const currentSignature = computeThemeColorSignature(getState().editing.theme);
      const matchesCurrentDraft =
        dispatchedSignature !== null && dispatchedSignature === currentSignature;

      updateHostApply({
        status: matchesCurrentDraft ? "applied" : "unapplied",
        hasHostAppliedState: true,
        pendingRequestId: null,
        pendingKind: null,
        lastAckedRequestId: matchesCurrentDraft ? message.requestId : null,
        lastAppliedAt: message.appliedAt ?? now(),
        lastAppliedSignature: matchesCurrentDraft ? currentSignature : null,
        lastError: null,
        mismatch: null,
      });
      return;
    }

    if (!message.ok) {
      updateHostApply({
        status: "error",
        pendingRequestId: null,
        pendingKind: null,
        liveEnabled: false,
        lastError: message.error ?? "VS Code revert failed",
      });
      return;
    }

    unresolvedRevert = false;
    updateHostApply({
      status: getState().editing.hasChangesFromSource ? "unapplied" : "idle",
      hasHostAppliedState: false,
      pendingRequestId: null,
      pendingKind: null,
      lastAckedRequestId: null,
      lastAppliedAt: null,
      lastAppliedSignature: null,
      lastError: null,
      mismatch: null,
    });
    if (getState().hostApply.liveEnabled) dispatchApply(true);
  };

  const setLiveEnabled = (enabled: boolean) => {
    if (getState().hostApply.liveEnabled === enabled) return;
    if (!enabled) {
      transport.postClearLiveApplyQueue();
    }
    updateHostApply({ liveEnabled: enabled, ...(enabled ? {} : { mismatch: null }) });
    if (enabled && getState().draftPersistence.hydrated) {
      dispatchApply(true);
    }
  };

  const revertHostTheme = (keepLive = false): { sent: boolean; requestId?: string } => {
    if (isDisposed()) return { sent: false };
    unresolvedRevert = true;
    transport.postClearLiveApplyQueue();
    cancelTimeout();
    pendingApplySignature = null;

    if (!transport.isAvailable()) {
      updateHostApply({
        liveEnabled: false,
        status: "error",
        pendingRequestId: null,
        pendingKind: null,
        lastError: "VS Code host bridge unavailable",
        mismatch: null,
      });
      return { sent: false };
    }

    const requestId = nextRequestId("revert");
    const sent = transport.postRevertTheme(requestId);
    if (!sent) {
      updateHostApply({
        liveEnabled: false,
        status: "error",
        pendingRequestId: null,
        pendingKind: null,
        lastError: "Failed to post theme revert to VS Code host",
      });
      return { sent: false, requestId };
    }

    updateHostApply({
      liveEnabled: keepLive,
      status: "pending",
      pendingRequestId: requestId,
      pendingKind: "revert",
      lastError: null,
      mismatch: null,
    });

    timer = setTimeout(() => {
      timer = null;
      if (getState().hostApply.pendingRequestId !== requestId) return;
      updateHostApply({
        status: "unknown",
        liveEnabled: false,
        pendingRequestId: null,
        pendingKind: null,
        lastError: `VS Code host revert timed out after ${timeoutMs}ms`,
      });
    }, timeoutMs);

    return { sent: true, requestId };
  };

  const handleHostReverted = () => {
    if (isDisposed()) return;
    transport.postClearLiveApplyQueue();
    cancelTimeout();
    pendingApplySignature = null;
    unresolvedRevert = false;
    updateHostApply({
      liveEnabled: false,
      status: getState().editing.hasChangesFromSource ? "unapplied" : "idle",
      hasHostAppliedState: false,
      pendingRequestId: null,
      pendingKind: null,
      lastAckedRequestId: null,
      lastAppliedAt: null,
      lastAppliedSignature: null,
      lastError: null,
      mismatch: null,
    });
  };

  const pauseForViewSwitch = () => {
    transport.postClearLiveApplyQueue();
    if (getState().hostApply.pendingKind === "live") {
      cancelTimeout();
      pendingApplySignature = null;
    }

    const nextStatus: HostApplyStatus =
      getState().hostApply.status === "applied" || getState().hostApply.pendingKind === "live"
        ? getState().editing.hasChangesFromSource
          ? "unapplied"
          : "idle"
        : getState().hostApply.status;

    updateHostApply({
      liveEnabled: false,
      status: nextStatus,
      ...(getState().hostApply.pendingKind === "live"
        ? { pendingRequestId: null, pendingKind: null }
        : {}),
      lastAckedRequestId: null,
      lastAppliedSignature: null,
    });
  };

  return {
    dispatchApply,
    setLiveEnabled,
    revertHostTheme,
    retryHostAction: () => (unresolvedRevert ? revertHostTheme() : dispatchApply(false)),
    pauseForViewSwitch,
    handleResult,
    handleHostReverted,
    cancelTimeout,
    dispose() {
      cancelTimeout();
      unresolvedRevert = false;
    },
  };
};
