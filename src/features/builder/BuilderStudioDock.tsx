import type { ReactNode } from "react";
import { getContrastRatio } from "@/shared/domain/colorEngine";
import { tokenKeys, type Theme } from "@/shared/model/models";
import { Button } from "@/shared/ui";
import type { BuilderPanelProps } from "./BuilderPanel.types";
import type { DockSheet, useBuilderStudioLayout } from "./useBuilderStudioLayout";
import styles from "./BuilderStudioDock.module.css";

const dockTabId = (sheet: DockSheet) => `huefy-dock-tab-${sheet}`;
const dockSheetId = (sheet: DockSheet) => `huefy-dock-sheet-${sheet}`;
const countBelowAa = ({ ui, tokens }: Theme) =>
  [ui.foreground, ...tokenKeys.map((key) => tokens[key].color)].filter(
    (color) => getContrastRatio(color, ui.background) < 4.5,
  ).length;

type DockProps = Pick<BuilderPanelProps, "t" | "theme"> &
  ReturnType<typeof useBuilderStudioLayout>["dock"] & {
    editedCount: number;
    children: ReactNode;
  };

export function BuilderStudioDock({
  t,
  editedCount,
  theme,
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
                      belowAa: countBelowAa(theme),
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
