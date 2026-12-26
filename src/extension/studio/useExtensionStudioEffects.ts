import { useCallback, useEffect, useRef, type RefObject } from "react";
import { useFloatingComposer } from "@/features/builder/useBuilderStudioLayout";
import type { StudioDraftStore } from "@/extension/drafts/studioDraftStore";
import type { ExtSheet, StudioTranslate } from "./studioConstants";

export function useToolbarSheetOffset(
  activeSheet: ExtSheet | null,
  toolbarRef: RefObject<HTMLElement | null>,
  sheetRegionRef: RefObject<HTMLDivElement | null>,
) {
  // In split editors the toolbar wraps as the draft status and actions change.
  useEffect(() => {
    const toolbar = toolbarRef.current;
    const sheet = sheetRegionRef.current;
    if (!activeSheet || !toolbar || !sheet) return;
    const observer = new ResizeObserver(() => {
      sheet.style.setProperty("--toolbar-bottom", `${toolbar.getBoundingClientRect().bottom}px`);
    });
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, [activeSheet, sheetRegionRef, toolbarRef]);
}

export function useExtensionFloatingComposer({
  isActive,
  dockMountRef,
  onOpenFloating,
}: {
  isActive: boolean;
  dockMountRef: RefObject<HTMLDivElement | null>;
  onOpenFloating: () => void;
}) {
  const { composerFloating, closeFloatingComposer: dismissFloatingComposer } = useFloatingComposer({
    enabled: isActive,
    onOpenFloating,
  });

  const closeFloatingComposer = useCallback(() => {
    const mount = dockMountRef.current;
    const active = document.activeElement;
    const focusWasInComposer = Boolean(mount && active instanceof Node && mount.contains(active));
    dismissFloatingComposer();
    if (!focusWasInComposer) return;
    requestAnimationFrame(() => {
      const current = document.activeElement;
      const hiddenOrDropped =
        !(current instanceof HTMLElement) ||
        current === document.body ||
        current === document.documentElement ||
        !current.getClientRects().length;
      if (!hiddenOrDropped) return;
      dockMountRef.current
        ?.querySelector<HTMLButtonElement>('[class*="color-composer-toggle"]')
        ?.focus({ preventScroll: true });
    });
  }, [dismissFloatingComposer, dockMountRef]);

  return { composerFloating, closeFloatingComposer, dismissFloatingComposer };
}

export function useStatusFeedbackTimer(
  statusFeedback: string | null,
  setStatusFeedback: (message: string | null) => void,
) {
  useEffect(() => {
    if (!statusFeedback) return;
    const timeout = window.setTimeout(() => setStatusFeedback(null), 4_000);
    return () => window.clearTimeout(timeout);
  }, [setStatusFeedback, statusFeedback]);
}

export function usePauseOnViewSwitch(isActive: boolean, store: StudioDraftStore) {
  const prevActiveRef = useRef(isActive);
  // Pause live apply + invalidate applied ACK when switching Studio -> Packs while keeping Studio mounted
  useEffect(() => {
    if (prevActiveRef.current && !isActive) {
      store.pauseForViewSwitch();
    }
    prevActiveRef.current = isActive;
  }, [isActive, store]);
}

export function useExtensionEscapeKey({
  isActive,
  activeSheet,
  pickerOpen,
  composerFloating,
  closeSourcePicker,
  closeSheet,
  closeFloatingComposer,
}: {
  isActive: boolean;
  activeSheet: ExtSheet | null;
  pickerOpen: boolean;
  composerFloating: boolean;
  closeSourcePicker: () => void;
  closeSheet: () => void;
  closeFloatingComposer: () => void;
}) {
  useEffect(() => {
    if (!isActive || (!activeSheet && !pickerOpen && !composerFloating)) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented || event.key !== "Escape") return;
      event.preventDefault();
      if (pickerOpen) closeSourcePicker();
      else if (activeSheet) closeSheet();
      else if (composerFloating) closeFloatingComposer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    activeSheet,
    closeFloatingComposer,
    closeSheet,
    closeSourcePicker,
    composerFloating,
    isActive,
    pickerOpen,
  ]);
}

export function useDeeplinkAckSync({
  store,
  pendingDeeplinkRef,
  tx,
  setStatusFeedback,
}: {
  store: StudioDraftStore;
  pendingDeeplinkRef: RefObject<{ requestId: string; name: string } | null>;
  tx: StudioTranslate;
  setStatusFeedback: (message: string | null) => void;
}) {
  useEffect(() => {
    const syncDeeplinkResult = () => {
      const current = store.getState();

      // Reconcile pending deeplink apply ACK strictly from confirmed host apply-result.
      const pendingDeeplink = pendingDeeplinkRef.current;
      if (pendingDeeplink) {
        if (current.hostApply.lastAckedRequestId === pendingDeeplink.requestId) {
          pendingDeeplinkRef.current = null;
          setStatusFeedback(
            current.hostApply.status === "unchanged"
              ? tx("state.unchanged")
              : tx("status.applied", { name: pendingDeeplink.name }),
          );
        } else if (current.hostApply.pendingRequestId !== pendingDeeplink.requestId) {
          pendingDeeplinkRef.current = null;
          if (current.hostApply.status === "error" || current.hostApply.status === "unknown") {
            setStatusFeedback(
              current.hostApply.status === "unknown"
                ? tx("state.hostUnknown")
                : tx("state.notApplied"),
            );
          }
        }
      }
    };
    return store.subscribe(syncDeeplinkResult);
  }, [pendingDeeplinkRef, setStatusFeedback, store, tx]);
}
