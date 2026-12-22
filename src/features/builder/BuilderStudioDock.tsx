import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { PortableSourceControls } from "@/features/builder/PortableSourceControls";
import type { PortableSourceReconnect } from "./usePortableSourceReconnect";
import {
  pickThemeSwatches,
  resolvePinStripFadeState,
  type PinStripFadeState,
} from "@/features/builder/builderPanelThemeItems";
import type { ColorBlindMode } from "@/shared/domain/colorEngine";
import { Button } from "@/shared/ui";
import type { BuilderPanelProps } from "./BuilderPanel.types";
import { describeContrastToolsState, type PaletteToolPreviews } from "./usePaletteToolPreviews";
import {
  BUILDER_CVD_MODES,
  cycleBuilderColorBlindMode,
  type DockSheet,
  type MobileTab,
  type useBuilderStudioLayout,
} from "./useBuilderStudioLayout";
import styles from "./BuilderPanel.module.css";

const dockTabId = (sheet: DockSheet) => `huefy-dock-tab-${sheet}`;
const dockSheetId = (sheet: DockSheet) => `huefy-dock-sheet-${sheet}`;

type DockProps = Pick<BuilderPanelProps, "t"> &
  ReturnType<typeof useBuilderStudioLayout>["dock"] & {
    editedCount: number;
    belowAaCount: number;
    children: ReactNode;
  };

type DockPinTrayProps = Pick<BuilderPanelProps, "onApplyPin" | "onRemovePin" | "t"> & {
  visiblePins: BuilderPanelProps["pins"];
};

