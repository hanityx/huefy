import { useMemo, type CSSProperties } from "react";
import {
  describeContrastToolsState,
  usePaletteToolPreviews,
} from "@/features/builder/usePaletteToolPreviews";
import {
  analyzeColorBlindConflicts,
  checkSyntaxColorConflicts,
  type ColorBlindMode,
  type WcagTargetLevel,
} from "@/shared/domain/colorEngine";
import { formatContrastRatio } from "@/shared/domain/wcagAutoFix";
import { tokenMessageKey, translate as translateShared, type Locale } from "@/shared/model/i18n";
import { lockedRolesOf, tokenKeys, type Theme, type TokenKey } from "@/shared/model/models";
import { Button } from "@/shared/ui";
import { CVD_MODES, type SharedTranslate, type StudioTranslate } from "./studioConstants";
import sheetStyles from "./ExtensionStudioSheets.module.css";
import styles from "./ExtensionStudioToolsSheet.module.css";

type ExtensionStudioToolsSheetProps = {
  editingTheme: Theme;
  cvdSimulatedTheme: Theme;
  hasChangesFromSource: boolean;
  wcagTarget: WcagTargetLevel;
  colorBlindMode: ColorBlindMode;
  locale: Locale;
  tx: StudioTranslate;
  sharedT: SharedTranslate;
  onWcagTargetChange: (level: WcagTargetLevel) => void;
  onColorBlindModeChange: (mode: ColorBlindMode) => void;
  onApplyTheme: (theme: Theme) => void;
  onResetToSource: () => void;
};

function ContrastToolsColumn({
  wcagTarget,
  contrastPreview,
  contrastTools,
  hasChangesFromSource,
  formatRoleName,
  sharedT,
  onWcagTargetChange,
  onApplyTheme,
  onResetToSource,
}: {
  wcagTarget: WcagTargetLevel;
  contrastPreview: ReturnType<typeof usePaletteToolPreviews>["contrast"];
  contrastTools: ReturnType<typeof describeContrastToolsState>;
  hasChangesFromSource: boolean;
  formatRoleName: (role: string) => string;
  sharedT: SharedTranslate;
  onWcagTargetChange: (level: WcagTargetLevel) => void;
  onApplyTheme: (theme: Theme) => void;
  onResetToSource: () => void;
}) {
  return (
    <section className={styles.toolsCol}>
      <div className={styles.toolsHead}>
        <span className={sheetStyles.kicker}>{sharedT("studio.toolsContrastTitle")}</span>
        <div className={styles.toolsSeg}>
          {(["AA", "AAA"] as const).map((level) => (
            <Button
              key={level}
              variant="ghost"
              size="sm"
              className={`${styles.toolsSegBtn} ${
                wcagTarget === level ? styles.toolsSegBtnActive : ""
              }`}
              aria-pressed={wcagTarget === level}
              onClick={() => onWcagTargetChange(level)}
            >
              {level === "AA" ? "AA 4.5" : "AAA 7.0"}
            </Button>
          ))}
        </div>
      </div>
      <div className={styles.toolsList}>
        {contrastPreview.fixes.slice(0, 3).map((fix) => (
          <div key={fix.role} className={styles.toolsRow}>
            <span className={styles.toolsRowLead}>
              <span
                className={styles.toolsMiniSwatch}
                style={{ "--swatch-color": fix.beforeHex } as CSSProperties}
                aria-hidden="true"
              />
              <span aria-hidden="true">→</span>
              <span
                className={styles.toolsMiniSwatch}
                style={{ "--swatch-color": fix.afterHex } as CSSProperties}
                aria-hidden="true"
              />
              <span>{formatRoleName(fix.role)}</span>
            </span>
            <span className={styles.toolsDiff}>
              <span className={styles.roleCrFail}>
                {formatContrastRatio(fix.beforeRatio, fix.targetRatio)}
              </span>
              <span aria-hidden="true">→</span>
              <span className={fix.passes ? undefined : styles.roleCrFail}>
                {formatContrastRatio(fix.afterRatio, fix.targetRatio)}
              </span>
            </span>
          </div>
        ))}
        {contrastTools.statusMessage ? (
          <p
            className={`${styles.toolsMuted} ${
              contrastTools.statusTone === "fail" ? styles.roleCrFail : ""
            }`}
            role="status"
          >
            {contrastTools.statusMessage}
          </p>
        ) : null}
      </div>
      <div className={styles.toolsBtnRow}>
        <Button
          variant="primary"
          size="sm"
          className={styles.toolsPrimaryBtn}
          disabled={!contrastTools.canApply}
          onClick={() => {
            if (contrastTools.canApply) onApplyTheme(contrastPreview.theme);
          }}
        >
          {contrastTools.buttonLabel}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className={styles.toolsSecondaryBtn}
          disabled={!hasChangesFromSource}
          onClick={onResetToSource}
        >
          {sharedT("action.reset")}
        </Button>
      </div>
    </section>
  );
}

