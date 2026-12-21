import { useCallback, useState } from "react";
import { hasPendingStorageMigration, migrateStorage } from "@/shared/infra/storage";
import { tokenMessageKey } from "@/shared/model/i18n";
import type { TokenKey } from "@/shared/model/models";
import { createPanelCompositionParams } from "@/app/panel/panelCompositionInputs";
import { useLocale } from "@/app/locale/useLocale";
import { usePanelComposition } from "@/app/panel/usePanelComposition";
import { usePreviewControls } from "@/app/preview/usePreviewControls";
import { useThemeBuilder } from "@/app/builder/useThemeBuilder";
import { useThemeSelections } from "@/app/selections/useThemeSelections";
import { useTranslator } from "@/app/locale/useTranslator";

export const useAppController = () => {
  const { locale, setLocale } = useLocale();
  const t = useTranslator(locale);
  const builder = useThemeBuilder(t);
  const preview = usePreviewControls({
    setThemePreview: builder.previewSession.setThemePreview,
  });

  const [migrationPending, setMigrationPending] = useState(hasPendingStorageMigration);
  const tokenLabel = useCallback((key: TokenKey) => t(tokenMessageKey(key)), [t]);

  const { setFamousThemeId } = useThemeSelections();

  const { toolbarProps, builderPanelPropsBase, builderPreviewInput, referenceTheme } =
    usePanelComposition(
      createPanelCompositionParams({
        locale,
        setLocale,
        builder,
        preview,
        selections: {
          setFamousThemeId,
        },
        tokenLabel,
        t,
      }),
    );

  return {
    toast: builder.themeState.toast,
    invalidRecipeNotice: builder.invalidRecipeNotice,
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
    isPreviewActive: builder.previewSession.isPreviewActive ?? false,
    t,
    toolbarProps,
    builderPanelPropsBase,
    builderPreviewInput,
    referenceTheme,
  };
};