export function BuilderDockPinTray({ t, visiblePins, onApplyPin, onRemovePin }: DockPinTrayProps) {
  const trayRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const prevPinCountRef = useRef(visiblePins.length);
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
    if (visiblePins.length === 0) {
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
  }, [syncFadeState, visiblePins.length]);

  useEffect(() => {
    const prevCount = prevPinCountRef.current;
    prevPinCountRef.current = visiblePins.length;
    const listEl = listRef.current;
    if (!listEl) return;

    if (visiblePins.length > prevCount && visiblePins.length > 0) {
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
  }, [syncFadeState, visiblePins.length]);

  if (visiblePins.length === 0) return null;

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
        {visiblePins.map((pin, index) => (
          <div
            key={`tray-${pin.name}-${pin.meta.updatedAt}-${index}`}
            className={styles["dock-pin-chip"]}
          >
            <Button
              variant="ghost"
              size="sm"
              className={styles["dock-pin-chip-main"]}
              onClick={() => onApplyPin(index)}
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
              onClick={() => onRemovePin(index)}
            >
              ×
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function BuilderStudioDock({
  t,
  editedCount,
  belowAaCount,
  dockSheet,
  dockRegionRef,
  dockBodyRef,
  closeDockSheet,
  selectDockSheet,
  children,
}: DockProps) {
  const dockLabels: Record<DockSheet, string> = {
    themes: t("studio.sheetSources"),
    adjust: t("instant.fineTune"),
    tools: t("studio.sheetTools"),
    export: t("studio.sheetExport"),
  };

  return (
    <div className={styles["dock-tools"]}>
      {dockSheet && (
        <div
          ref={dockRegionRef}
          id={dockSheetId(dockSheet)}
          className={`${styles["dock-sheet"]} ${styles[`dock-sheet-${dockSheet}`]}`}
          role="region"
          aria-label={dockLabels[dockSheet]}
          aria-labelledby={dockTabId(dockSheet)}
        >
          <div className={styles["dock-sheet-head"]}>
            <div className={styles["dock-sheet-title-group"]}>
              <span className={styles["dock-sheet-title"]}>
                {dockLabels[dockSheet]}
                {dockSheet === "export" && editedCount > 0 && ` · ${t("studio.edited")}`}
              </span>
              <span className={styles["dock-sheet-subtitle"]}>
                {dockSheet === "adjust"
                  ? t("studio.sheetAdjustSubtitle", {
                      edited: editedCount,
                      belowAa: belowAaCount,
                    })
                  : dockSheet === "tools"
                    ? t("studio.sheetToolsSubtitle")
                    : dockSheet === "themes"
                      ? t("studio.sheetSourcesSubtitle")
                      : t("studio.sheetExportSubtitle")}
              </span>
            </div>
            <div className={styles["dock-sheet-head-right"]}>
              <Button
                variant="ghost"
                size="sm"
                className={styles["dock-sheet-close"]}
                onClick={closeDockSheet}
                aria-label={t("dock.closePanel")}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                  <path
                    d="M2 2l8 8M10 2l-8 8"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              </Button>
            </div>
          </div>
          <div ref={dockBodyRef} className={styles["dock-sheet-body"]} data-huefy-dock-body>
            {children}
          </div>
        </div>
      )}

      <div className={styles["dock-tools-bar"]} role="toolbar" aria-label={t("dock.toolsAria")}>
        <div className={styles["dock-rail-tabs"]}>
          {(
            [
              ["themes", dockLabels.themes],
              ["adjust", dockLabels.adjust],
              ["tools", dockLabels.tools],
              ["export", dockLabels.export],
            ] as const
          ).map(([id, label]) => (
            <Button
              key={id}
              id={dockTabId(id)}
              data-studio-dock-target={id}
              variant="ghost"
              size="sm"
              aria-expanded={dockSheet === id}
              aria-controls={dockSheet === id ? dockSheetId(id) : undefined}
              className={`${styles["dock-tools-tab"]} ${
                dockSheet === id ? styles["dock-tools-tab-active"] : ""
              }`}
              onClick={(event) => selectDockSheet(id, event.currentTarget, event.detail === 0)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function BuilderDockExport({
  t,
  exportSlot,
  onExportThemeJson,
  onCopyConfig,
}: Pick<BuilderPanelProps, "t" | "exportSlot" | "onExportThemeJson" | "onCopyConfig">) {
  return (
    <div className={styles["dock-export-panel"]}>
      {exportSlot ? (
        exportSlot
      ) : (
        <section className={styles["dock-panel-section"]}>
          <div className={styles["dock-panel-kicker"]}>{t("export.environment.browserTitle")}</div>
          <p className={styles["dock-panel-copy"]}>{t("export.environment.browserHint")}</p>
          <div className={styles["dock-export-grid"]}>
            <Button
              variant="ghost"
              size="sm"
              className={styles["dock-export-action"]}
              onClick={onExportThemeJson}
            >
              <span>{t("export.primary.vscodejson")}</span>
              <small>{t("export.helper.vscodejson")}</small>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className={styles["dock-export-action"]}
              onClick={onCopyConfig}
            >
              <span>{t("export.primary.settings")}</span>
              <small>{t("export.helper.settings")}</small>
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

type MobileProps = Pick<
  BuilderPanelProps,
  "t" | "portableSource" | "onPinCurrent" | "onSetColorBlindMode" | "onExportThemeJson"
> & {
  mobileTab: MobileTab;
  reconnect: PortableSourceReconnect;
  mobileTabsRef: RefObject<HTMLDivElement | null>;
  setMobileTab: (tab: MobileTab) => void;
  colorBlindMode: ColorBlindMode;
  copyRecipeRef: RefObject<(() => Promise<boolean>) | null>;
  /** Present only when publishing is available (Supabase configured). */
  onPublish?: () => void;
  sources: ReactNode;
  pinDisabled: boolean;
  contrast: PaletteToolPreviews["contrast"];
  pairHasChanges: boolean;
  handleApplyWcagFix: () => void;
  handleFlipPair: () => void;
};

export function BuilderMobileStudioSheet({
  mobileTab,
  mobileTabsRef,
  setMobileTab,
  portableSource,
  reconnect,
  colorBlindMode,
  onSetColorBlindMode,
  onPinCurrent,
  copyRecipeRef,
  onPublish,
  sources,
  pinDisabled,
  contrast,
  pairHasChanges,
  handleApplyWcagFix,
  handleFlipPair,
  onExportThemeJson,
  t,
}: MobileProps) {
  const contrastState = describeContrastToolsState(contrast, t);
  const simulation = BUILDER_CVD_MODES.find(
    ({ mode }) => mode !== "none" && mode === colorBlindMode,
  );
  const [copyFeedback, setCopyFeedback] = useState<{ copied: boolean } | null>(null);
  const copyAttempt = useRef(0);

  useEffect(() => {
    if (!copyFeedback) return;
    const timer = window.setTimeout(() => setCopyFeedback(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copyFeedback]);

  const handleCopyShareLink = async () => {
    const attempt = ++copyAttempt.current;
    const copied = await copyRecipeRef.current?.().catch(() => false);
    if (attempt === copyAttempt.current) setCopyFeedback({ copied: Boolean(copied) });
  };

  return (
    <div
      className={`${styles["mobile-sheet"]} ${
        mobileTab === "preview" ? styles["mobile-sheet-collapsed"] : ""
      }`}
    >
      <div
        ref={mobileTabsRef}
        className={styles["mobile-tabs"]}
        role="group"
        aria-label={t("studio.mobileTabsAria")}
      >
        {(
          [
            ["sources", t("studio.sheetSources")],
            ["preview", t("studio.mobilePreview")],
            ["colors", t("studio.mobileColors")],
          ] as const
        ).map(([tabKey, label]) => (
          <Button
            key={tabKey}
            variant="ghost"
            size="sm"
            aria-pressed={mobileTab === tabKey}
            data-studio-mobile-tab={tabKey}
            className={`${styles["mobile-tab"]} ${
              mobileTab === tabKey ? styles["mobile-tab-active"] : ""
            }`}
            onClick={() => setMobileTab(tabKey)}
          >
            {label}
          </Button>
        ))}
      </div>

      {mobileTab === "sources" ? <div className={styles["mobile-pane"]}>{sources}</div> : null}

      {mobileTab === "colors" ? (
        <>
          {portableSource?.active ? (
            <div className={styles["mobile-pane"]}>
              <PortableSourceControls
                t={t}
                source={portableSource}
                reconnect={reconnect}
                onDownloadEditedPalette={onExportThemeJson}
              />
            </div>
          ) : null}
          <div className={styles["mobile-actions"]}>
            <div className={styles["mobile-tools-strip"]}>
              <Button
                variant="secondary"
                size="sm"
                disabled={!contrastState.canApply}
                title={contrastState.statusMessage ?? contrastState.buttonLabel}
                onClick={handleApplyWcagFix}
              >
                {t("studio.mobileContrast")}
                {!contrastState.canApply && contrast.allPass && <span aria-hidden="true">✓</span>}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={!pairHasChanges}
                onClick={handleFlipPair}
              >
                {t("studio.mobileFlipPair")}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                aria-pressed={Boolean(simulation)}
                title={t("studio.toolsColorblindTitle")}
                onClick={() => onSetColorBlindMode?.(cycleBuilderColorBlindMode(colorBlindMode))}
              >
                {simulation ? t(simulation.labelKey) : t("studio.mobileColorblind")}
              </Button>
            </div>
            <div className={styles["mobile-cta-row"]}>
              <Button
                variant="primary"
                size="sm"
                className={styles["mobile-copy-btn"]}
                onClick={handleCopyShareLink}
                aria-live="polite"
              >
                {copyFeedback
                  ? t(copyFeedback.copied ? "composer.recipeLinkCopied" : "composer.copyFailed")
                  : t("studio.mobileCopyLink")}
              </Button>
              <Button variant="secondary" size="sm" disabled={pinDisabled} onClick={onPinCurrent}>
                {t("instant.pin")}
              </Button>
              {onPublish ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className={styles["mobile-publish-btn"]}
                  onClick={onPublish}
                >
                  {t("composer.publishToFeed")}
                </Button>
              ) : null}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
