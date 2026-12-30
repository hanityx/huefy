import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { StudioDraftStore } from "@/extension/drafts/studioDraftStore";
import {
  copyTextViaVsCode,
  isRunningInVsCodeWebview,
  listInstalledFonts,
  setEditorFont,
  subscribeToHostRevertedMessages,
  subscribeToInstalledFontsMessages,
  subscribeToVsCodeBridgeResultMessages,
  type InstalledFontEntry,
} from "@/shared/infra/vscodeBridge";
import type { StudioTranslate } from "./studioConstants";

type InitialEditorFont = {
  rawFontFamily: string;
  hasExplicitSetting: boolean;
  activeFontFamily: string;
};

type PendingFontRequest = {
  requestId: string;
  family: string;
  isRestore: boolean;
  prevFont: string;
};

type PendingCopyRequest = {
  requestId: string;
  successMessage: string;
};

function writeToBrowserClipboard(
  text: string,
  seq: number,
  successMessage: string,
  mountedRef: RefObject<boolean>,
  copySeqRef: RefObject<number>,
  setStatusFeedback: (message: string | null) => void,
  tx: StudioTranslate,
) {
  const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
  if (clipboard && typeof clipboard.writeText === "function") {
    void clipboard
      .writeText(text)
      .then(() => {
        if (mountedRef.current && copySeqRef.current === seq) {
          setStatusFeedback(successMessage);
        }
      })
      .catch(() => {
        if (mountedRef.current && copySeqRef.current === seq) {
          setStatusFeedback(tx("state.hostUnknown"));
        }
      });
  } else {
    setStatusFeedback(tx("state.hostUnknown"));
  }
}

type BridgeHandlers = {
  mountedRef: RefObject<boolean>;
  pendingFontRef: RefObject<PendingFontRequest | null>;
  pendingCopyRef: RefObject<PendingCopyRequest | null>;
  setFontsLoading: (loading: boolean) => void;
  setInstalledFonts: (fonts: InstalledFontEntry[]) => void;
  setActiveEditorFont: (family: string) => void;
  setHostCanRestoreFont: (canRestore: boolean) => void;
  setInitialEditorFont: (
    updater: (prev: InitialEditorFont | null) => InitialEditorFont | null,
  ) => void;
  setStatusFeedback: (message: string | null) => void;
  tx: StudioTranslate;
};

function subscribeExtensionBridge(store: StudioDraftStore, handlers: BridgeHandlers) {
  const {
    mountedRef,
    pendingFontRef,
    pendingCopyRef,
    setFontsLoading,
    setInstalledFonts,
    setActiveEditorFont,
    setHostCanRestoreFont,
    setInitialEditorFont,
    setStatusFeedback,
    tx,
  } = handlers;

  const unsubscribeFonts = subscribeToInstalledFontsMessages((message) => {
    if (!mountedRef.current) return;
    setFontsLoading(false);
    if (!message.ok) return;
    setInstalledFonts(message.fonts);
    if (!pendingFontRef.current) setActiveEditorFont(message.activeFontFamily);
    if (typeof message.canRestoreOriginal === "boolean") {
      setHostCanRestoreFont(message.canRestoreOriginal);
    }
    setInitialEditorFont(
      (prev) =>
        prev ?? {
          rawFontFamily: message.rawFontFamily,
          hasExplicitSetting: message.hasExplicitSetting,
          activeFontFamily: message.activeFontFamily,
        },
    );
  });

  const unsubscribeBridgeResults = subscribeToVsCodeBridgeResultMessages((message) => {
    if (message.type === "set-editor-font-result") {
      const pendingFont = pendingFontRef.current;
      if (!pendingFont || message.requestId !== pendingFont.requestId) return;
      pendingFontRef.current = null;
      if (message.ok) {
        const nextFamily =
          message.activeFontFamily ?? (pendingFont.isRestore ? "" : pendingFont.family);
        setActiveEditorFont(nextFamily);
        if (typeof message.canRestoreOriginal === "boolean") {
          setHostCanRestoreFont(message.canRestoreOriginal);
        }
        setStatusFeedback(
          message.hasWorkspaceOverride
            ? tx("font.workspaceOverride")
            : pendingFont.isRestore
              ? tx("font.restored")
              : tx("font.applied", { name: nextFamily || pendingFont.family }),
        );
      } else {
        setActiveEditorFont(pendingFont.prevFont);
        setStatusFeedback(tx("font.failed"));
      }
      return;
    }
    if (message.type !== "copy-text-result") return;
    const pending = pendingCopyRef.current;
    if (!pending || message.requestId !== pending.requestId) return;
    pendingCopyRef.current = null;
    setStatusFeedback(
      message.ok ? pending.successMessage : (message.error ?? tx("state.hostUnknown")),
    );
  });

  const unsubscribeHostReverted = subscribeToHostRevertedMessages((message) => {
    if (!mountedRef.current) return;
    if (message.reverted !== false) setStatusFeedback(tx("status.reverted"));
  });

  if (isRunningInVsCodeWebview()) listInstalledFonts();

  return () => {
    mountedRef.current = false;
    pendingCopyRef.current = null;
    pendingFontRef.current = null;
    unsubscribeFonts();
    unsubscribeBridgeResults();
    unsubscribeHostReverted();
    // React can replay the effect with the same store before unmounting it.
    // Disposing that store permanently disconnects the theme picker and Live.
    queueMicrotask(() => {
      if (!mountedRef.current) store.dispose();
    });
  };
}

