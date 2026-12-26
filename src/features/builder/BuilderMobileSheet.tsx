import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { MAX_PIN_COUNT } from "@/shared/model/models";
import { Button } from "@/shared/ui";
import type { BuilderPanelProps } from "./BuilderPanel.types";
import { PortableSourceControls } from "./PortableSourceControls";
import {
  BUILDER_CVD_MODES,
  cycleBuilderColorBlindMode,
  type MobileTab,
} from "./useBuilderStudioLayout";
import { describeContrastToolsState, type PaletteTools } from "./usePaletteToolPreviews";
import type { PortableSourceReconnect } from "./usePortableSourceReconnect";
import styles from "./BuilderStudioDock.module.css";

type Props = Pick<
  BuilderPanelProps,
  "t" | "pins" | "portableSource" | "colorBlindMode" | "onSetColorBlindMode" | "onExportThemeJson"
> & {
  mobileTab: MobileTab;
  reconnect: PortableSourceReconnect;
  mobileTabsRef: RefObject<HTMLDivElement | null>;
  setMobileTab: (tab: MobileTab) => void;
  copyRecipeRef: RefObject<(() => Promise<boolean>) | null>;
  /** Present only when publishing is available (Supabase configured). */
  onPublish?: () => void;
  sources: ReactNode;
  tools: PaletteTools;
};

export function BuilderMobileSheet({
  mobileTab,
  mobileTabsRef,
  setMobileTab,
  portableSource,
  reconnect,
  colorBlindMode,
  onSetColorBlindMode,
  pins,
  copyRecipeRef,
  onPublish,
  sources,
  tools,
  onExportThemeJson,
  t,
}: Props) {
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
          {portableSource.active ? (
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
            <MobileTools
              t={t}
              tools={tools}
              colorBlindMode={colorBlindMode}
              onSetColorBlindMode={onSetColorBlindMode}
            />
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
              <Button
                variant="secondary"
                size="sm"
                disabled={pins.items.length >= MAX_PIN_COUNT}
                onClick={pins.pinCurrent}
              >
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

function MobileTools({
  t,
  tools,
  colorBlindMode,
  onSetColorBlindMode,
}: Pick<Props, "t" | "tools" | "colorBlindMode" | "onSetColorBlindMode">) {
  const contrastState = describeContrastToolsState(tools.contrast, t);
  const simulation = BUILDER_CVD_MODES.find(
    ({ mode }) => mode !== "none" && mode === colorBlindMode,
  );
  return (
    <div className={styles["mobile-tools-strip"]}>
      <Button
        variant="secondary"
        size="sm"
        disabled={!contrastState.canApply}
        title={contrastState.statusMessage ?? contrastState.buttonLabel}
        onClick={tools.fixContrast}
      >
        {t("studio.mobileContrast")}
        {!contrastState.canApply && tools.contrast.allPass && <span aria-hidden="true">✓</span>}
      </Button>
      <Button
        variant="secondary"
        size="sm"
        disabled={!tools.pair.hasChanges}
        onClick={tools.flipPair}
      >
        {t("studio.mobileFlipPair")}
      </Button>
      <Button
        variant="secondary"
        size="sm"
        aria-pressed={Boolean(simulation)}
        title={t("studio.toolsColorblindTitle")}
        onClick={() => onSetColorBlindMode(cycleBuilderColorBlindMode(colorBlindMode))}
      >
        {simulation ? t(simulation.labelKey) : t("studio.mobileColorblind")}
      </Button>
    </div>
  );
}
