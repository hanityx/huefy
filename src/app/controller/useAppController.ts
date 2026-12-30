import { createElement, useState, type ComponentProps } from "react";
import { ExportPanel } from "@/features/export/ExportPanel";
import { hasPendingStorageMigration, migrateStorage } from "@/shared/infra/storage";
import type { Toolbar } from "@/shared/ui";
import { useLocale } from "@/app/locale/useLocale";
import { usePreviewControls } from "@/app/preview/usePreviewControls";
import { useThemeBuilder } from "@/app/builder/useThemeBuilder";
import { useTranslator } from "@/app/locale/useTranslator";

export const useAppController = () => {
  const { locale, setLocale } = useLocale();
  const t = useTranslator(locale);
  const builder = useThemeBuilder(t);
  const preview = usePreviewControls();

  const [migrationPending, setMigrationPending] = useState(hasPendingStorageMigration);

  const toolbarProps: ComponentProps<typeof Toolbar> = {
    t,
    locale,
    onSetLocale: setLocale,
  };

  const exportSlot = createElement(ExportPanel, {
    tone: "default",
    includeMultiTarget: true,
    t,
    onExportThemeJson: builder.exports.exportThemeJson,
    onCopySettings: builder.exports.copyConfig,
    onExportIterm2: builder.exports.exportIterm2,
    onExportWindowsTerminalJson: builder.exports.exportWindowsTerminal,
    onExportAlacrittyToml: builder.exports.exportAlacritty,
    onExportKittyConf: builder.exports.exportKitty,
    onExportTerminalBundle: builder.exports.exportTerminalBundle,
    onExportGhostty: builder.exports.exportGhostty,
    onExportCmux: builder.exports.exportCmux,
    onExportJetBrains: builder.exports.exportJetBrains,
  });

  return {
    persistence: {
      storageError:
        migrationPending || builder.persistence.storageError || preview.previewSaveError,
      retryPersistence: () => {
        if (migrationPending) {
          migrateStorage();
          if (hasPendingStorageMigration()) return;
          setMigrationPending(false);
        }
        if (builder.persistence.storageError) builder.persistence.retryPersistence();
        if (preview.previewSaveError) preview.savePreview();
      },
    },
    t,
    toolbarProps,
    builder,
    preview,
    exportSlot,
  };
};
