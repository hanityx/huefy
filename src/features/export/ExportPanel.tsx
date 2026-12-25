import { useEffect, useState } from "react";
import type { MessageKey } from "@/shared/model/i18n";
import { Button, SelectField } from "@/shared/ui";
import styles from "./ExportPanel.module.css";
import {
  CATEGORY_KEYS,
  EXPORT_FORMATS,
  type ExportFormat,
  type ExportHandlers,
  FORMAT_CATEGORY,
  FORMAT_HELPER_KEYS,
  FORMAT_KEYS,
  FORMAT_PRIMARY_ACTION,
  FORMAT_PRIMARY_LABEL_KEYS,
  PRODUCT_EXPORT_FORMATS,
  loadExportFormatPreference,
  loadProductExportFormatPreference,
  resolveExportFormat,
  resolveProductExportFormat,
  saveExportFormatPreference,
  saveProductExportFormatPreference,
  triggerExportByFormat,
} from "@/features/export/exportFormats";

type ExportPanelProps = ExportHandlers & {
  tone?: "default" | "subtle" | "compact";
  includeMultiTarget?: boolean;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
};

export function ExportPanel({
  tone = "default",
  includeMultiTarget = false,
  t,
  onExportThemeJson,
  onCopySettings,
  onExportIterm2,
  onExportWindowsTerminalJson,
  onExportAlacrittyToml,
  onExportKittyConf,
  onExportTerminalBundle,
  onExportGhostty,
  onExportCmux,
  onExportJetBrains,
  onExportNvim,
  onExportNvimInstaller,
}: ExportPanelProps) {
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat>(() =>
    includeMultiTarget ? loadExportFormatPreference() : loadProductExportFormatPreference(),
  );

  const availableFormats: readonly ExportFormat[] = includeMultiTarget
    ? EXPORT_FORMATS
    : PRODUCT_EXPORT_FORMATS;

  const activeFormat: ExportFormat = includeMultiTarget
    ? selectedFormat
    : resolveProductExportFormat(selectedFormat);

  const selectedCategory = FORMAT_CATEGORY[activeFormat];
  const selectedHelperLabel = t(FORMAT_HELPER_KEYS[activeFormat]);
  const selectLabelText = includeMultiTarget
    ? `${t("export.selectFormat")} · ${availableFormats.length}`
    : t("export.selectFormat");
  const destinationLabelText = `${t("export.categoryLabel")} · ${t(CATEGORY_KEYS[selectedCategory])}`;
  const primaryLabel = t(FORMAT_PRIMARY_LABEL_KEYS[activeFormat]);
  const compactPrimaryLabel =
    FORMAT_PRIMARY_ACTION[activeFormat] === "copy"
      ? t("export.compact.copy")
      : t("export.compact.download");
  const actionLabel = tone === "default" ? primaryLabel : compactPrimaryLabel;

  useEffect(() => {
    if (includeMultiTarget) {
      saveExportFormatPreference(activeFormat);
      return;
    }
    saveProductExportFormatPreference(resolveProductExportFormat(activeFormat));
  }, [activeFormat, includeMultiTarget]);

  const runExport = () => {
    triggerExportByFormat(activeFormat, {
      onExportThemeJson,
      onCopySettings,
      onExportIterm2,
      onExportWindowsTerminalJson,
      onExportAlacrittyToml,
      onExportKittyConf,
      onExportTerminalBundle,
      onExportGhostty,
      onExportCmux,
      onExportJetBrains,
      onExportNvim,
      onExportNvimInstaller,
    });
  };

  return (
    <div
      className={`${styles.container} ${
        tone === "subtle" ? styles["container-subtle"] : ""
      } ${tone === "compact" ? styles["container-compact"] : ""}`}
    >
      <section className={styles.card}>
        <div className={styles["workflow-row"]}>
          <SelectField
            label={selectLabelText}
            className={styles.label}
            labelClassName={styles["label-inline"]}
            aria-label={t("export.selectFormat")}
            value={activeFormat}
            onChange={(event) =>
              setSelectedFormat(
                includeMultiTarget
                  ? resolveExportFormat(event.target.value)
                  : resolveProductExportFormat(event.target.value),
              )
            }
          >
            {availableFormats.map((format) => (
              <option key={format} value={format}>
                {t(FORMAT_KEYS[format])}
              </option>
            ))}
          </SelectField>
          <div className={styles.summary}>
            <span className={styles["category-label"]}>{destinationLabelText}</span>
            <p className={styles["format-label"]}>{selectedHelperLabel}</p>
          </div>
          <div className={styles.actions}>
            <span className={styles["category-label"]}>{compactPrimaryLabel}</span>
            <Button
              variant="primary"
              size="sm"
              className={`${styles.button} ${styles.primary}`}
              onClick={runExport}
              title={primaryLabel}
            >
              {actionLabel}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