function SeparationToolsColumn({
  conflicts,
  pairedPreviewTheme,
  pairedPreviewSwatches,
  targetAppearance,
  pairHasChanges,
  formatRoleName,
  sharedT,
  onApplyTheme,
}: {
  conflicts: ReturnType<typeof checkSyntaxColorConflicts>["conflicts"];
  pairedPreviewTheme: Theme;
  pairedPreviewSwatches: readonly string[];
  targetAppearance: "light" | "dark";
  pairHasChanges: boolean;
  formatRoleName: (role: string) => string;
  sharedT: SharedTranslate;
  onApplyTheme: (theme: Theme) => void;
}) {
  return (
    <section className={`${styles.toolsCol} ${sheetStyles.sheetColDivider}`}>
      <div className={styles.toolsHead}>
        <span className={sheetStyles.kicker}>{sharedT("studio.toolsSeparationTitle")}</span>
      </div>
      <div className={styles.toolsList}>
        {conflicts.length === 0 ? (
          <div className={styles.toolsRow}>
            <span>{sharedT("studio.toolsAllPairs")}</span>
            <span className={styles.toolsMuted}>{sharedT("studio.toolsClear")}</span>
          </div>
        ) : (
          conflicts.slice(0, 2).map((conflict) => (
            <div
              key={`${conflict.roleA}-${conflict.roleB}`}
              className={styles.toolsRow}
              title={sharedT("studio.oklabDistance", {
                distance: conflict.distance.toFixed(2),
              })}
            >
              <span>
                {formatRoleName(conflict.roleA)} / {formatRoleName(conflict.roleB)}
              </span>
              <span className={styles.toolsWarnBadge}>{sharedT("studio.toolsClose")}</span>
            </div>
          ))
        )}
      </div>
      <div className={styles.pairRow}>
        <span className={styles.pairPreviewPill} aria-hidden="true">
          {pairedPreviewSwatches.map((color, idx) => (
            <span
              key={`pair-${idx}`}
              className={styles.pairSwatchDot}
              style={{ "--swatch-color": color } as CSSProperties}
            />
          ))}
        </span>
        <Button
          variant="secondary"
          size="sm"
          className={styles.toolsSecondaryBtn}
          disabled={!pairHasChanges}
          onClick={() => {
            if (pairHasChanges) onApplyTheme(pairedPreviewTheme);
          }}
        >
          {targetAppearance === "light"
            ? sharedT("studio.toolsGenerateLight")
            : sharedT("studio.toolsGenerateDark")}
        </Button>
      </div>
    </section>
  );
}

