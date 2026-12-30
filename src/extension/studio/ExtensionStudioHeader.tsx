import type { ReactNode, RefObject } from "react";
import { HistoryButtons } from "@/features/builder/HistoryButtons";
import type { StudioDraftState } from "@/extension/drafts/studioDraftStore";
import { Button } from "@/shared/ui";
import type { SharedTranslate, StudioStatusModel, StudioTranslate } from "./studioConstants";
import headerStyles from "./ExtensionStudioHeader.module.css";
import shellStyles from "../ExtensionStudio.module.css";

function StudioStatusCluster({
  sourceLabel,
  studioStatus,
  liveEnabled,
  tx,
}: {
  sourceLabel: string;
  studioStatus: StudioStatusModel;
  liveEnabled: boolean;
  tx: StudioTranslate;
}) {
  return (
    <div className={headerStyles.statusCluster} role="status" aria-live="polite">
      <span className={`${headerStyles.statusItem} ${headerStyles.statusSourceItem}`}>
        <span className={headerStyles.statusKicker}>{tx("state.sourcePrefix")}</span>
        <strong>{sourceLabel}</strong>
      </span>
      <span
        className={`${headerStyles.statusSep} ${headerStyles.statusSourceItem}`}
        aria-hidden="true"
      >
        ›
      </span>
      <span
        className={`${headerStyles.statusItem} ${
          studioStatus.draft.danger ? headerStyles.statusDanger : ""
        }`}
      >
        <span
          className={`${headerStyles.stateDot} ${
            studioStatus.draft.danger ? headerStyles.dotDanger : headerStyles.dotNeutral
          }`}
          aria-hidden="true"
        />
        <span className={headerStyles.statusKicker}>{tx("state.draftLabel")}</span>
        <span className={headerStyles.statusValue}>{studioStatus.draft.text}</span>
      </span>
      <span className={headerStyles.statusSep} aria-hidden="true">
        ›
      </span>
      <span
        className={`${headerStyles.statusItem} ${
          studioStatus.applied.danger ? headerStyles.statusDanger : ""
        }`}
      >
        <span
          className={`${headerStyles.stateDot} ${
            studioStatus.applied.danger ? headerStyles.dotDanger : headerStyles.dotNeutral
          }`}
          aria-hidden="true"
        />
        <span className={headerStyles.statusKicker}>{tx("state.appliedLabel")}</span>
        <span className={headerStyles.statusValue}>{studioStatus.applied.text}</span>
      </span>
      <span className={headerStyles.statusSep} aria-hidden="true">
        ›
      </span>
      <span className={headerStyles.statusItem}>
        <span
          className={`${headerStyles.stateDot} ${
            liveEnabled ? headerStyles.dotLive : headerStyles.dotHollow
          }`}
          aria-hidden="true"
        />
        <span className={headerStyles.statusKicker}>{tx("state.liveLabel")}</span>
        <span className={headerStyles.statusValue}>{studioStatus.live.summaryLabel}</span>
      </span>
    </div>
  );
}

type ExtensionStudioHeaderProps = {
  toolbarRef: RefObject<HTMLElement | null>;
  sourceRegionRef: RefObject<HTMLDivElement | null>;
  navigation?: ReactNode;
  sourceLabel: string;
  pickerOpen: boolean;
  isSnapshotLoading: boolean;
  studioStatus: StudioStatusModel;
  liveEnabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  compareMode: "edited" | "original";
  changedCount: number;
  tx: StudioTranslate;
  sharedT: SharedTranslate;
  onTogglePicker: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onCompareModeChange: (mode: "edited" | "original") => void;
  onResetDraft: () => void;
};

