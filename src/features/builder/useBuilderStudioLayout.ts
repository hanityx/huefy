import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useDockSheet } from "@/shared/ui/useDockSheet";
import type { ColorBlindMode } from "@/shared/domain/colorEngine";
import type { MessageKey } from "@/shared/model/i18n";

export type DockSheet = "themes" | "adjust" | "tools" | "export";
type DockOpenTarget = DockSheet | "composer";
export type MobileTab = "sources" | "preview" | "colors";

export const BUILDER_CVD_MODES: readonly { mode: ColorBlindMode; labelKey: MessageKey }[] = [
  { mode: "none", labelKey: "studio.cvdNormal" },
  { mode: "protanopia", labelKey: "studio.cvdProtan" },
  { mode: "deuteranopia", labelKey: "studio.cvdDeutan" },
  { mode: "tritanopia", labelKey: "studio.cvdTritan" },
];

export function cycleBuilderColorBlindMode(mode: ColorBlindMode) {
  const nextIndex =
    (BUILDER_CVD_MODES.findIndex((item) => item.mode === mode) + 1) % BUILDER_CVD_MODES.length;
  return BUILDER_CVD_MODES[nextIndex].mode;
}

// Keep this in sync with the desktop/mobile dock breakpoints in BuilderDockResponsive.module.css and BuilderStudioDock.module.css.
const mobileDockQuery = "(max-width: 640px)";
export function useFloatingComposer({
  enabled = true,
  onOpenFloating,
}: {
  enabled?: boolean;
  onOpenFloating?: () => void;
} = {}) {
  const [requested, setRequested] = useState(false);
  const composerFloating = enabled && requested;

  useEffect(() => {
    if (!enabled) return;
    const onOpenDock = (event: Event) => {
      const detail = (
        event as CustomEvent<
          | DockOpenTarget
          | {
              target: DockOpenTarget;
              opener: HTMLElement;
              keyboard: boolean;
            }
        >
      ).detail;
      const target = typeof detail === "string" ? detail : detail?.target;
      if (target !== "composer") return;
      event.preventDefault();
      onOpenFloating?.();
      setRequested(true);
    };

    window.addEventListener("huefy:open-dock", onOpenDock);
    return () => window.removeEventListener("huefy:open-dock", onOpenDock);
  }, [enabled, onOpenFloating]);

  const closeFloatingComposer = useCallback(() => setRequested(false), []);
  return {
    composerFloating,
    closeFloatingComposer,
  };
}

function useResponsiveDockFocus(
  dockRegionRef: RefObject<HTMLDivElement | null>,
  mobileTabsRef: RefObject<HTMLDivElement | null>,
) {
  useEffect(() => {
    if (!window.matchMedia) return;
    const screen = window.matchMedia(mobileDockQuery);
    let lastDockControl: HTMLElement | null = null;
    let lastMobileControl: HTMLElement | null = null;
    let handoff: { desktop: HTMLElement; mobile: HTMLElement } | null = null;
    const isPageFallback = (element: Element | null) =>
      !element || element === document.body || element === document.documentElement;

    const rememberFocus = ({ target }: FocusEvent) => {
      if (!(target instanceof HTMLElement) || isPageFallback(target)) return;
      if (handoff && target !== handoff.mobile) handoff = null;
      lastMobileControl =
        screen.matches && mobileTabsRef.current?.parentElement?.contains(target) ? target : null;
      lastDockControl = !screen.matches && dockRegionRef.current?.contains(target) ? target : null;
    };

    const forgetMobileOnPointer = ({ target }: PointerEvent) => {
      // A deliberate click on blank space is not a focus loss caused by resizing.
      if (
        screen.matches &&
        target instanceof Node &&
        !mobileTabsRef.current?.parentElement?.contains(target)
      ) {
        lastMobileControl = null;
      }
    };

    const handleViewport = ({ matches }: MediaQueryListEvent) => {
      const active = document.activeElement;
      if (matches) {
        // Chromium can blur the focused control as soon as the sheet is hidden;
        // WebKit can keep that same, now-hidden element as its active element.
        const desktop = lastDockControl;
        if (
          !desktop ||
          !dockRegionRef.current?.contains(desktop) ||
          (active !== desktop && !isPageFallback(active))
        )
          return;
        const mobile = mobileTabsRef.current?.querySelector<HTMLButtonElement>(
          "button[aria-pressed='true']",
        );
        if (!mobile?.getClientRects().length) return;
        handoff = { desktop, mobile };
        mobile.focus({ preventScroll: true });
        return;
      }

      const previous = handoff;
      handoff = null;
      lastDockControl = null;
      const mobile = lastMobileControl;
      lastMobileControl = null;
      if (
        previous &&
        (active === previous.mobile || isPageFallback(active)) &&
        dockRegionRef.current?.contains(previous.desktop) &&
        previous.desktop.getClientRects().length
      ) {
        previous.desktop.focus({ preventScroll: true });
        return;
      }
      // A session that began on a phone has no prior desktop control to restore.
      // Keep the keyboard at the corresponding visible section, not at document.body.
      const group = mobileTabsRef.current;
      if (
        !mobile ||
        !group?.parentElement?.contains(mobile) ||
        (active !== mobile && !isPageFallback(active))
      )
        return;
      const section = group.querySelector<HTMLElement>("button[aria-pressed='true']")?.dataset
        .studioMobileTab;
      const selector =
        section === "preview"
          ? "[role='tab'][aria-selected='true']"
          : section === "sources"
            ? "[data-studio-dock-target='themes']"
            : section === "colors"
              ? "[data-studio-dock-target='adjust']"
              : null;
      const destination = selector && group.closest("main")?.querySelector<HTMLElement>(selector);
      if (destination && destination.getClientRects().length)
        destination.focus({ preventScroll: true });
    };

    document.addEventListener("focusin", rememberFocus);
    document.addEventListener("pointerdown", forgetMobileOnPointer, true);
    screen.addEventListener("change", handleViewport);
    return () => {
      document.removeEventListener("focusin", rememberFocus);
      document.removeEventListener("pointerdown", forgetMobileOnPointer, true);
      screen.removeEventListener("change", handleViewport);
    };
  }, [dockRegionRef, mobileTabsRef]);
}