export function ExtensionStudioToolsSheet({
  editingTheme,
  cvdSimulatedTheme,
  hasChangesFromSource,
  wcagTarget,
  colorBlindMode,
  locale,
  tx,
  sharedT,
  onWcagTargetChange,
  onColorBlindModeChange,
  onApplyTheme,
  onResetToSource,
}: ExtensionStudioToolsSheetProps) {
  const {
    contrast: contrastPreview,
    pair: { theme: pairedPreviewTheme, appearance: targetAppearance, hasChanges: pairHasChanges },
  } = usePaletteToolPreviews(editingTheme, wcagTarget, lockedRolesOf(editingTheme));
  const contrastTools = describeContrastToolsState(contrastPreview, sharedT);
  const conflictReport = useMemo(() => checkSyntaxColorConflicts(editingTheme), [editingTheme]);
  const cvdReport = useMemo(
    () =>
      colorBlindMode === "none" ? null : analyzeColorBlindConflicts(editingTheme, colorBlindMode),
    [colorBlindMode, editingTheme],
  );
  const distinguishableSummary = useMemo(() => {
    const total = 45;
    const highs = cvdReport
      ? cvdReport.conflicts.filter((c) => c.severity === "high").length
      : conflictReport.conflicts.filter((c) => c.severity === "high").length;
    return `${Math.max(0, total - highs)} / ${total}`;
  }, [conflictReport.conflicts, cvdReport]);

  const pairedPreviewSwatches = useMemo(
    () => [
      pairedPreviewTheme.ui.background,
      pairedPreviewTheme.tokens.keyword.color,
      pairedPreviewTheme.tokens.function.color,
      pairedPreviewTheme.tokens.string.color,
      pairedPreviewTheme.tokens.number.color,
    ],
    [pairedPreviewTheme],
  );

  const formatRoleName = (role: string) => {
    if (role === "foreground") return tx("ui.foreground");
    if (role === "background") return tx("ui.background");
    if ((tokenKeys as readonly string[]).includes(role)) {
      return translateShared(locale, tokenMessageKey(role as TokenKey));
    }
    return role;
  };

  return (
    <div className={styles.toolsGrid}>
      <ContrastToolsColumn
        wcagTarget={wcagTarget}
        contrastPreview={contrastPreview}
        contrastTools={contrastTools}
        hasChangesFromSource={hasChangesFromSource}
        formatRoleName={formatRoleName}
        sharedT={sharedT}
        onWcagTargetChange={onWcagTargetChange}
        onApplyTheme={onApplyTheme}
        onResetToSource={onResetToSource}
      />

      <SeparationToolsColumn
        conflicts={conflictReport.conflicts}
        pairedPreviewTheme={pairedPreviewTheme}
        pairedPreviewSwatches={pairedPreviewSwatches}
        targetAppearance={targetAppearance}
        pairHasChanges={pairHasChanges}
        formatRoleName={formatRoleName}
        sharedT={sharedT}
        onApplyTheme={onApplyTheme}
      />

      <section className={`${styles.toolsCol} ${sheetStyles.sheetColDivider}`}>
        <div className={styles.toolsHead}>
          <span className={sheetStyles.kicker}>{sharedT("studio.toolsColorblindTitle")}</span>
        </div>
        <div className={styles.cvdGrid}>
          {CVD_MODES.map(({ mode, labelKey }) => (
            <Button
              key={mode}
              variant="ghost"
              size="sm"
              className={`${styles.cvdBtn} ${colorBlindMode === mode ? styles.cvdBtnActive : ""}`}
              aria-pressed={colorBlindMode === mode}
              onClick={() => onColorBlindModeChange(mode)}
            >
              {sharedT(labelKey)}
            </Button>
          ))}
        </div>
        <div className={styles.cvdStrip} aria-hidden="true">
          {tokenKeys.map((key) => (
            <span
              key={`cvd-${key}`}
              className={styles.cvdStripCell}
              style={{ "--swatch-color": cvdSimulatedTheme.tokens[key].color } as CSSProperties}
            />
          ))}
        </div>
        <div className={styles.cvdFoot}>
          <span>{sharedT("studio.toolsDistinguishable")}</span>
          <strong>{distinguishableSummary}</strong>
        </div>
      </section>
    </div>
  );
}