export function ExtensionStudioHeader({
  toolbarRef,
  sourceRegionRef,
  navigation,
  sourceLabel,
  pickerOpen,
  isSnapshotLoading,
  studioStatus,
  liveEnabled,
  canUndo,
  canRedo,
  compareMode,
  changedCount,
  tx,
  sharedT,
  onTogglePicker,
  onUndo,
  onRedo,
  onCompareModeChange,
  onResetDraft,
}: ExtensionStudioHeaderProps) {
  return (
    <header ref={toolbarRef} className={headerStyles.toolbar} aria-label={tx("toolbar.aria")}>
      <div ref={sourceRegionRef} className={headerStyles.toolbarLeft}>
        {navigation ? (
          <>
            {navigation}
            <span className={headerStyles.brandDivider} aria-hidden="true" />
          </>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          className={`${headerStyles.baseTrigger} ${pickerOpen ? headerStyles.baseTriggerOpen : ""}`}
          aria-expanded={pickerOpen}
          aria-haspopup="dialog"
          aria-busy={isSnapshotLoading || undefined}
          data-testid="ext-source-trigger"
          onClick={onTogglePicker}
        >
          <strong className={headerStyles.baseName}>{sourceLabel}</strong>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path
              d="M2.2 3.8 5 6.6l2.8-2.8"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </Button>
      </div>

      <div className={headerStyles.toolbarRight}>
        <StudioStatusCluster
          sourceLabel={sourceLabel}
          studioStatus={studioStatus}
          liveEnabled={liveEnabled}
          tx={tx}
        />

        <div className={headerStyles.history}>
          <HistoryButtons
            t={sharedT}
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={onUndo}
            onRedo={onRedo}
            className={headerStyles.historyButton}
          />
        </div>
        <div
          className={headerStyles.abSegmented}
          role="group"
          aria-label={sharedT("studio.compareAria")}
        >
          <Button
            variant="ghost"
            size="sm"
            className={`${headerStyles.abBtn} ${compareMode === "original" ? headerStyles.abBtnActive : ""}`}
            aria-pressed={compareMode === "original"}
            onClick={() => onCompareModeChange("original")}
          >
            {sharedT("studio.original")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className={`${headerStyles.abBtn} ${headerStyles.abBtnEdited} ${
              compareMode === "edited" ? headerStyles.abBtnActive : ""
            }`}
            aria-pressed={compareMode === "edited"}
            onClick={() => onCompareModeChange("edited")}
          >
            <span>{sharedT("studio.edited")}</span>
            {changedCount > 0 ? <span className={headerStyles.abBadge}>{changedCount}</span> : null}
          </Button>
        </div>
        {changedCount > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className={headerStyles.abBtn}
            title={sharedT("composer.discardChanges")}
            onClick={onResetDraft}
          >
            {tx("action.resetDraft")}
          </Button>
        )}
      </div>
    </header>
  );
}

type ExtensionStudioBannersProps = {
  failedSourceLoad: { themeId: string | null; unavailable: boolean } | null;
  hostMismatch: StudioDraftState["hostApply"]["mismatch"];
  recovery: StudioStatusModel["recovery"];
  busy: boolean;
  tx: StudioTranslate;
  onRetrySourceLoad: (themeId: string | null) => void;
  onApplyFullPreview: () => void;
  onUseActiveTheme: () => void;
  onRecover: () => void;
  onExportDraftJson: () => void;
};

export function ExtensionStudioBanners({
  failedSourceLoad,
  hostMismatch,
  recovery,
  busy,
  tx,
  onRetrySourceLoad,
  onApplyFullPreview,
  onUseActiveTheme,
  onRecover,
  onExportDraftJson,
}: ExtensionStudioBannersProps) {
  return (
    <>
      {failedSourceLoad ? (
        <div className={shellStyles.errorBanner} role="alert" data-testid="ext-source-load-alert">
          <span className={shellStyles.errorBannerText}>{tx("picker.failedSource")}</span>
          <div className={shellStyles.errorBannerActions}>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onRetrySourceLoad(failedSourceLoad.themeId)}
            >
              {tx("action.retry")}
            </Button>
          </div>
        </div>
      ) : null}

      {hostMismatch && !recovery ? (
        <div className={shellStyles.errorBanner} role="alert" data-testid="ext-host-mismatch-alert">
          <span className={shellStyles.errorBannerText}>
            {hostMismatch.activeHostThemeLabel
              ? tx("banner.hostThemeMismatch", {
                  activeTheme: hostMismatch.activeHostThemeLabel,
                  sourceTheme: hostMismatch.sourceLabel,
                })
              : tx("banner.hostThemeUnknown", {
                  sourceTheme: hostMismatch.sourceLabel,
                })}
          </span>
          <div className={shellStyles.errorBannerActions}>
            <Button variant="secondary" size="sm" disabled={busy} onClick={onApplyFullPreview}>
              {tx("action.applyFullPreview")}
            </Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={onUseActiveTheme}>
              {tx("picker.useActiveTheme")}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Non-blocking single-sentence error banner — preview flex-shrinks cleanly beneath it */}
      {recovery ? (
        <div className={shellStyles.errorBanner} role="alert">
          <span className={shellStyles.errorBannerText}>{recovery.message}</span>
          <div className={shellStyles.errorBannerActions}>
            <Button variant="secondary" size="sm" onClick={onRecover}>
              {recovery.action === "dismissDraftError" ? tx("action.dismiss") : tx("action.retry")}
            </Button>
            <Button variant="secondary" size="sm" onClick={onExportDraftJson}>
              {tx("action.exportJson")}
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}