export function useBuilderStudioLayout() {
  const {
    activeSheet: dockSheet,
    regionRef: dockRegionRef,
    bodyRef: dockBodyRef,
    openSheet: openDockSheet,
    closeSheet: closeDockSheet,
  } = useDockSheet<DockSheet>();
  const { composerFloating, closeFloatingComposer } = useFloatingComposer({
    onOpenFloating: closeDockSheet,
  });
  const [mobileTab, setMobileTab] = useState<MobileTab>("colors");
  const mobileTabsRef = useRef<HTMLDivElement>(null);
  useResponsiveDockFocus(dockRegionRef, mobileTabsRef);

  useEffect(() => {
    if (!dockSheet && !composerFloating) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented || event.key !== "Escape") return;
      event.preventDefault();
      closeDockSheet();
      closeFloatingComposer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dockSheet, composerFloating, closeDockSheet, closeFloatingComposer]);

  useEffect(() => {
    const onOpenDock = (event: Event) => {
      const detail = (
        event as CustomEvent<
          | DockOpenTarget
          | {
              target: DockOpenTarget;
              opener: HTMLElement;
              keyboard: boolean;
            }
        >
      ).detail;
      const target = typeof detail === "string" ? detail : detail?.target;
      if (target === "adjust" || target === "themes" || target === "tools" || target === "export") {
        event.preventDefault();
        closeFloatingComposer();
        const opener =
          typeof detail === "object" && detail.opener instanceof HTMLElement
            ? detail.opener
            : document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null;
        openDockSheet(target, opener, typeof detail === "object" && detail.keyboard === true);
      }
    };

    window.addEventListener("huefy:open-dock", onOpenDock);
    return () => window.removeEventListener("huefy:open-dock", onOpenDock);
  }, [openDockSheet, closeFloatingComposer]);

  // Stays below the listener above: openers waiting for the panel fire on "ready".
  useEffect(() => {
    window.dispatchEvent(new Event("huefy:dock-ready"));
    return () => {
      window.dispatchEvent(new Event("huefy:dock-unmounted"));
    };
  }, []);

  const selectDockSheet = useCallback(
    (sheet: DockSheet, opener: HTMLElement, keyboard: boolean) => {
      closeFloatingComposer();
      if (dockSheet === sheet) closeDockSheet();
      else openDockSheet(sheet, opener, keyboard);
    },
    [closeDockSheet, closeFloatingComposer, dockSheet, openDockSheet],
  );

  return {
    dock: { dockSheet, dockRegionRef, dockBodyRef, closeDockSheet, selectDockSheet },
    composerFloating,
    closeFloatingComposer,
    mobileTab,
    setMobileTab,
    mobileTabsRef,
  };
}
