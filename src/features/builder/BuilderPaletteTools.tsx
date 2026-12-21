import { useMemo } from "react";
import {
  analyzeColorBlindConflicts,
  oklchDistance,
  simulateColorBlindTheme,
  type ColorBlindMode,
  type WcagTargetLevel,
} from "@/shared/domain/colorEngine";
import { tokenKeys, type TokenKey } from "@/shared/model/models";
import { formatContrastRatio } from "@/shared/domain/wcagAutoFix";
import { Button } from "@/shared/ui";
import type { BuilderPanelProps } from "./BuilderPanel.types";
import { describeContrastToolsState, type usePaletteToolPreviews } from "./usePaletteToolPreviews";
import { BUILDER_CVD_MODES } from "./useBuilderStudioLayout";
import styles from "./BuilderPanel.module.css";

type Props = Pick<
  BuilderPanelProps,
  "theme" | "t" | "tokenLabel" | "onSetColorBlindMode" | "historyCount" | "onUndo"
> & {
  colorBlindMode: ColorBlindMode;
  wcagTarget: WcagTargetLevel;
  setWcagTarget: (target: WcagTargetLevel) => void;
  previews: ReturnType<typeof usePaletteToolPreviews>;
  handleApplyWcagFix: () => void;
  handleFlipPair: () => void;
};

