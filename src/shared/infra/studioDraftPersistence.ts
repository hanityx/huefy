import { cloneTheme, touchTheme } from "@/shared/model/models";
import { getChangedFineTuneRoles, type FineTuneRoleKey } from "@/shared/infra/vscode";
import {
  MAX_STUDIO_SAVED_VARIANTS,
  cloneVariants,
  isPlainObject,
  readCachedDraft,
  serializeStudioDraftExport,
  validateStudioDraftPayload,
} from "@/shared/infra/studioDraftPayload";
import { createStudioDraftJournal } from "@/shared/infra/studioDraftJournal";
import type { StudioDraftState, StudioDraftTransport } from "@/shared/infra/studioDraftTypes";
import type {
  BridgeResultMessage,
  StudioDraftPayload,
  StudioDraftStateMessage,
} from "@/shared/infra/vscodeBridge";

type PersistenceOptions = {
  getState: () => StudioDraftState;
  setState: (next: StudioDraftState) => void;
  isDisposed: () => boolean;
  nextRequestId: (prefix: string) => string;
  transport: Pick<
    StudioDraftTransport,
    | "isAvailable"
    | "readCachedDraft"
    | "writeCachedDraft"
    | "requestStudioDraft"
    | "saveStudioDraft"
    | "clearStudioDraft"
    | "checkpointStudioDraft"
  >;
  timeoutMs: number;
  now: () => number;
  makeEmptyDraft: () => Pick<StudioDraftState, "source" | "editing" | "savedVariants">;
  cancelHostApplyTimeout: () => void;
  notifyRestoreFailure: (reason: "restore-timeout" | "restore-error") => void;
  takeBufferedLiveSync: (policy: "discard" | "if-no-deeplink" | "always") => (() => void) | null;
  flushPendingDeeplink: () => boolean;
};

const sourceFromDraft = (draft: StudioDraftPayload): StudioDraftState["source"] => ({
  theme: cloneTheme(draft.sourceTheme),
  ...(draft.sourceLabel ? { label: draft.sourceLabel } : {}),
  ...(draft.sourceId ? { id: draft.sourceId } : {}),
  ...(draft.sourceKind ? { kind: draft.sourceKind } : {}),
});

const contentFromDraft = (
  draft: StudioDraftPayload,
  changedRoles: FineTuneRoleKey[],
  extraTouchedRoles: Iterable<FineTuneRoleKey> = [],
) => ({
  source: sourceFromDraft(draft),
  editing: {
    theme: cloneTheme(draft.editingTheme),
    changedRoles,
    sessionTouchedRoles: Array.from(new Set([...changedRoles, ...extraTouchedRoles])),
    updatedAt: draft.updatedAt,
    hasChangesFromSource: changedRoles.length > 0,
  },
  savedVariants: cloneVariants(draft.savedVariants ?? []),
});

