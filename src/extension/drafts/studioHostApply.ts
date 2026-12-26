import { buildWorkbenchColorCustomizations } from "@/shared/infra/vscodePayload";
import { normalizeHexStrict } from "@/shared/model/hexUtils";
import { isFamousThemeId } from "@/shared/model/famousThemes";
import { tokenKeys, type Theme } from "@/shared/model/models";
import { buildFineTuneSettingsPatch, hasFineTunePatchEntries } from "@/shared/infra/vscode";
import { ALL_FINE_TUNE_ROLES, UI_ROLES } from "@/extension/drafts/studioDraftPayload";
import type {
  HostApplyStatus,
  HostThemeMismatchState,
  StudioDraftState,
  StudioDraftTransport,
} from "@/extension/drafts/studioDraftTypes";
import type { BridgeResultMessage } from "@/shared/infra/vscodeBridge";

type HostApplyPlan =
  | { kind: "partial"; expectedHostThemeId?: string }
  | { kind: "full-preview" }
  | { kind: "host-mismatch"; mismatch: HostThemeMismatchState }
  | { kind: "no-changes" };

type DispatchApplyOptions = {
  forceFullPreview?: boolean;
  coalesce?: boolean;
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

const LIVE_PREVIEW_MIN_INTERVAL_MS = 220;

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
  let livePaceTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingApplySignature: string | null = null;
  let queuedLiveApply = false;
  let flushLiveAfterAck = false;
  let lastLiveDispatchAt = -Infinity;
  // A Revert with no successful acknowledgement should be retried as a
  // Revert, never as a fresh Apply of the current local palette.
  let unresolvedRevert = false;

  const cancelTimeout = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const cancelLivePaceTimer = () => {
    if (livePaceTimer !== null) clearTimeout(livePaceTimer);
    livePaceTimer = null;
  };

  const clearQueuedLive = () => {
    cancelLivePaceTimer();
    queuedLiveApply = false;
    flushLiveAfterAck = false;
  };

  const clearStalePacedPending = () => {
    const current = getState();
    if (
      current.hostApply.pendingKind === "live" &&
      current.hostApply.pendingRequestId === null &&
      livePaceTimer === null
    ) {
      updateHostApply({
        status: current.editing.hasChangesFromSource ? "unapplied" : "idle",
        pendingKind: null,
      });
    }
  };

  const scheduleLivePaceFlush = (delayMs: number) => {
    cancelLivePaceTimer();
    livePaceTimer = setTimeout(() => {
      livePaceTimer = null;
      if (isDisposed() || !queuedLiveApply || !getState().hostApply.liveEnabled) {
        clearStalePacedPending();
        return;
      }
      queuedLiveApply = false;
      flushLiveAfterAck = false;
      const result = dispatchApply(true);
      if (!result.sent) clearStalePacedPending();
    }, delayMs);
  };

  const failAction = (lastError: string, status: "error" | "unknown" = "error") => {
    cancelTimeout();
    pendingApplySignature = null;
    clearQueuedLive();
    if (getState().hostApply.liveEnabled && transport.isAvailable())
      transport.postClearLiveApplyQueue();
    updateHostApply({
      status,
      liveEnabled: false,
      pendingRequestId: null,
      pendingKind: null,
      mismatch: null,
      lastError,
    });
  };

  const waitForResult = (requestId: string, action: "apply" | "revert") => {
    timer = setTimeout(() => {
      if (getState().hostApply.pendingRequestId !== requestId) return;
      failAction(`VS Code host ${action} timed out after ${timeoutMs}ms`, "unknown");
    }, timeoutMs);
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
    if (plan.kind === "host-mismatch") {
      clearQueuedLive();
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
    // Pace continuous drag previews so VS Code isn't hammered with overlapping
    // settings.json reloads (which strobe the minimap canvas). Frame 1 goes out
    // immediately; drag end flushes the latest palette immediately via commit.
    if (live && options?.coalesce) {
      if (hostApply.pendingKind === "live" && hostApply.pendingRequestId !== null) {
        queuedLiveApply = true;
        return { sent: false, reason: "live-coalesced" };
      }
      const remainingMs = LIVE_PREVIEW_MIN_INTERVAL_MS - (now() - lastLiveDispatchAt);
      if (remainingMs > 0) {
        queuedLiveApply = true;
        if (livePaceTimer === null) {
          updateHostApply({ status: "pending", pendingKind: "live" });
          scheduleLivePaceFlush(remainingMs);
        }
        return { sent: false, reason: "live-coalesced" };
      }
    }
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
      failAction("VS Code host bridge unavailable");
      return { sent: false, reason: "unavailable" };
    }

    if (!live) {
      clearQueuedLive();
      transport.postClearLiveApplyQueue();
    } else {
      cancelLivePaceTimer();
      queuedLiveApply = false;
      flushLiveAfterAck = false;
      lastLiveDispatchAt = now();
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
      failAction("Failed to post theme apply to VS Code host");
      return { sent: false, requestId, reason: "transport-failed" };
    }

    updateHostApply({
      status: "pending",
      pendingRequestId: requestId,
      pendingKind: live ? "live" : "apply",
      lastError: null,
      mismatch: null,
    });

    waitForResult(requestId, "apply");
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
        if (message.reason === "live-dropped") {
          clearQueuedLive();
          const current = getState();
          updateHostApply({
            status: current.editing.hasChangesFromSource ? "unapplied" : "idle",
            hasHostAppliedState: message.hasAppliedState ?? current.hostApply.hasHostAppliedState,
            pendingRequestId: null,
            pendingKind: null,
            lastError: null,
            mismatch: null,
          });
          return;
        }
        if (message.reason === "host-theme-mismatch") {
          clearQueuedLive();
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
        failAction(message.error ?? "VS Code apply failed");
        return;
      }

      const currentSignature = computeThemeColorSignature(getState().editing.theme);
      const matchesCurrentDraft =
        dispatchedSignature !== null && dispatchedSignature === currentSignature;

      const changed = message.changed !== false;
      const hasApplied =
        message.hasAppliedState ?? (changed || getState().hostApply.hasHostAppliedState);
      const replayQueued =
        queuedLiveApply && !matchesCurrentDraft && getState().hostApply.liveEnabled;
      const flushNow = flushLiveAfterAck;
      queuedLiveApply = false;
      flushLiveAfterAck = false;
      const appliedAt = changed ? (message.appliedAt ?? now()) : getState().hostApply.lastAppliedAt;
      const remainingMs =
        replayQueued && !flushNow ? LIVE_PREVIEW_MIN_INTERVAL_MS - (now() - lastLiveDispatchAt) : 0;

      if (replayQueued && remainingMs > 0) {
        queuedLiveApply = true;
        updateHostApply({
          status: "pending",
          hasHostAppliedState: hasApplied,
          pendingRequestId: null,
          pendingKind: "live",
          lastAckedRequestId: null,
          lastAppliedAt: appliedAt,
          lastAppliedSignature: null,
          lastError: null,
          mismatch: null,
        });
        scheduleLivePaceFlush(remainingMs);
        return;
      }

      updateHostApply({
        status: !matchesCurrentDraft ? "unapplied" : changed ? "applied" : "unchanged",
        hasHostAppliedState: hasApplied,
        pendingRequestId: null,
        pendingKind: null,
        lastAckedRequestId: matchesCurrentDraft ? message.requestId : null,
        lastAppliedAt: changed ? (message.appliedAt ?? now()) : null,
        lastAppliedSignature: matchesCurrentDraft && changed ? currentSignature : null,
        lastError: null,
        mismatch: null,
      });
      if (replayQueued) {
        dispatchApply(true);
      }
      return;
    }

    if (!message.ok) {
      failAction(message.error ?? "VS Code revert failed");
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
      clearQueuedLive();
      transport.postClearLiveApplyQueue();
      const wasPacedLive =
        getState().hostApply.pendingKind === "live" &&
        getState().hostApply.pendingRequestId === null;
      updateHostApply({
        liveEnabled: false,
        mismatch: null,
        ...(wasPacedLive
          ? {
              status: getState().editing.hasChangesFromSource ? "unapplied" : "idle",
              pendingKind: null,
            }
          : {}),
      });
      return;
    }
    updateHostApply({ liveEnabled: true });
    if (getState().draftPersistence.hydrated) {
      dispatchApply(true);
    }
  };

  const flushQueuedLivePreview = () => {
    if (isDisposed() || !getState().hostApply.liveEnabled || !queuedLiveApply) return;
    if (getState().hostApply.pendingRequestId !== null) {
      flushLiveAfterAck = true;
      return;
    }
    clearQueuedLive();
    const result = dispatchApply(true);
    if (!result.sent) clearStalePacedPending();
  };

  const revertHostTheme = (keepLive = false): { sent: boolean; requestId?: string } => {
    if (isDisposed()) return { sent: false };
    unresolvedRevert = true;
    clearQueuedLive();
    transport.postClearLiveApplyQueue();
    cancelTimeout();
    pendingApplySignature = null;

    if (!transport.isAvailable()) {
      failAction("VS Code host bridge unavailable");
      return { sent: false };
    }

    const requestId = nextRequestId("revert");
    const sent = transport.postRevertTheme(requestId);
    if (!sent) {
      failAction("Failed to post theme revert to VS Code host");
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

    waitForResult(requestId, "revert");
    return { sent: true, requestId };
  };

  const handleHostReverted = () => {
    if (isDisposed()) return;
    clearQueuedLive();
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
    clearQueuedLive();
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
    flushQueuedLivePreview,
    setLiveEnabled,
    revertHostTheme,
    retryHostAction: () => (unresolvedRevert ? revertHostTheme() : dispatchApply(false)),
    pauseForViewSwitch,
    handleResult,
    handleHostReverted,
    cancelTimeout,
    dispose() {
      cancelTimeout();
      clearQueuedLive();
      unresolvedRevert = false;
    },
  };
};
