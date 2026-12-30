import { useMemo } from "react";
import {
  analyzeColorBlindConflicts,
  oklchDistance,
  simulateColorBlindTheme,
} from "@/shared/domain/colorEngine";
import { formatContrastRatio } from "@/shared/domain/wcagAutoFix";
import { tokenMessageKey } from "@/shared/model/i18n";
import { tokenKeys } from "@/shared/model/models";
import { Button } from "@/shared/ui";
import type { BuilderPanelProps } from "./BuilderPanel.types";
import { describeContrastToolsState, type PaletteTools } from "./usePaletteToolPreviews";
import { BUILDER_CVD_MODES } from "./useBuilderStudioLayout";
import dockStyles from "./BuilderStudioDock.module.css";
import styles from "./BuilderPaletteTools.module.css";

type Props = Pick<
  BuilderPanelProps,
  "theme" | "t" | "colorBlindMode" | "onSetColorBlindMode" | "history"
> & { tools: PaletteTools };

const TOKEN_PAIRS = tokenKeys.flatMap((roleA, index) =>
  tokenKeys.slice(index + 1).map((roleB) => [roleA, roleB] as const),
);
const PAIR_SWATCHES = ["keyword", "function", "string", "number", "error"] as const;

export function BuilderPaletteTools(props: Props) {
  return (
    <div className={styles["tools-grid"]}>
      <ContrastFix {...props} />
      <SyntaxSeparation {...props} />
      <ColorBlindPreview {...props} />
    </div>
  );
}

function ContrastFix({ t, tools, history }: Pick<Props, "t" | "tools" | "history">) {
  const { contrast } = tools;
  const state = describeContrastToolsState(contrast, t);
  return (
    <section className={styles["tools-col"]}>
      <div className={styles["tools-col-head"]}>
        <span className={dockStyles["dock-panel-kicker"]}>{t("studio.toolsContrastTitle")}</span>
        <div className={styles["tools-seg"]}>
          {(["AA", "AAA"] as const).map((level) => (
            <Button
              key={level}
              variant="ghost"
              size="sm"
              className={`${styles["tools-seg-btn"]} ${
                contrast.targetLevel === level ? styles["tools-seg-btn-active"] : ""
              }`}
              aria-pressed={contrast.targetLevel === level}
              onClick={() => tools.setWcagTarget(level)}
            >
              {level === "AA" ? "AA 4.5" : "AAA 7.0"}
            </Button>
          ))}
        </div>
      </div>

      <div className={styles["tools-fix-list"]}>
        {contrast.fixes.slice(0, 3).map((fix) => (
          <div key={fix.role} className={styles["tools-fix-row"]}>
            <span className={styles["tools-fix-role"]}>
              {t(fix.role === "foreground" ? "quick.foreground" : tokenMessageKey(fix.role))}
            </span>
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
                className={fix.passes ? styles["tools-fix-after"] : dockStyles["dock-error-copy"]}
              >
                {formatContrastRatio(fix.afterRatio, fix.targetRatio)}
              </strong>
            </span>
            <code className={styles["tools-fix-hex"]}>{fix.afterHex.toUpperCase()}</code>
          </div>
        ))}
        {state.statusMessage ? (
          <p
            className={
              state.statusTone === "fail"
                ? dockStyles["dock-error-copy"]
                : styles["tools-pass-note"]
            }
            role="status"
          >
            {state.statusMessage}
          </p>
        ) : null}
        <p className={styles["tools-note"]}>{t("studio.toolsLightnessOnlyNote")}</p>
      </div>

      <div className={styles["tools-btn-row"]}>
        <Button
          variant="primary"
          size="sm"
          className={styles["tools-primary-btn"]}
          disabled={!state.canApply}
          onClick={tools.fixContrast}
        >
          {state.buttonLabel}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className={styles["tools-secondary-btn"]}
          disabled={!history.canUndo}
          onClick={history.undo}
        >
          {t("action.undo")}
        </Button>
      </div>
    </section>
  );
}