export function BuilderPaletteTools({
  theme,
  colorBlindMode,
  onSetColorBlindMode,
  wcagTarget,
  setWcagTarget,
  previews,
  handleApplyWcagFix,
  handleFlipPair,
  historyCount,
  onUndo,
  t,
  tokenLabel,
}: Props) {
  const {
    contrast,
    pair: { theme: pairedPreview, appearance: targetAppearance, hasChanges: pairHasChanges },
  } = previews;
  const failingFixes = contrast.fixes;
  const contrastTools = describeContrastToolsState(contrast, t);

  const cvdReport = useMemo(
    () => (colorBlindMode === "none" ? null : analyzeColorBlindConflicts(theme, colorBlindMode)),
    [colorBlindMode, theme],
  );

  const closestSyntaxPairs = useMemo(() => {
    const pairs: Array<{
      roleA: TokenKey;
      roleB: TokenKey;
      colorA: string;
      colorB: string;
      deltaE: number;
      isClose: boolean;
    }> = [];
    for (let i = 0; i < tokenKeys.length; i += 1) {
      for (let j = i + 1; j < tokenKeys.length; j += 1) {
        const roleA = tokenKeys[i];
        const roleB = tokenKeys[j];
        const colorA = theme.tokens[roleA].color;
        const colorB = theme.tokens[roleB].color;
        const dist = oklchDistance(colorA, colorB);
        const deltaE = dist * 100;
        pairs.push({
          roleA,
          roleB,
          colorA,
          colorB,
          deltaE,
          isClose: deltaE < 6.0,
        });
      }
    }
    pairs.sort((a, b) => a.deltaE - b.deltaE);
    return pairs.slice(0, 3);
  }, [theme]);

  const pairedPreviewSwatches = useMemo(
    () => [
      pairedPreview.tokens.keyword.color,
      pairedPreview.tokens.function.color,
      pairedPreview.tokens.string.color,
      pairedPreview.tokens.number.color,
      pairedPreview.tokens.error.color,
    ],
    [pairedPreview],
  );

  const simulatedSyntaxColors = useMemo(() => {
    const simulated =
      colorBlindMode === "none" ? theme : simulateColorBlindTheme(theme, colorBlindMode);
    return tokenKeys.map((key) => ({
      key,
      color: simulated.tokens[key].color,
    }));
  }, [colorBlindMode, theme]);

  const distinguishableSummary = useMemo(() => {
    const totalPairs = (tokenKeys.length * (tokenKeys.length - 1)) / 2;
    let distinguishable = 0;
    for (let i = 0; i < simulatedSyntaxColors.length; i += 1) {
      for (let j = i + 1; j < simulatedSyntaxColors.length; j += 1) {
        if (
          oklchDistance(simulatedSyntaxColors[i].color, simulatedSyntaxColors[j].color) >= 0.055
        ) {
          distinguishable += 1;
        }
      }
    }
    const minFromReport = cvdReport
      ? Math.max(0, totalPairs - cvdReport.conflicts.filter((c) => c.severity === "high").length)
      : totalPairs;
    return `${Math.min(distinguishable, minFromReport)} / ${totalPairs}`;
  }, [cvdReport, simulatedSyntaxColors]);

  const formatRoleName = (role: string) => {
    if (role === "foreground") return t("quick.foreground");
    if (role === "background") return t("quick.background");
    if ((tokenKeys as readonly string[]).includes(role)) {
      return tokenLabel(role as TokenKey);
    }
    return role;
  };

  const closePairCount = closestSyntaxPairs.filter((pair) => pair.isClose).length;
  return (
    <div className={styles["tools-grid"]}>
      <section className={styles["tools-col"]}>
        <div className={styles["tools-col-head"]}>
          <span className={styles["dock-panel-kicker"]}>{t("studio.toolsContrastTitle")}</span>
          <div className={styles["tools-seg"]}>
            {(["AA", "AAA"] as const).map((level) => (
              <Button
                key={level}
                variant="ghost"
                size="sm"
                className={`${styles["tools-seg-btn"]} ${
                  wcagTarget === level ? styles["tools-seg-btn-active"] : ""
                }`}
                aria-pressed={wcagTarget === level}
                onClick={() => setWcagTarget(level)}
              >
                {level === "AA" ? "AA 4.5" : "AAA 7.0"}
              </Button>
            ))}
          </div>
        </div>

        <div className={styles["tools-fix-list"]}>
          {failingFixes.slice(0, 3).map((fix) => (
            <div key={fix.role} className={styles["tools-fix-row"]}>
              <span className={styles["tools-fix-role"]}>{formatRoleName(fix.role)}</span>
              <span className={styles["tools-fix-diff"]}>
                <i className={styles["tiny-dot"]} style={{ background: fix.beforeHex }} />
                <span className={styles["tools-fix-before"]}>
                  {formatContrastRatio(fix.beforeRatio, fix.targetRatio)}
                </span>
                <span className={styles["tools-fix-arrow"]} aria-hidden="true">
                  →
                </span>
                <i className={styles["tiny-dot"]} style={{ background: fix.afterHex }} />
                <strong
                  className={fix.passes ? styles["tools-fix-after"] : styles["dock-error-copy"]}
                >
                  {formatContrastRatio(fix.afterRatio, fix.targetRatio)}
                </strong>
              </span>
              <code className={styles["tools-fix-hex"]}>{fix.afterHex.toUpperCase()}</code>
            </div>
          ))}
          {contrastTools.statusMessage ? (
            <p
              className={
                contrastTools.statusTone === "fail"
                  ? styles["dock-error-copy"]
                  : styles["tools-pass-note"]
              }
              role="status"
            >
              {contrastTools.statusMessage}
            </p>
          ) : null}
          <p className={styles["tools-note"]}>{t("studio.toolsLightnessOnlyNote")}</p>
        </div>

        <div className={styles["tools-btn-row"]}>
          <Button
            variant="primary"
            size="sm"
            className={styles["tools-primary-btn"]}
            disabled={!contrastTools.canApply}
            onClick={handleApplyWcagFix}
          >
            {contrastTools.buttonLabel}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            className={styles["tools-secondary-btn"]}
            disabled={historyCount === 0}
            onClick={onUndo}
          >
            {t("action.undo")}
          </Button>
        </div>
      </section>

      <section className={`${styles["tools-col"]} ${styles["tools-col-divider"]}`}>
        <div className={styles["tools-col-head"]}>
          <span className={styles["dock-panel-kicker"]}>{t("studio.toolsSeparationTitle")}</span>
          <span className={styles["tools-meta-hint"]}>
            {closePairCount === 0
              ? t("studio.toolsClosestOk")
              : t("studio.toolsCloseCount", { count: closePairCount })}
          </span>
        </div>

        <div className={styles["tools-sep-list"]}>
          {closestSyntaxPairs.map((pair) => (
            <div
              key={`${pair.roleA}-${pair.roleB}`}
              className={styles["tools-sep-row"]}
              title={`OKLab ΔE ${pair.deltaE.toFixed(1)}`}
            >
              <span className={styles["tools-sep-pair"]}>
                <span className={styles["tools-twin-dots"]} aria-hidden="true">
                  <i style={{ background: pair.colorA }} />
                  <i style={{ background: pair.colorB }} />
                </span>
                <span>
                  {formatRoleName(pair.roleA)} / {formatRoleName(pair.roleB)}
                </span>
              </span>
              <span className={styles["tools-sep-metrics"]}>
                <code className={styles["tools-sep-de"]}>ΔE {pair.deltaE.toFixed(1)}</code>
                <span
                  className={pair.isClose ? styles["tools-sep-close"] : styles["tools-sep-clear"]}
                >
                  {pair.isClose ? t("studio.toolsClose") : t("studio.toolsClear")}
                </span>
              </span>
            </div>
          ))}
        </div>

        <div className={styles["tools-pair-block"]}>
          <div className={styles["dock-panel-kicker"]}>
            {targetAppearance === "light" ? t("studio.toolsLightPair") : t("studio.toolsDarkPair")}
          </div>
          <div className={styles["tools-pair-row"]}>
            <span
              className={styles["tools-pair-preview"]}
              style={{ background: pairedPreview.ui.background }}
              aria-hidden="true"
            >
              {pairedPreviewSwatches.map((hex, index) => (
                <i key={`pair-${hex}-${index}`} style={{ background: hex }} />
              ))}
            </span>
            <Button
              variant="secondary"
              size="sm"
              className={styles["tools-full-btn"]}
              disabled={!pairHasChanges}
              onClick={handleFlipPair}
            >
              {targetAppearance === "light"
                ? t("studio.toolsGenerateLight")
                : t("studio.toolsGenerateDark")}
            </Button>
          </div>
        </div>
      </section>

      <section className={`${styles["tools-col"]} ${styles["tools-col-divider"]}`}>
        <div className={styles["tools-col-head"]}>
          <span className={styles["dock-panel-kicker"]}>{t("studio.toolsColorblindTitle")}</span>
        </div>
        <div className={styles["tools-cvd-grid"]}>
          {BUILDER_CVD_MODES.map(({ mode, labelKey }) => (
            <Button
              key={mode}
              variant="ghost"
              size="sm"
              className={`${styles["tools-cvd-btn"]} ${
                colorBlindMode === mode ? styles["tools-cvd-btn-active"] : ""
              }`}
              aria-pressed={colorBlindMode === mode}
              onClick={() => onSetColorBlindMode?.(mode)}
            >
              {t(labelKey)}
            </Button>
          ))}
        </div>
        <div className={styles["tools-cvd-strip"]} aria-hidden="true">
          {simulatedSyntaxColors.map(({ key, color }) => (
            <span
              key={`cvd-${key}`}
              className={styles["tools-cvd-swatch"]}
              style={{ background: color }}
            />
          ))}
        </div>
        <div className={styles["tools-cvd-foot"]}>
          <span>{t("studio.toolsDistinguishable")}</span>
          <strong>{distinguishableSummary}</strong>
        </div>
      </section>
    </div>
  );
}
