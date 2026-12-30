import type { StudioDraftState } from "@/extension/drafts/studioDraftTypes";
import type { ExtensionStudioCopyKey } from "./extensionStudioCopy";

type DraftStatus = Pick<
  StudioDraftState["draftPersistence"],
  "status" | "hydrated" | "cachedInWebview" | "failedAction" | "canRetry" | "lastError"
>;
type HostStatus = Pick<
  StudioDraftState["hostApply"],
  "status" | "pendingKind" | "liveEnabled" | "lastAppliedAt" | "hasHostAppliedState" | "lastError"
>;
type Translate = (key: ExtensionStudioCopyKey, params?: Record<string, string | number>) => string;

type Recovery = {
  message: string;
  action: "dismissDraftError" | "retryDraft" | "retryHost";
};

type StatusInput = {
  draft: DraftStatus;
  host: HostStatus;
  changedCount: number;
  hasVariants: boolean;
  hasSessionEdits?: boolean;
};

const formatAppliedClock = (timestamp: number) => {
  const date = new Date(timestamp);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
};

function presentDraft(
  { draft, changedCount, hasVariants }: StatusInput,
  t: Translate,
): {
  text: string;
  recovery: Recovery | null;
} {
  if (draft.status === "error") {
    if (!draft.canRetry && draft.failedAction === null && draft.lastError) {
      return {
        text: draft.lastError,
        recovery: { message: draft.lastError, action: "dismissDraftError" },
      };
    }
    return {
      text: t(draft.failedAction === "restore" ? "state.draftRestoreFailed" : "state.saveFailed"),
      recovery: {
        message: t(draft.failedAction === "restore" ? "banner.restoreFailed" : "banner.saveFailed"),
        action: "retryDraft",
      },
    };
  }

  if (draft.status === "saving") return { text: t("state.draftSaving"), recovery: null };
  if (!draft.hydrated) {
    const text = t(
      draft.cachedInWebview ? "state.draftLocalCheckingHost" : "state.draftCheckingHost",
    );
    return { text, recovery: null };
  }

  // Cached edits and empty host responses are not save acknowledgements.
  if (draft.status !== "saved") {
    const text = t(
      changedCount > 0 || hasVariants ? "state.draftNotSavedToHost" : "state.draftNone",
    );
    return { text, recovery: null };
  }

  const text =
    changedCount === 1
      ? t("state.draftEditSaved", { count: changedCount })
      : changedCount > 1
        ? t("state.draftEditsSaved", { count: changedCount })
        : t("state.draftSaved");
  return { text, recovery: null };
}

export function presentExtensionStudioStatus(input: StatusInput, t: Translate) {
  const { draft, host } = input;
  const draftStatus = presentDraft(input, t);
  const hostFailed = host.status === "unknown" || host.status === "error";
  let appliedText = t("state.notApplied");
  if (host.status === "unknown") {
    appliedText = t("state.hostUnknown");
  } else if (host.status === "unchanged") {
    appliedText = t("state.unchanged");
  } else if (
    (host.status === "applied" || (host.status === "pending" && host.pendingKind === "live")) &&
    host.lastAppliedAt
  ) {
    appliedText = t("state.appliedAt", { time: formatAppliedClock(host.lastAppliedAt) });
  } else if (host.hasHostAppliedState) {
    const edited =
      (host.status === "unapplied" || (host.status === "pending" && host.pendingKind === "live")) &&
      (host.lastAppliedAt !== null || input.hasSessionEdits);
    appliedText = t(edited ? "state.unappliedChanges" : "status.previousApply");
  } else if (!draft.hydrated && !hostFailed) {
    appliedText = t(draft.status === "error" ? "state.hostUnknown" : "state.appliedChecking");
  }

  // Keep the actionable draft error above an independent host error.
  const recovery: Recovery | null =
    draftStatus.recovery ??
    (hostFailed
      ? {
          message:
            host.status === "unknown"
              ? t("banner.timeoutUnknown")
              : host.lastError || t("state.notApplied"),
          action: "retryHost",
        }
      : null);

  return {
    draft: { text: draftStatus.text, danger: draft.status === "error" },
    applied: { text: appliedText, danger: hostFailed },
    live: {
      summaryLabel: t(host.liveEnabled ? "state.liveOn" : "state.liveOff"),
      actionLabel: t(host.liveEnabled ? "live.shortOn" : "live.shortOff"),
    },
    busy: host.status === "pending" && host.pendingKind !== "live",
    applyLabel: t(host.pendingKind === "apply" ? "action.applying" : "action.applyShort"),
    revertLabel: t(host.pendingKind === "revert" ? "action.reverting" : "action.revert"),
    recovery,
  };
}