export function useExtensionHostBridge({
  store,
  tx,
  setStatusFeedback,
}: {
  store: StudioDraftStore;
  tx: StudioTranslate;
  setStatusFeedback: (message: string | null) => void;
}) {
  const copySeqRef = useRef(0);
  const pendingCopyRef = useRef<PendingCopyRequest | null>(null);
  const [installedFonts, setInstalledFonts] = useState<InstalledFontEntry[]>([]);
  const [fontsLoading, setFontsLoading] = useState(() => isRunningInVsCodeWebview());
  const [activeEditorFont, setActiveEditorFont] = useState("");
  const [initialEditorFont, setInitialEditorFont] = useState<InitialEditorFont | null>(null);
  // Host-authoritative restore availability (persisted backup). null = older host/mock bridge.
  const [hostCanRestoreFont, setHostCanRestoreFont] = useState<boolean | null>(null);
  const fontSeqRef = useRef(0);
  const pendingFontRef = useRef<PendingFontRequest | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    store.start();
    return subscribeExtensionBridge(store, {
      mountedRef,
      pendingFontRef,
      pendingCopyRef,
      setFontsLoading,
      setInstalledFonts,
      setActiveEditorFont,
      setHostCanRestoreFont,
      setInitialEditorFont,
      setStatusFeedback,
      tx,
    });
  }, [setStatusFeedback, store, tx]);

  const copyWithHostAck = useCallback(
    (text: string, successMessage: string) => {
      copySeqRef.current += 1;
      const seq = copySeqRef.current;
      const requestId = `ext-copy-${seq}`;
      setStatusFeedback(null);
      if (isRunningInVsCodeWebview()) {
        pendingCopyRef.current = { requestId, successMessage };
        if (!copyTextViaVsCode(text, requestId)) {
          pendingCopyRef.current = null;
          setStatusFeedback(tx("state.hostUnknown"));
        }
        return;
      }
      writeToBrowserClipboard(
        text,
        seq,
        successMessage,
        mountedRef,
        copySeqRef,
        setStatusFeedback,
        tx,
      );
    },
    [setStatusFeedback, tx],
  );

  const handleOpenFontMenu = useCallback(() => {
    if (!isRunningInVsCodeWebview()) return;
    if (installedFonts.length === 0 && !fontsLoading) {
      setFontsLoading(true);
      listInstalledFonts();
    }
  }, [fontsLoading, installedFonts.length]);

  const handleSelectEditorFont = useCallback(
    (family: string) => {
      const prevFont = activeEditorFont;
      setActiveEditorFont(family);
      if (!isRunningInVsCodeWebview()) return;
      fontSeqRef.current += 1;
      const requestId = `ext-font-${fontSeqRef.current}`;
      pendingFontRef.current = { requestId, family, isRestore: false, prevFont };
      if (!setEditorFont(family, requestId)) {
        pendingFontRef.current = null;
        setActiveEditorFont(prevFont);
        setStatusFeedback(tx("font.failed"));
      }
    },
    [activeEditorFont, setStatusFeedback, tx],
  );

  const handleRestoreEditorFont = useCallback(() => {
    // A host with a persisted backup restores the exact pre-Huefy User value itself, even
    // after a panel reopen or restart, so the webview never guesses the original then.
    const hostAuthoritative = hostCanRestoreFont !== null;
    if (!initialEditorFont && !hostAuthoritative) return;
    const prevFont = activeEditorFont;
    const legacyFamily = initialEditorFont?.activeFontFamily ?? "";
    if (!hostAuthoritative) setActiveEditorFont(legacyFamily);
    if (!isRunningInVsCodeWebview()) return;
    fontSeqRef.current += 1;
    const requestId = `ext-font-${fontSeqRef.current}`;
    pendingFontRef.current = { requestId, family: legacyFamily, isRestore: true, prevFont };
    const sent = setEditorFont(
      initialEditorFont?.hasExplicitSetting ? initialEditorFont.rawFontFamily : "",
      requestId,
      { restoreRaw: true },
    );
    if (!sent) {
      pendingFontRef.current = null;
      setActiveEditorFont(prevFont);
      setStatusFeedback(tx("font.failed"));
    }
  }, [activeEditorFont, hostCanRestoreFont, initialEditorFont, setStatusFeedback, tx]);

  const canRestoreEditorFont =
    hostCanRestoreFont ??
    Boolean(
      initialEditorFont &&
      activeEditorFont.trim().toLowerCase() !==
        initialEditorFont.activeFontFamily.trim().toLowerCase(),
    );

  return {
    mountedRef,
    installedFonts,
    fontsLoading,
    activeEditorFont,
    canRestoreEditorFont,
    showFontSwitcher: isRunningInVsCodeWebview() || installedFonts.length > 0,
    copyWithHostAck,
    handleOpenFontMenu,
    handleSelectEditorFont,
    handleRestoreEditorFont,
  };
}
