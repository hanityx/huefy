import {
  getVsCodeWebviewNamespacedState,
  isVsCodeBridgeAvailable,
  postVsCodeBridgeMessage,
  setVsCodeWebviewNamespacedState,
} from "@/shared/infra/vscodeBridgeApi";
import {
  buildApplyThemeMessage,
  buildCheckpointStudioDraftMessage,
  buildClearLiveApplyMessage,
  buildClearStudioDraftMessage,
  buildCopyTextMessage,
  buildListInstalledFontsMessage,
  buildListInstalledThemesMessage,
  buildLoadInstalledThemeMessage,
  buildRecipeConsumedMessage,
  buildRequestCurrentThemeSnapshotMessage,
  buildRequestStudioDraftMessage,
  buildRevertThemeMessage,
  buildSaveStudioDraftMessage,
  buildSetEditorFontMessage,
  buildWebviewReadyMessage,
  parseBridgeResultMessage,
  parseCurrentThemeSnapshotMessage,
  parseHostRevertedMessage,
  parseInstalledFontsMessage,
  parseInstalledThemesMessage,
  parseLoadRecipeMessage,
  parseStudioDraftStateMessage,
} from "@/shared/infra/vscodeBridgeMessages";
import type {
  ApplyThemeMessageOptions,
  BridgeResultMessage,
  CurrentThemeSnapshotMessage,
  FineTuneSettingsPayload,
  HostRevertedMessage,
  InstalledFontEntry,
  InstalledFontsMessage,
  InstalledThemeEntry,
  InstalledThemesMessage,
  LoadRecipeMessage,
  StudioDraftPayload,
  StudioDraftStateMessage,
  StudioDraftVariant,
  VsCodeApplyPayload,
} from "@/shared/infra/vscodeBridgeMessages";

export type {
  ApplyThemeMessageOptions,
  BridgeResultMessage,
  CurrentThemeSnapshotMessage,
  FineTuneSettingsPayload,
  HostRevertedMessage,
  InstalledFontEntry,
  InstalledFontsMessage,
  InstalledThemeEntry,
  InstalledThemesMessage,
  LoadRecipeMessage,
  StudioDraftPayload,
  StudioDraftStateMessage,
  StudioDraftVariant,
  VsCodeApplyPayload,
};

export { getVsCodeWebviewNamespacedState, setVsCodeWebviewNamespacedState };

const canSubscribeToWindowMessages = () =>
  typeof window !== "undefined" &&
  typeof window.addEventListener === "function" &&
  typeof window.removeEventListener === "function";

export const isRunningInVsCodeWebview = () => isVsCodeBridgeAvailable();

export const postApplyThemeToVsCode = (
  payload: VsCodeApplyPayload,
  requestId?: string,
  options?: ApplyThemeMessageOptions,
): boolean => postVsCodeBridgeMessage(buildApplyThemeMessage(payload, requestId, options));

export const postApplyFineTuneToVsCode = (
  payload: FineTuneSettingsPayload,
  requestId?: string,
  options?: { live?: boolean; expectedHostThemeId?: string },
): boolean =>
  postVsCodeBridgeMessage(
    buildApplyThemeMessage(payload, requestId, {
      colorsOnly: true,
      ...(options?.live !== undefined ? { live: options.live } : {}),
      ...(options?.expectedHostThemeId ? { expectedHostThemeId: options.expectedHostThemeId } : {}),
    }),
  );

export const postRevertThemeToVsCode = (requestId?: string): boolean =>
  postVsCodeBridgeMessage(buildRevertThemeMessage(requestId));

export const postClearLiveApplyQueueToVsCode = (): boolean =>
  postVsCodeBridgeMessage(buildClearLiveApplyMessage());

export const postRequestCurrentThemeSnapshotToVsCode = (requestId?: string): boolean =>
  postVsCodeBridgeMessage(buildRequestCurrentThemeSnapshotMessage(requestId));

export const requestCurrentThemeSnapshot = (requestId?: string): boolean =>
  postRequestCurrentThemeSnapshotToVsCode(requestId);

export const listInstalledThemes = (requestId?: string): boolean =>
  postVsCodeBridgeMessage(buildListInstalledThemesMessage(requestId));

export const loadInstalledTheme = (themeId: string, requestId?: string): boolean =>
  postVsCodeBridgeMessage(buildLoadInstalledThemeMessage(themeId, requestId));

export const listInstalledFonts = (requestId?: string): boolean =>
  postVsCodeBridgeMessage(buildListInstalledFontsMessage(requestId));

