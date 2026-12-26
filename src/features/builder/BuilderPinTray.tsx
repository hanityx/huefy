import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/shared/ui";
import type { BuilderPanelProps } from "./BuilderPanel.types";
import {
  pickThemeSwatches,
  resolvePinStripFadeState,
  type PinStripFadeState,
} from "./builderPanelThemeItems";
import styles from "./BuilderStudioDock.module.css";

export function BuilderPinTray({
  t,
  pins: { items, applyPin, removePin },
}: Pick<BuilderPanelProps, "t" | "pins">) {
  const trayRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const prevPinCountRef = useRef(items.length);
  const [fadeState, setFadeState] = useState<PinStripFadeState>("none");

  const syncFadeState = useCallback(() => {
    const listEl = listRef.current;
    if (!listEl) {
      setFadeState("none");
      return;
    }
    const next = resolvePinStripFadeState(
      listEl.scrollLeft,
      listEl.clientWidth,
      listEl.scrollWidth,
    );
    setFadeState((current) => (current === next ? current : next));
  }, []);

  useEffect(() => {
    if (items.length === 0) {
      prevPinCountRef.current = 0;
      return;
    }

    const listEl = listRef.current;
    const trayEl = trayRef.current;
    if (!listEl || !trayEl) return;

    const handleScroll = () => syncFadeState();

    const handleWheel = (event: WheelEvent) => {
      if (listEl.scrollWidth <= listEl.clientWidth + 1) return;
      const absY = Math.abs(event.deltaY);
      const absX = Math.abs(event.deltaX);
      if (absY > absX && absY > 0) {
        const delta =
          event.deltaMode === 1
            ? event.deltaY * 16
            : event.deltaMode === 2
              ? event.deltaY * listEl.clientWidth
              : event.deltaY;
        const maxScroll = Math.max(0, listEl.scrollWidth - listEl.clientWidth);
        const nextLeft = Math.max(0, Math.min(maxScroll, listEl.scrollLeft + delta));
        event.preventDefault();
        if (nextLeft !== listEl.scrollLeft) {
          listEl.scrollLeft = nextLeft;
          syncFadeState();
        }
      }
    };

    listEl.addEventListener("scroll", handleScroll, { passive: true });
    trayEl.addEventListener("wheel", handleWheel, { passive: false });
    window.addEventListener("resize", handleScroll, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(handleScroll);
      resizeObserver.observe(listEl);
      resizeObserver.observe(trayEl);
    }

    const rafId = window.requestAnimationFrame(syncFadeState);

    return () => {
      window.cancelAnimationFrame(rafId);
      listEl.removeEventListener("scroll", handleScroll);
      trayEl.removeEventListener("wheel", handleWheel);
      window.removeEventListener("resize", handleScroll);
      resizeObserver?.disconnect();
    };
  }, [syncFadeState, items.length]);

  useEffect(() => {
    const prevCount = prevPinCountRef.current;
    prevPinCountRef.current = items.length;
    const listEl = listRef.current;
    if (!listEl) return;

    if (items.length > prevCount && items.length > 0) {
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      listEl.scrollTo({
        left: listEl.scrollWidth,
        behavior: reducedMotion ? "auto" : "smooth",
      });
    }
    const rafId = window.requestAnimationFrame(syncFadeState);
    return () => window.cancelAnimationFrame(rafId);
  }, [syncFadeState, items.length]);

  if (items.length === 0) return null;

  return (
    <div
      ref={trayRef}
      className={styles["dock-pin-tray"]}
      role="group"
      aria-label={t("browserExplorer.pins")}
    >
      <div
        ref={listRef}
        className={styles["dock-pin-chip-list"]}
        data-fade={fadeState}
        data-testid="dock-pin-list"
      >
        {items.map((pin, index) => (
          <div
            key={`tray-${pin.name}-${pin.meta.updatedAt}-${index}`}
            className={styles["dock-pin-chip"]}
          >
            <Button
              variant="ghost"
              size="sm"
              className={styles["dock-pin-chip-main"]}
              onClick={() => applyPin(index)}
            >
              <span className={styles["dock-pin-chip-swatches"]} aria-hidden>
                {pickThemeSwatches(pin).map((color, swatchIndex) => (
                  <span key={`${pin.name}-${color}-${swatchIndex}`} style={{ background: color }} />
                ))}
              </span>
              <span className={styles["dock-pin-chip-name"]}>{pin.name}</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className={styles["dock-pin-chip-remove"]}
              aria-label={`${pin.name} ${t("action.deletePin")}`}
              onClick={() => removePin(index)}
            >
              ×
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