export const createStudioDraftPersistence = ({
  getState,
  setState,
  isDisposed,
  nextRequestId,
  transport,
  timeoutMs,
  now,
  makeEmptyDraft,
  cancelHostApplyTimeout,
  notifyRestoreFailure,
  takeBufferedLiveSync,
  flushPendingDeeplink,
}: PersistenceOptions) => {
  const clientId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  const editId = () => `${clientId}:${getState().editGeneration}`;
  let cachedEdit: { draft: StudioDraftPayload; gen: number } | undefined;

  const journal = createStudioDraftJournal();
  let pendingDraftSaveUpdatedAt: number | null = null;
  let pendingDraftSaveEditGeneration: number | null = null;
  let confirmedHostRevision: number | null = null;
  let lastSavedEditGeneration = 0;
  let inFlightDraftSaveRequestId: string | null = null;
  let timedOutDraftSaveRequestId: string | null = null;
  let queuedSaveAfterInFlight = false;
  let hasUnreconciledConflict = false;
  let reconcilingConflict = false;
  let pendingCapacityConflictError: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cancelTimeout = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const pauseLiveAfterDraftTimeout = (): StudioDraftState["hostApply"] => {
    const current = getState().hostApply;
    // Draft IO and explicit Apply/Revert have independent acknowledgements.
    // Pause automatic Live writes without dropping a manual receipt or timer.
    if (current.pendingKind !== "live") return { ...current, liveEnabled: false };
    cancelHostApplyTimeout();
    return {
      ...current,
      liveEnabled: false,
      status: "unknown",
      pendingRequestId: null,
      pendingKind: null,
    };
  };

  const buildCurrentDraftPayload = (includeBaseRevision = false): StudioDraftPayload => {
    const { source, editing, savedVariants } = getState();
    return {
      version: 1,
      sourceTheme: cloneTheme(source.theme),
      editingTheme: cloneTheme(editing.theme),
      ...(source.label ? { sourceLabel: source.label } : {}),
      ...(source.id ? { sourceId: source.id } : {}),
      ...(source.kind ? { sourceKind: source.kind } : {}),
      ...(savedVariants.length > 0 ? { savedVariants: cloneVariants(savedVariants) } : {}),
      updatedAt: editing.updatedAt,
      ...(includeBaseRevision && confirmedHostRevision !== null
        ? {
            baseRevision: confirmedHostRevision,
            editId: editId(),
            replacedSource: journal.hasReplacement(),
            deletedVariantIds: journal.deletedVariantIds(),
          }
        : {}),
    };
  };

  const writeDraftToWebviewCache = (draft: StudioDraftPayload | undefined): boolean => {
    if (!draft) {
      return transport.writeCachedDraft(undefined);
    }
    // setState alone is not a close barrier. While a save or reconciliation is
    // pending, send the latest intent through a separate, write-ahead host channel.
    if (
      confirmedHostRevision !== null &&
      journal.hasPending() &&
      (inFlightDraftSaveRequestId !== null || hasUnreconciledConflict || reconcilingConflict)
    ) {
      transport.checkpointStudioDraft?.(buildCurrentDraftPayload(true));
    }
    const pendingDelta = journal.serialize();
    if (!pendingDelta) {
      return transport.writeCachedDraft(draft);
    }
    return transport.writeCachedDraft({
      ...draft,
      __pendingDelta: pendingDelta,
      ...(confirmedHostRevision !== null
        ? { editId: editId(), baseRevision: confirmedHostRevision }
        : {}),
    } as StudioDraftPayload);
  };

  const updatePersistence = (
    patch: Partial<StudioDraftState["draftPersistence"]>,
    hostApply?: StudioDraftState["hostApply"],
  ) => {
    const state = getState();
    setState({
      ...state,
      draftPersistence: { ...state.draftPersistence, ...patch },
      ...(hostApply ? { hostApply } : {}),
    });
  };

  const cacheCurrentDraft = (reportCacheResult = false) => {
    const cached = writeDraftToWebviewCache(buildCurrentDraftPayload());
    if (reportCacheResult && cached !== getState().draftPersistence.cachedInWebview) {
      updatePersistence({ cachedInWebview: cached });
    }
  };

  const dispatchSaveDraft = (): { sent: boolean; requestId?: string } => {
    if (isDisposed()) return { sent: false };
    // Coalesce writes while a save or an authoritative re-read owns this base revision.
    if (hasUnreconciledConflict || reconcilingConflict || inFlightDraftSaveRequestId !== null) {
      queuedSaveAfterInFlight = true;
      cacheCurrentDraft(true);
      return { sent: false };
    }

    const draft = buildCurrentDraftPayload(true);
    const cached = writeDraftToWebviewCache(draft);

    if (!transport.isAvailable()) {
      updatePersistence({
        cachedInWebview: cached,
        status: "idle",
        pendingRequestId: null,
        failedAction: null,
        canRetry: false,
        lastError: null,
      });
      return { sent: false };
    }

    const requestId = nextRequestId("draft-save");
    cancelTimeout();
    pendingDraftSaveUpdatedAt = draft.updatedAt;
    pendingDraftSaveEditGeneration = getState().editGeneration;
    inFlightDraftSaveRequestId = requestId;
    const priorTimedOutId = timedOutDraftSaveRequestId;
    timedOutDraftSaveRequestId = null;

    const payloadToSend: StudioDraftPayload = priorTimedOutId
      ? { ...draft, afterRequestId: priorTimedOutId }
      : draft;

    const sent = transport.saveStudioDraft(payloadToSend, requestId);
    if (!sent) {
      inFlightDraftSaveRequestId = null;
      timedOutDraftSaveRequestId = priorTimedOutId;
      pendingDraftSaveUpdatedAt = null;
      pendingDraftSaveEditGeneration = null;
      updatePersistence({
        cachedInWebview: cached,
        status: "error",
        pendingRequestId: null,
        failedAction: "save",
        canRetry: true,
        lastError: "Failed to post studio draft save to VS Code host",
      });
      return { sent: false, requestId };
    }

    updatePersistence({
      cachedInWebview: cached,
      status: "saving",
      pendingRequestId: requestId,
      failedAction: null,
      canRetry: false,
      lastError: null,
    });

    timer = setTimeout(() => {
      timer = null;
      if (getState().draftPersistence.pendingRequestId !== requestId) return;
      inFlightDraftSaveRequestId = null;
      // Preserve timed-out requestId so subsequent pagehide or follow-up saves still
      // chain behind it on the Extension Host if the slow save eventually commits.
      timedOutDraftSaveRequestId = requestId;
      pendingDraftSaveUpdatedAt = null;
      pendingDraftSaveEditGeneration = null;
      updatePersistence(
        {
          status: "error",
          pendingRequestId: null,
          failedAction: "save",
          canRetry: true,
          lastError: `VS Code draft save timed out after ${timeoutMs}ms`,
        },
        pauseLiveAfterDraftTimeout(),
      );
    }, timeoutMs);

    return { sent: true, requestId };
  };

  const handleStudioDraftState = (message: StudioDraftStateMessage) => {
    if (isDisposed()) return;
    const { pendingRequestId, status } = getState().draftPersistence;
    // Restoration must not clear the receipt or timer of an active save/Clear.
    // Untagged hydration remains valid when no write is pending (legacy hosts).
    if (status === "saving") return;
    if (
      message.requestId !== undefined &&
      (status !== "restoring" || message.requestId !== pendingRequestId)
    ) {
      return;
    }

    cancelTimeout();
    if (message.awaitingDecision !== undefined) {
      const pending = getState().draftPersistence.pendingRequestId;
      if (!message.awaitingDecision && pending) startRestoreTimeout(pending);
      return;
    }

    const hasAppliedState =
      typeof message.hasAppliedState === "boolean"
        ? message.hasAppliedState
        : getState().hostApply.hasHostAppliedState;
    const reconcileHostApply = (
      current: StudioDraftState["hostApply"],
      hasChangesFromSource: boolean,
      nextStatusOverride?: StudioDraftState["hostApply"]["status"],
    ): StudioDraftState["hostApply"] => {
      const manualHostActionPending =
        current.status === "pending" &&
        (current.pendingKind === "apply" || current.pendingKind === "revert");
      const clearedByHost = !manualHostActionPending && message.hasAppliedState === false;
      const fallbackStatus = hasChangesFromSource ? "unapplied" : "idle";
      const baseStatus = nextStatusOverride ?? current.status;
      const status = clearedByHost && baseStatus === "applied" ? fallbackStatus : baseStatus;
      return {
        ...current,
        status,
        hasHostAppliedState: hasAppliedState,
        ...(clearedByHost
          ? {
              lastAckedRequestId: null,
              lastAppliedAt: null,
              lastAppliedSignature: null,
              ...(current.hasHostAppliedState || current.status === "applied"
                ? { liveEnabled: false }
                : {}),
            }
          : {}),
      };
    };
    const hostActiveUpdate =
      message.activeThemeId || message.activeThemeLabel
        ? {
            hostActiveTheme: {
              id: message.activeThemeId ?? getState().hostActiveTheme.id,
              label: message.activeThemeLabel ?? getState().hostActiveTheme.label,
            },
            installedThemes: {
              ...getState().installedThemes,
              activeThemeId: message.activeThemeId ?? getState().installedThemes.activeThemeId,
              activeThemeLabel:
                message.activeThemeLabel ?? getState().installedThemes.activeThemeLabel,
            },
          }
        : {};

    const validatedHostDraft = message.draft ? validateStudioDraftPayload(message.draft) : null;
    if (!message.ok || (message.draft != null && !validatedHostDraft)) {
      takeBufferedLiveSync("discard");
      updatePersistence(
        {
          hydrated: false,
          status: "error",
          pendingRequestId: null,
          failedAction: "restore",
          canRetry: true,
          lastError: message.error ?? "Failed to restore studio draft from VS Code host",
        },
        {
          ...getState().hostApply,
          hasHostAppliedState: hasAppliedState,
        },
      );
      // Never apply over an unknown host draft; the deeplink stays queued for Retry.
      notifyRestoreFailure("restore-error");
      return;
    }

    let resolvedThrough = 0;
    for (const id of message.resolvedEditIds ?? []) {
      if (id.startsWith(clientId + ":")) {
        resolvedThrough = Math.max(resolvedThrough, Number(id.split(":")[1]));
      }
      if (cachedEdit?.draft.editId === id)
        resolvedThrough = Math.max(resolvedThrough, cachedEdit.gen);
    }
    if (
      cachedEdit?.draft.baseRevision !== undefined &&
      cachedEdit.draft.baseRevision < (message.clearedRevision ?? 0)
    ) {
      resolvedThrough = Math.max(resolvedThrough, cachedEdit.gen);
    }
    if (resolvedThrough > 0) {
      // The host resolved only edits included in this panel's checkpoint.
      // Never acknowledge edits made after the read started.
      cachedEdit = undefined;
      journal.acknowledgeUpTo(resolvedThrough);
      lastSavedEditGeneration = Math.max(lastSavedEditGeneration, resolvedThrough);
      reconcilingConflict = false;
      hasUnreconciledConflict = false;
      queuedSaveAfterInFlight = false;
      timedOutDraftSaveRequestId = null;
    }
    const shouldMergeLocalEdits = journal.hasPending() || reconcilingConflict;
    if (shouldMergeLocalEdits) {
      cachedEdit = undefined;
      takeBufferedLiveSync("discard");
      const wasConflictReconcile = reconcilingConflict;
      reconcilingConflict = false;
      hasUnreconciledConflict = false;
      confirmedHostRevision = validatedHostDraft?.revision ?? message.clearedRevision ?? 0;
      timedOutDraftSaveRequestId = null;

      const variantRebase = validatedHostDraft
        ? journal.rebaseVariants(validatedHostDraft.savedVariants)
        : { variants: cloneVariants(getState().savedVariants), overflowedLocalVariants: [] };
      const mergedVariants = variantRebase.variants;
      const capacityError =
        variantRebase.overflowedLocalVariants.length > 0
          ? `Could not save variant (${variantRebase.overflowedLocalVariants
              .map((v) => v.name)
              .join(
                ", ",
              )}): maximum of ${MAX_STUDIO_SAVED_VARIANTS} saved variants reached after syncing another window. Delete a variant and try again.`
          : null;

      const current = getState();
      let nextSource = current.source;
      let nextEditingTheme = current.editing.theme;
      let nextChangedRoles = current.editing.changedRoles;
      let nextTouchedRoles = current.editing.sessionTouchedRoles;

      if (validatedHostDraft && !journal.hasReplacement()) {
        // Restore the COMPLETE host draft (sourceTheme, label, id, untouched editing colors)
        // and replay ONLY currently unacknowledged local role edits on top.
        nextSource = sourceFromDraft(validatedHostDraft);
        nextEditingTheme = touchTheme(journal.replayRoles(validatedHostDraft.editingTheme), now());
        nextChangedRoles = getChangedFineTuneRoles(nextSource.theme, nextEditingTheme);
        nextTouchedRoles = Array.from(
          new Set<FineTuneRoleKey>([...nextChangedRoles, ...journal.roleKeys()]),
        );
      }

      const hasRemainingLocalDeltaToPersist = journal.hasPending();
      pendingCapacityConflictError = hasRemainingLocalDeltaToPersist ? capacityError : null;

      setState({
        ...getState(),
        ...hostActiveUpdate,
        source: nextSource,
        editing: {
          theme: nextEditingTheme,
          changedRoles: nextChangedRoles,
          sessionTouchedRoles: nextTouchedRoles,
          updatedAt: nextEditingTheme.meta.updatedAt,
          hasChangesFromSource: nextChangedRoles.length > 0,
        },
        savedVariants: mergedVariants,
        draftPersistence: {
          ...getState().draftPersistence,
          hydrated: true,
          status:
            capacityError && !hasRemainingLocalDeltaToPersist
              ? "error"
              : getState().draftPersistence.status,
          pendingRequestId: null,
          failedAction: null,
          canRetry: false,
          lastError: capacityError,
        },
        hostApply: reconcileHostApply(getState().hostApply, nextChangedRoles.length > 0),
      });
      queuedSaveAfterInFlight = false;
      if (hasRemainingLocalDeltaToPersist) {
        dispatchSaveDraft();
      } else {
        lastSavedEditGeneration = getState().editGeneration;
        writeDraftToWebviewCache(buildCurrentDraftPayload(false));
      }
      if (!wasConflictReconcile) {
        flushPendingDeeplink();
      }
      return;
    }

    if (validatedHostDraft) {
      confirmedHostRevision = validatedHostDraft.revision ?? 0;
      timedOutDraftSaveRequestId = null;
      lastSavedEditGeneration = getState().editGeneration;
      journal.clear();
      hasUnreconciledConflict = false;
      reconcilingConflict = false;
      const changedRoles = getChangedFineTuneRoles(
        validatedHostDraft.sourceTheme,
        validatedHostDraft.editingTheme,
      );
      const restoredSource = sourceFromDraft(validatedHostDraft);
      const isExplicitExternalSource =
        restoredSource.kind === "installed" ||
        restoredSource.kind === "sample" ||
        (restoredSource.kind === undefined && Boolean(restoredSource.id));
      const canAcceptBufferedLiveSync = changedRoles.length === 0 && !isExplicitExternalSource;
      const bufferedLiveSync = takeBufferedLiveSync(
        canAcceptBufferedLiveSync ? "if-no-deeplink" : "discard",
      );
      const cached = writeDraftToWebviewCache(validatedHostDraft);
      const hostApply = getState().hostApply;
      // Hydrating saved colors does not finish an explicit host operation.
      const manualHostActionPending =
        hostApply.status === "pending" &&
        (hostApply.pendingKind === "apply" || hostApply.pendingKind === "revert");

      setState({
        ...getState(),
        ...hostActiveUpdate,
        ...contentFromDraft(validatedHostDraft, changedRoles),
        draftPersistence: {
          status: "saved",
          hydrated: true,
          confirmedUpdatedAt: validatedHostDraft.updatedAt,
          pendingRequestId: null,
          failedAction: null,
          canRetry: false,
          lastError: null,
          cachedInWebview: cached,
        },
        hostApply: reconcileHostApply(
          hostApply,
          changedRoles.length > 0,
          manualHostActionPending ? "pending" : changedRoles.length > 0 ? "unapplied" : "idle",
        ),
      });

      if (!flushPendingDeeplink()) bufferedLiveSync?.();
      return;
    }

    confirmedHostRevision = message.clearedRevision ?? 0;
    if (message.clearedRevision !== undefined) {
      writeDraftToWebviewCache(undefined);
    }
    lastSavedEditGeneration = getState().editGeneration;
    const bufferedLiveSync = takeBufferedLiveSync("always");

    setState({
      ...getState(),
      ...hostActiveUpdate,
      ...(message.clearedRevision !== undefined ? makeEmptyDraft() : {}),
      draftPersistence: {
        ...getState().draftPersistence,
        hydrated: true,
        status: "idle",
        pendingRequestId: null,
        failedAction: null,
        canRetry: false,
        lastError: null,
      },
      hostApply: reconcileHostApply(
        getState().hostApply,
        message.clearedRevision !== undefined ? false : getState().editing.hasChangesFromSource,
      ),
    });

    bufferedLiveSync?.();
    flushPendingDeeplink();
  };

  const handleSaveReceipt = (
    message: Extract<BridgeResultMessage, { type: "studio-draft-result" }>,
  ) => {
    if (isDisposed()) return;
    if (getState().draftPersistence.pendingRequestId !== message.requestId) {
      return;
    }

    cancelTimeout();
    inFlightDraftSaveRequestId = null;
    timedOutDraftSaveRequestId = null;
    const savedUpdatedAt = pendingDraftSaveUpdatedAt;
    const savedEditGeneration = pendingDraftSaveEditGeneration;
    pendingDraftSaveUpdatedAt = null;
    pendingDraftSaveEditGeneration = null;

    if (!message.ok) {
      if (message.conflict) {
        // NEVER adopt the newer host revision without its body: reload and reconcile
        // local edits onto the authoritative host draft before any subsequent save/flush.
        hasUnreconciledConflict = true;
        reconcilingConflict = true;
        queuedSaveAfterInFlight = false;
        updatePersistence({
          status: "error",
          pendingRequestId: null,
          failedAction: "save",
          canRetry: true,
          lastError: message.error ?? "Studio draft conflict detected; reconciling with host",
        });
        if (transport.isAvailable()) {
          requestHostRestore();
        }
        return;
      }

      updatePersistence({
        status: "error",
        pendingRequestId: null,
        failedAction: savedUpdatedAt === null ? "clear" : "save",
        canRetry: true,
        lastError: message.error ?? "Failed to persist studio draft",
      });
      return;
    }

    hasUnreconciledConflict = false;
    if (message.revision !== undefined) {
      confirmedHostRevision = message.revision;
    } else if (confirmedHostRevision !== null) {
      confirmedHostRevision += 1;
    } else {
      confirmedHostRevision = 1;
    }
    if (savedEditGeneration !== null) {
      lastSavedEditGeneration = Math.max(lastSavedEditGeneration, savedEditGeneration);
      journal.acknowledgeUpTo(savedEditGeneration);
    }
    if (getState().editGeneration <= lastSavedEditGeneration) {
      journal.clear();
    }
    const refreshedCache =
      savedUpdatedAt === null
        ? writeDraftToWebviewCache(undefined)
        : writeDraftToWebviewCache(buildCurrentDraftPayload(false));

    const carryCapacityError = pendingCapacityConflictError;
    pendingCapacityConflictError = null;

    updatePersistence({
      status: carryCapacityError ? "error" : savedUpdatedAt === null ? "idle" : "saved",
      confirmedUpdatedAt: savedUpdatedAt === null ? null : (message.savedAt ?? savedUpdatedAt),
      pendingRequestId: null,
      failedAction: null,
      canRetry: false,
      lastError: carryCapacityError,
      cachedInWebview: refreshedCache,
    });

    if (queuedSaveAfterInFlight || getState().editGeneration > lastSavedEditGeneration) {
      queuedSaveAfterInFlight = false;
      dispatchSaveDraft();
    }
  };

  function startRestoreTimeout(requestId: string) {
    timer = setTimeout(() => {
      timer = null;
      if (getState().draftPersistence.pendingRequestId !== requestId) return;
      updatePersistence(
        {
          hydrated: false,
          status: "error",
          pendingRequestId: null,
          failedAction: "restore",
          canRetry: true,
          lastError: `VS Code draft restore timed out after ${timeoutMs}ms`,
        },
        pauseLiveAfterDraftTimeout(),
      );
      // Retain the deeplink and the host's persisted draft until Retry can restore safely.
      notifyRestoreFailure("restore-timeout");
    }, timeoutMs);
  }

  function requestHostRestore(): { sent: boolean; requestId?: string } {
    if (isDisposed()) return { sent: false };
    if (!transport.isAvailable()) {
      updatePersistence({
        hydrated: true,
        status: "idle",
        pendingRequestId: null,
        failedAction: null,
        canRetry: false,
        lastError: null,
      });
      return { sent: false };
    }

    const requestId = nextRequestId("draft-restore");
    cancelTimeout();

    const sent = transport.requestStudioDraft(requestId, cachedEdit?.draft);
    if (!sent) {
      updatePersistence({
        hydrated: false,
        status: "error",
        pendingRequestId: null,
        failedAction: "restore",
        canRetry: true,
        lastError: "Failed to request studio draft from VS Code host",
      });
      return { sent: false, requestId };
    }

    updatePersistence({
      hydrated: false,
      status: "restoring",
      pendingRequestId: requestId,
      failedAction: null,
      canRetry: false,
      lastError: null,
    });

    startRestoreTimeout(requestId);

    return { sent: true, requestId };
  }

  const persistDraftOnPageHide = (): boolean => {
    if (isDisposed()) return false;
    const isDirty = getState().editGeneration > lastSavedEditGeneration || journal.hasPending();
    if (!isDirty) {
      return false;
    }
    const draft = buildCurrentDraftPayload(!hasUnreconciledConflict && !reconcilingConflict);
    const cached = writeDraftToWebviewCache(draft);
    // Durably flush dirty hydrated drafts to Extension Host on panel close/pagehide so
    // coalesced edits survive webview setState destruction. When a save is already in
    // flight from this panel, chain via `afterRequestId` so the host serializes it behind
    // the in-flight save and advances baseRevision ONLY if the prior save succeeded.
    if (
      getState().draftPersistence.hydrated &&
      !hasUnreconciledConflict &&
      !reconcilingConflict &&
      transport.isAvailable()
    ) {
      const chainAfterId = inFlightDraftSaveRequestId ?? timedOutDraftSaveRequestId;
      const flushDraft: StudioDraftPayload = chainAfterId
        ? { ...draft, afterRequestId: chainAfterId }
        : draft;
      const requestId = nextRequestId("draft-pagehide");
      transport.saveStudioDraft(flushDraft, requestId);
    }
    return cached;
  };

  const readCachedState = (): StudioDraftState | null => {
    const cachedRaw = transport.readCachedDraft();
    const cachedDraft = readCachedDraft(cachedRaw);
    if (!cachedDraft) return null;

    let nextEditGen = getState().editGeneration;
    if (isPlainObject(cachedRaw) && isPlainObject(cachedRaw.__pendingDelta)) {
      const candidateGeneration = nextEditGen + 1;
      if (journal.restoreCachedDelta(cachedRaw.__pendingDelta, candidateGeneration)) {
        nextEditGen = candidateGeneration;
        const key =
          typeof cachedRaw.editId === "string" &&
          /^[a-z0-9-]{1,40}:\d{1,15}$/.test(cachedRaw.editId)
            ? cachedRaw.editId
            : clientId + ":0";
        cachedEdit = { draft: { ...cachedDraft, editId: key }, gen: candidateGeneration };
      }
    }

    const changedRoles = getChangedFineTuneRoles(cachedDraft.sourceTheme, cachedDraft.editingTheme);
    return {
      ...getState(),
      ...contentFromDraft(cachedDraft, changedRoles, journal.roleKeys()),
      draftPersistence: {
        ...getState().draftPersistence,
        cachedInWebview: true,
      },
      hostApply: {
        ...getState().hostApply,
        status: changedRoles.length > 0 ? "unapplied" : "idle",
      },
      editGeneration: nextEditGen,
    };
  };

  const retryPersistence = (): { sent: boolean; requestId?: string } => {
    if (getState().draftPersistence.status === "restoring") return { sent: false };
    if (getState().draftPersistence.failedAction === "restore" || hasUnreconciledConflict) {
      return requestHostRestore();
    }
    if (getState().draftPersistence.failedAction === "clear") {
      return clearDraft();
    }
    if (
      getState().draftPersistence.failedAction === null &&
      !getState().draftPersistence.canRetry
    ) {
      return { sent: false };
    }
    return dispatchSaveDraft();
  };

  const dismissPersistenceError = () => {
    if (getState().draftPersistence.status !== "error" || getState().draftPersistence.canRetry) {
      return;
    }
    pendingCapacityConflictError = null;
    updatePersistence({
      status: getState().draftPersistence.confirmedUpdatedAt !== null ? "saved" : "idle",
      lastError: null,
    });
  };

  const clearDraft = (): { sent: boolean; requestId?: string } => {
    if (isDisposed()) return { sent: false };
    journal.clear();
    hasUnreconciledConflict = false;
    reconcilingConflict = false;
    timedOutDraftSaveRequestId = null;
    writeDraftToWebviewCache(undefined);
    cancelTimeout();
    pendingDraftSaveUpdatedAt = null;

    if (!transport.isAvailable()) {
      updatePersistence({
        status: "idle",
        confirmedUpdatedAt: null,
        pendingRequestId: null,
        failedAction: null,
        canRetry: false,
        lastError: null,
        cachedInWebview: false,
      });
      return { sent: false };
    }

    cachedEdit = undefined;
    const requestId = nextRequestId("draft-clear");
    inFlightDraftSaveRequestId = null;
    queuedSaveAfterInFlight = false;
    pendingDraftSaveEditGeneration = getState().editGeneration;
    const sent = transport.clearStudioDraft(requestId);
    if (!sent) {
      updatePersistence({
        status: "error",
        pendingRequestId: null,
        failedAction: "clear",
        canRetry: true,
        lastError: "Failed to post clear studio draft to VS Code host",
        cachedInWebview: false,
      });
      return { sent: false, requestId };
    }

    updatePersistence({
      status: "saving",
      pendingRequestId: requestId,
      failedAction: null,
      canRetry: false,
      lastError: null,
      cachedInWebview: false,
    });

    timer = setTimeout(() => {
      timer = null;
      if (getState().draftPersistence.pendingRequestId !== requestId) return;
      updatePersistence(
        {
          status: "error",
          pendingRequestId: null,
          failedAction: "clear",
          canRetry: true,
          lastError: `VS Code clear draft timed out after ${timeoutMs}ms`,
        },
        pauseLiveAfterDraftTimeout(),
      );
    }, timeoutMs);

    return { sent: true, requestId };
  };

  return {
    readCachedState,
    requestHostRestore,
    handleStudioDraftState,
    handleSaveReceipt,
    save: dispatchSaveDraft,
    cacheCurrentDraft,
    retryPersistence,
    dismissPersistenceError,
    clearDraft,
    persistDraftOnPageHide,
    exportDraftJson: () => serializeStudioDraftExport(buildCurrentDraftPayload()),
    cancelTimeout,
    blocksAmbientSync: () =>
      journal.hasPending() ||
      inFlightDraftSaveRequestId !== null ||
      hasUnreconciledConflict ||
      reconcilingConflict,
    recordRoleEdits: journal.recordRoleEdits,
    recordSourceReplacement: journal.recordSourceReplacement,
    recordVariantAdded: journal.recordVariantAdded,
    recordVariantDeleted: journal.recordVariantDeleted,
  };
};