function SyntaxSeparation({ t, theme, tools }: Pick<Props, "t" | "theme" | "tools">) {
  const { pair } = tools;
  const closest = useMemo(
    () =>
      TOKEN_PAIRS.map(([roleA, roleB]) => {
        const colorA = theme.tokens[roleA].color;
        const colorB = theme.tokens[roleB].color;
        const deltaE = oklchDistance(colorA, colorB) * 100;
        return { roleA, roleB, colorA, colorB, deltaE, isClose: deltaE < 6.0 };
      })
        .sort((a, b) => a.deltaE - b.deltaE)
        .slice(0, 3),
    [theme],
  );
  const closeCount = closest.filter((row) => row.isClose).length;
  return (
    <section className={`${styles["tools-col"]} ${styles["tools-col-divider"]}`}>
      <div className={styles["tools-col-head"]}>
        <span className={dockStyles["dock-panel-kicker"]}>{t("studio.toolsSeparationTitle")}</span>
        <span className={styles["tools-meta-hint"]}>
          {closeCount === 0
            ? t("studio.toolsClosestOk")
            : t("studio.toolsCloseCount", { count: closeCount })}
        </span>
      </div>

      <div className={styles["tools-sep-list"]}>
        {closest.map((row) => (
          <div
            key={`${row.roleA}-${row.roleB}`}
            className={styles["tools-sep-row"]}
            title={`OKLab ΔE ${row.deltaE.toFixed(1)}`}
          >
            <span className={styles["tools-sep-pair"]}>
              <span className={styles["tools-twin-dots"]} aria-hidden="true">
                <i style={{ background: row.colorA }} />
                <i style={{ background: row.colorB }} />
              </span>
              <span>
                {t(tokenMessageKey(row.roleA))} / {t(tokenMessageKey(row.roleB))}
              </span>
            </span>
            <span className={styles["tools-sep-metrics"]}>
              <code className={styles["tools-sep-de"]}>ΔE {row.deltaE.toFixed(1)}</code>
              <span className={row.isClose ? styles["tools-sep-close"] : styles["tools-sep-clear"]}>
                {row.isClose ? t("studio.toolsClose") : t("studio.toolsClear")}
              </span>
            </span>
          </div>
        ))}
      </div>

      <div className={styles["tools-pair-block"]}>
        <div className={dockStyles["dock-panel-kicker"]}>
          {pair.appearance === "light" ? t("studio.toolsLightPair") : t("studio.toolsDarkPair")}
        </div>
        <div className={styles["tools-pair-row"]}>
          <span
            className={styles["tools-pair-preview"]}
            style={{ background: pair.theme.ui.background }}
            aria-hidden="true"
          >
            {PAIR_SWATCHES.map((key) => (
              <i key={key} style={{ background: pair.theme.tokens[key].color }} />
            ))}
          </span>
          <Button
            variant="secondary"
            size="sm"
            className={styles["tools-full-btn"]}
            disabled={!pair.hasChanges}
            onClick={tools.flipPair}
          >
            {pair.appearance === "light"
              ? t("studio.toolsGenerateLight")
              : t("studio.toolsGenerateDark")}
          </Button>
        </div>
      </div>
    </section>
  );
}

function ColorBlindPreview({
  t,
  theme,
  colorBlindMode,
  onSetColorBlindMode,
}: Pick<Props, "t" | "theme" | "colorBlindMode" | "onSetColorBlindMode">) {
  const { simulated, distinguishable } = useMemo(() => {
    const isNormal = colorBlindMode === "none";
    const simulated = isNormal ? theme : simulateColorBlindTheme(theme, colorBlindMode);
    const apart = TOKEN_PAIRS.filter(
      ([a, b]) => oklchDistance(simulated.tokens[a].color, simulated.tokens[b].color) >= 0.055,
    ).length;
    const conflicts = isNormal ? [] : analyzeColorBlindConflicts(theme, colorBlindMode).conflicts;
    const severe = conflicts.filter((conflict) => conflict.severity === "high").length;
    return {
      simulated,
      distinguishable: Math.min(apart, Math.max(0, TOKEN_PAIRS.length - severe)),
    };
  }, [colorBlindMode, theme]);
  return (
    <section className={`${styles["tools-col"]} ${styles["tools-col-divider"]}`}>
      <div className={styles["tools-col-head"]}>
        <span className={dockStyles["dock-panel-kicker"]}>{t("studio.toolsColorblindTitle")}</span>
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
            onClick={() => onSetColorBlindMode(mode)}
          >
            {t(labelKey)}
          </Button>
        ))}
      </div>
      <div className={styles["tools-cvd-strip"]} aria-hidden="true">
        {tokenKeys.map((key) => (
          <span
            key={`cvd-${key}`}
            className={styles["tools-cvd-swatch"]}
            style={{ background: simulated.tokens[key].color }}
          />
        ))}
      </div>
      <div className={styles["tools-cvd-foot"]}>
        <span>{t("studio.toolsDistinguishable")}</span>
        <strong>{`${distinguishable} / ${TOKEN_PAIRS.length}`}</strong>
      </div>
    </section>
  );
}