export const setEditorFont = (
  fontFamily: string,
  requestId?: string,
  options?: { restoreRaw?: boolean },
): boolean => postVsCodeBridgeMessage(buildSetEditorFontMessage(fontFamily, requestId, options));

export const requestStudioDraft = (requestId?: string, cached?: StudioDraftPayload): boolean =>
  postVsCodeBridgeMessage(buildRequestStudioDraftMessage(requestId, cached));

export const checkpointStudioDraft = (draft: StudioDraftPayload): boolean =>
  postVsCodeBridgeMessage(buildCheckpointStudioDraftMessage(draft));

export const saveStudioDraft = (draft: StudioDraftPayload, requestId: string): boolean =>
  postVsCodeBridgeMessage(buildSaveStudioDraftMessage(draft, requestId));

export const clearStudioDraft = (requestId?: string): boolean =>
  postVsCodeBridgeMessage(buildClearStudioDraftMessage(requestId));

export const copyTextViaVsCode = (text: string, requestId?: string): boolean =>
  postVsCodeBridgeMessage(buildCopyTextMessage(text, requestId));

export const postWebviewReadyToVsCode = (): boolean =>
  postVsCodeBridgeMessage(buildWebviewReadyMessage());

export const postRecipeConsumedToVsCode = (commandId: string): boolean =>
  postVsCodeBridgeMessage(buildRecipeConsumedMessage(commandId));

export const subscribeToLoadRecipeMessages = (onMessage: (message: LoadRecipeMessage) => void) => {
  if (!canSubscribeToWindowMessages()) return () => {};

  const handleMessage = (event: MessageEvent<unknown>) => {
    const message = parseLoadRecipeMessage(event.data);
    if (!message) return;
    onMessage(message);
  };

  window.addEventListener("message", handleMessage);
  return () => window.removeEventListener("message", handleMessage);
};

export const subscribeToVsCodeBridgeMessages = (
  onMessage: (message: CurrentThemeSnapshotMessage) => void,
) => {
  if (!canSubscribeToWindowMessages()) return () => {};

  const handleMessage = (event: MessageEvent<unknown>) => {
    const message = parseCurrentThemeSnapshotMessage(event.data);
    if (!message) return;
    onMessage(message);
  };

  window.addEventListener("message", handleMessage);
  return () => window.removeEventListener("message", handleMessage);
};

export const subscribeToVsCodeBridgeResultMessages = (
  onMessage: (message: BridgeResultMessage) => void,
) => {
  if (!canSubscribeToWindowMessages()) return () => {};

  const handleMessage = (event: MessageEvent<unknown>) => {
    const message = parseBridgeResultMessage(event.data);
    if (!message) return;
    onMessage(message);
  };

  window.addEventListener("message", handleMessage);
  return () => window.removeEventListener("message", handleMessage);
};

export const subscribeToInstalledThemesMessages = (
  onMessage: (message: InstalledThemesMessage) => void,
) => {
  if (!canSubscribeToWindowMessages()) return () => {};

  const handleMessage = (event: MessageEvent<unknown>) => {
    const message = parseInstalledThemesMessage(event.data);
    if (!message) return;
    onMessage(message);
  };

  window.addEventListener("message", handleMessage);
  return () => window.removeEventListener("message", handleMessage);
};

export const subscribeToInstalledFontsMessages = (
  onMessage: (message: InstalledFontsMessage) => void,
) => {
  if (!canSubscribeToWindowMessages()) return () => {};

  const handleMessage = (event: MessageEvent<unknown>) => {
    const message = parseInstalledFontsMessage(event.data);
    if (!message) return;
    onMessage(message);
  };

  window.addEventListener("message", handleMessage);
  return () => window.removeEventListener("message", handleMessage);
};

export const subscribeToStudioDraftStateMessages = (
  onMessage: (message: StudioDraftStateMessage) => void,
) => {
  if (!canSubscribeToWindowMessages()) return () => {};

  const handleMessage = (event: MessageEvent<unknown>) => {
    const message = parseStudioDraftStateMessage(event.data);
    if (!message) return;
    onMessage(message);
  };

  window.addEventListener("message", handleMessage);
  return () => window.removeEventListener("message", handleMessage);
};

export const subscribeToHostRevertedMessages = (
  onMessage: (message: HostRevertedMessage) => void,
) => {
  if (!canSubscribeToWindowMessages()) return () => {};

  const handleMessage = (event: MessageEvent<unknown>) => {
    const message = parseHostRevertedMessage(event.data);
    if (!message) return;
    onMessage(message);
  };

  window.addEventListener("message", handleMessage);
  return () => window.removeEventListener("message", handleMessage);
};
