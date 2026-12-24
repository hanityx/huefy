import { createLatestOnlyLiveApplyQueue } from "../host/liveApplyQueue";
import { createPanelDraftChannel, type ResolveDraftConflict } from "../host/studioDraftRecovery";
import type { StudioDraftStorage } from "../host/studioDraftStorage";
import {
  sanitizeThemePayload,
  SettingsConflictError,
  type ApplyPayload,
  type ThemePayload,
} from "./stateGuards";
import { hasThemePayloadEntries } from "../themeArtifacts/themeApply";

const MAX_COPY_TEXT_CHARS = 512 * 1024;

type ThemeMessageType =
  | "apply-theme"
  | "revert-theme"
  | "clear-live-apply"
  | "request-current-theme-snapshot"
  | "list-installed-themes"
  | "load-installed-theme"
  | "list-installed-fonts"
  | "set-editor-font"
  | "request-studio-draft"
  | "checkpoint-studio-draft"
  | "save-studio-draft"
  | "clear-studio-draft"
  | "copy-text"
  | "webview-ready"
  | "recipe-consumed";

export type ThemeMessage = {
  type: ThemeMessageType;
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

export type QueuedLiveApplyItem = {
  payload: ThemePayload;
  requestId?: string;
  colorsOnly: boolean;
  expectedHostThemeId?: string;
};

const themeMessageTypes = new Set<ThemeMessageType>([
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
]);

const isRecord = (input: unknown): input is Record<string, unknown> =>
  Boolean(input) && typeof input === "object" && !Array.isArray(input);

export const parseThemeMessage = (input: unknown): ThemeMessage | null => {
  if (!isRecord(input)) return null;
  const type = input.type;
  if (typeof type !== "string") return null;
  if (!themeMessageTypes.has(type as ThemeMessageType)) return null;

  const requestId =
    typeof input.requestId === "string" && input.requestId.length > 0 ? input.requestId : undefined;
  const colorsOnly = typeof input.colorsOnly === "boolean" ? input.colorsOnly : undefined;
  const live = typeof input.live === "boolean" ? input.live : undefined;
  const expectedHostThemeId =
    typeof input.expectedHostThemeId === "string" && input.expectedHostThemeId.trim().length > 0
      ? input.expectedHostThemeId.trim()
      : undefined;
  const commandId =
    typeof input.commandId === "string" &&
    input.commandId.trim().length > 0 &&
    input.commandId.trim().length <= 128
      ? input.commandId.trim()
      : undefined;
  const themeId =
    typeof input.themeId === "string" && input.themeId.trim().length > 0
      ? input.themeId.trim()
      : undefined;
  const fontFamily = typeof input.fontFamily === "string" ? input.fontFamily : undefined;
  const restoreRaw = typeof input.restoreRaw === "boolean" ? input.restoreRaw : undefined;
  const text = typeof input.text === "string" ? input.text : undefined;

  return {
    type: type as ThemeMessageType,
    ...(requestId ? { requestId } : {}),
    ...(Object.prototype.hasOwnProperty.call(input, "payload") ? { payload: input.payload } : {}),
    ...(colorsOnly !== undefined ? { colorsOnly } : {}),
    ...(live !== undefined ? { live } : {}),
    ...(expectedHostThemeId ? { expectedHostThemeId } : {}),
    ...(commandId ? { commandId } : {}),
    ...(themeId ? { themeId } : {}),
    ...(fontFamily !== undefined ? { fontFamily } : {}),
    ...(restoreRaw !== undefined ? { restoreRaw } : {}),
    ...(Object.prototype.hasOwnProperty.call(input, "draft") ? { draft: input.draft } : {}),
    ...(text !== undefined ? { text } : {}),
  };
};

export type CreateWebviewMessageHandlerOptions = {
  postToPanel: (message: unknown) => Promise<boolean>;
  applyLiveThemePayload: ApplyPayload;
  applyThemePayloadByMode: ApplyPayload;
  revertTheme: () => Promise<boolean | void>;
  postCurrentThemeSnapshot: (requestId?: string) => Promise<void>;
  postInstalledThemes: (requestId?: string) => Promise<void>;
  postInstalledThemeSnapshot: (themeId: string, requestId?: string) => Promise<void>;
  postInstalledFonts?: (requestId?: string) => Promise<void>;
  setEditorFont?: (
    fontFamily: string,
    options?: { restoreRaw?: boolean },
  ) => Promise<{
    activeFontFamily: string;
    rawFontFamily: string;
    hasExplicitSetting: boolean;
    hasWorkspaceOverride?: boolean;
    canRestoreOriginal?: boolean;
  }>;
  studioDraftStorage: StudioDraftStorage;
  hasAppliedState: () => boolean;
  copyText: (text: string) => Promise<void>;
  flushPendingApplyRecipe: () => Promise<void>;
  onWebviewReady?: () => Promise<void>;
  acknowledgePendingApplyRecipe?: (commandId: string) => void;
  getActiveHostTheme?: () => { id?: string; label?: string };
  resolveDraftConflict?: ResolveDraftConflict;
  localize?: (message: string, ...args: string[]) => string;
  onWarning?: (message: string) => void;
  onError?: (message: string) => void;
};

export const createWebviewMessageHandler = ({
  postToPanel,
  applyLiveThemePayload,
  applyThemePayloadByMode,
  revertTheme,
  postCurrentThemeSnapshot,
  postInstalledThemes,
  postInstalledThemeSnapshot,
  postInstalledFonts,
  setEditorFont,
  studioDraftStorage,
  hasAppliedState,
  copyText,
  flushPendingApplyRecipe,
  onWebviewReady,
  acknowledgePendingApplyRecipe,
  getActiveHostTheme,
  resolveDraftConflict,
  localize = (message, ...args) =>
    message.replace(/\{(\d+)\}/g, (match, index: string) => args[Number(index)] ?? match),
  onWarning,
  onError,
}: CreateWebviewMessageHandlerOptions) => {
  // Human input is not a slow disk operation. Coalesce simultaneous retries into
  // the same read and signal the webview only while a native decision is pending.
  let restore: { requestId?: string; waiting: boolean } | undefined;
  const decisionState = async (waiting: boolean) => {
    if (!restore) return false;
    restore.waiting = waiting;
    return postToPanel({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: restore.requestId,
      awaitingDecision: waiting,
    });
  };
  const drafts = createPanelDraftChannel(
    studioDraftStorage,
    resolveDraftConflict &&
      (async (details) => {
        if ((await decisionState(true)) === false) return undefined;
        try {
          return await resolveDraftConflict(details);
        } finally {
          await decisionState(false);
        }
      }),
    (message) => onWarning?.(localize(message)),
  );
  const checkHostThemeMismatch = (
    expectedHostThemeId?: string,
  ): { mismatched: boolean; actualId?: string; actualLabel?: string } => {
    if (!expectedHostThemeId || !getActiveHostTheme) {
      return { mismatched: false };
    }
    const actual = getActiveHostTheme();
    if (actual.id !== expectedHostThemeId) {
      return {
        mismatched: true,
        ...(actual.id ? { actualId: actual.id } : {}),
        ...(actual.label ? { actualLabel: actual.label } : {}),
      };
    }
    return { mismatched: false };
  };

  // Both paths check the active theme at execution time, inside the queue.
  const applyAndReply = async (item: QueuedLiveApplyItem, live: boolean) => {
    const { requestId, payload, colorsOnly } = item;
    const reply = async (result: Record<string, unknown>) => {
      if (requestId)
        await postToPanel({ type: "apply-result", requestId, colorsOnly, live, ...result });
    };
    const host = checkHostThemeMismatch(item.expectedHostThemeId);
    if (host.mismatched) {
      await reply({
        ok: false,
        reason: "host-theme-mismatch",
        error: "VS Code active theme changed before apply",
        ...(host.actualId ? { activeHostThemeId: host.actualId } : {}),
        ...(host.actualLabel ? { activeHostThemeLabel: host.actualLabel } : {}),
      });
      await postInstalledThemes();
      return;
    }
    let result;
    try {
      result = live
        ? await applyLiveThemePayload(payload)
        : await applyThemePayloadByMode(payload, { colorsOnly });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      if (live) onWarning?.(localize("Huefy live apply skipped ({0})", detail));
      else onError?.(localize("Huefy apply failed: {0}", detail));
      await reply({
        ok: false,
        error: detail,
        ...(error instanceof SettingsConflictError ? { reason: "settings-conflict" } : {}),
      });
      return;
    }
    const changed = result?.changed ?? true;
    await reply({
      ok: true,
      changed,
      hasAppliedState: hasAppliedState(),
      ...(changed ? { appliedAt: Date.now() } : {}),
    });
  };

  const liveApplyQueue = createLatestOnlyLiveApplyQueue<QueuedLiveApplyItem>({
    apply: (item) => applyAndReply(item, true),
    onDrop: (item, reason) => {
      if (!item.requestId) return;
      void postToPanel({
        type: "apply-result",
        requestId: item.requestId,
        ok: false,
        reason: "live-dropped",
        colorsOnly: item.colorsOnly,
        live: true,
        hasAppliedState: hasAppliedState(),
        error: `Live apply dropped (${reason})`,
      });
    },
    onError: (error) => {
      onWarning?.(localize("Huefy live apply skipped ({0})", String(error)));
    },
  });

  const handleMessage = async (rawMessage: unknown) => {
    const message = parseThemeMessage(rawMessage);
    if (!message) return;

    if (message.type === "apply-theme") {
      const colorsOnly = message.colorsOnly === true;
      const isLive = message.live === true || (message.live === undefined && !message.requestId);
      const payload = sanitizeThemePayload(message.payload, { colorsOnly });

      if (!hasThemePayloadEntries(payload)) {
        if (message.requestId) {
          await postToPanel({
            type: "apply-result",
            requestId: message.requestId,
            ok: false,
            error: "empty apply payload",
            colorsOnly,
            live: isLive,
          });
        }
        return;
      }

      const item = {
        payload,
        colorsOnly,
        requestId: message.requestId,
        expectedHostThemeId: message.expectedHostThemeId,
      };
      if (isLive) liveApplyQueue.enqueue(item);
      else await liveApplyQueue.runExclusive(() => applyAndReply(item, false));
      return;
    }

    if (message.type === "clear-live-apply") {
      liveApplyQueue.clearPending();
      return;
    }

    if (message.type === "revert-theme") {
      try {
        const reverted = await liveApplyQueue.runExclusive(async () => {
          const result = await revertTheme();
          liveApplyQueue.clearPending();
          return result !== false;
        });
        if (message.requestId) {
          await postToPanel({
            type: "revert-result",
            requestId: message.requestId,
            ok: true,
            reverted,
            ...(reverted ? { revertedAt: Date.now() } : {}),
          });
        }
      } catch (error) {
        onError?.(localize("Huefy revert failed: {0}", String(error)));
        if (message.requestId) {
          await postToPanel({
            type: "revert-result",
            requestId: message.requestId,
            ok: false,
            error: String(error),
          });
        }
      }
      return;
    }

    if (message.type === "request-current-theme-snapshot") {
      await postCurrentThemeSnapshot(message.requestId);
      return;
    }

    if (message.type === "list-installed-themes") {
      await postInstalledThemes(message.requestId);
      return;
    }

    if (message.type === "load-installed-theme") {
      if (!message.themeId) {
        await postToPanel({
          type: "current-theme-snapshot-error",
          error: "Missing themeId",
          ...(message.requestId ? { requestId: message.requestId } : {}),
        });
        return;
      }
      await postInstalledThemeSnapshot(message.themeId, message.requestId);
      return;
    }

    if (message.type === "list-installed-fonts") {
      if (postInstalledFonts) {
        await postInstalledFonts(message.requestId);
      } else {
        await postToPanel({
          type: "installed-fonts",
          ok: true,
          fonts: [],
          activeFontFamily: "",
          rawFontFamily: "",
          hasExplicitSetting: false,
          ...(message.requestId ? { requestId: message.requestId } : {}),
        });
      }
      return;
    }

    if (message.type === "set-editor-font") {
      if (typeof message.fontFamily !== "string") {
        if (message.requestId) {
          await postToPanel({
            type: "set-editor-font-result",
            requestId: message.requestId,
            ok: false,
            error: "Missing fontFamily",
          });
        }
        return;
      }
      try {
        if (!setEditorFont) {
          throw new Error("Editor font updates unavailable");
        }
        const applied = await setEditorFont(message.fontFamily, {
          restoreRaw: message.restoreRaw === true,
        });
        if (message.requestId) {
          await postToPanel({
            type: "set-editor-font-result",
            requestId: message.requestId,
            ok: true,
            activeFontFamily: applied.activeFontFamily,
            rawFontFamily: applied.rawFontFamily,
            hasExplicitSetting: applied.hasExplicitSetting,
            ...(typeof applied.hasWorkspaceOverride === "boolean"
              ? { hasWorkspaceOverride: applied.hasWorkspaceOverride }
              : {}),
            ...(typeof applied.canRestoreOriginal === "boolean"
              ? { canRestoreOriginal: applied.canRestoreOriginal }
              : {}),
          });
        }
      } catch (error) {
        if (message.requestId) {
          await postToPanel({
            type: "set-editor-font-result",
            requestId: message.requestId,
            ok: false,
            error: String(error),
          });
        }
      }
      return;
    }

    if (message.type === "request-studio-draft") {
      if (restore) {
        restore.requestId = message.requestId;
        if (restore.waiting) await decisionState(true);
        return;
      }
      restore = { requestId: message.requestId, waiting: false };
      const result = await drafts.read(message.draft);
      const { requestId } = restore;
      restore = undefined;
      const activeHostTheme = getActiveHostTheme?.();
      await postToPanel({
        type: "studio-draft-state",
        ok: result.ok,
        draft: result.ok ? result.draft : null,
        ...(result.ok
          ? {
              clearedRevision: result.clearedRevision,
              resolvedEditIds: result.resolvedEditIds,
            }
          : {}),
        hasAppliedState: hasAppliedState(),
        ...(activeHostTheme?.id ? { activeThemeId: activeHostTheme.id } : {}),
        ...(activeHostTheme?.label ? { activeThemeLabel: activeHostTheme.label } : {}),
        ...(requestId ? { requestId } : {}),
        ...(!result.ok ? { error: result.error } : {}),
      });
      return;
    }

    if (message.type === "checkpoint-studio-draft") {
      try {
        await drafts.checkpoint(message.draft);
      } catch {
        onWarning?.(
          localize(
            "Huefy could not back up the latest edits. Keep the panel open and retry saving.",
          ),
        );
      }
      return;
    }

    if (message.type === "save-studio-draft") {
      let draftToSave: unknown = message.draft;
      let afterRequestId: string | undefined;

      if (message.draft && typeof message.draft === "object" && !Array.isArray(message.draft)) {
        const copy = { ...(message.draft as Record<string, unknown>) };
        if (typeof copy.afterRequestId === "string" && copy.afterRequestId.trim()) {
          afterRequestId = copy.afterRequestId.trim();
        }
        delete copy.afterRequestId;
        draftToSave = copy;
      }

      const result = await drafts.save(draftToSave, message.requestId, afterRequestId);
      if (message.requestId) {
        await postToPanel({
          type: "studio-draft-result",
          requestId: message.requestId,
          ok: result.ok,
          ...(result.ok
            ? { savedAt: result.savedAt, revision: result.revision }
            : {
                error: result.error,
                ...(result.conflict ? { conflict: true } : {}),
                ...(result.currentRevision !== undefined
                  ? { currentRevision: result.currentRevision }
                  : {}),
              }),
        }).catch(() => undefined);
      }
      return;
    }

    if (message.type === "clear-studio-draft") {
      const result = await drafts.clear();
      if (message.requestId) {
        await postToPanel({
          type: "studio-draft-result",
          requestId: message.requestId,
          ok: result.ok,
          ...(result.ok
            ? { savedAt: result.savedAt, revision: result.revision }
            : { error: result.error }),
        }).catch(() => undefined);
      }
      return;
    }

    if (message.type === "copy-text") {
      if (typeof message.text !== "string" || message.text.length > MAX_COPY_TEXT_CHARS) {
        if (message.requestId) {
          await postToPanel({
            type: "copy-text-result",
            requestId: message.requestId,
            ok: false,
            error: "Invalid or oversized clipboard text",
          });
        }
        return;
      }
      try {
        await copyText(message.text);
        if (message.requestId) {
          await postToPanel({
            type: "copy-text-result",
            requestId: message.requestId,
            ok: true,
          });
        }
      } catch (error) {
        if (message.requestId) {
          await postToPanel({
            type: "copy-text-result",
            requestId: message.requestId,
            ok: false,
            error: String(error),
          });
        }
      }
      return;
    }

    if (message.type === "webview-ready") {
      if (onWebviewReady) {
        await onWebviewReady();
      } else {
        await flushPendingApplyRecipe();
      }
      return;
    }

    if (message.type === "recipe-consumed") {
      if (message.commandId) {
        acknowledgePendingApplyRecipe?.(message.commandId);
      }
    }
  };

  return {
    handleMessage,
    disposeDrafts: drafts.dispose,
    liveApplyQueue,
  };
};
