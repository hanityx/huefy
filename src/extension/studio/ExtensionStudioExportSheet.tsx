import {
  MAX_STUDIO_SAVED_VARIANTS,
  type StudioDraftState,
} from "@/extension/drafts/studioDraftStore";
import { Button } from "@/shared/ui";
import { nextVariantName, type SharedTranslate, type StudioTranslate } from "./studioConstants";
import sheetStyles from "./ExtensionStudioSheets.module.css";
import styles from "./ExtensionStudioToolsSheet.module.css";

type ExtensionStudioExportSheetProps = {
  editingThemeName: string;
  savedVariants: StudioDraftState["savedVariants"];
  tx: StudioTranslate;
  sharedT: SharedTranslate;
  onCopySettings: () => void;
  onCopyThemeJson: () => void;
  onExportDraftJson: () => void;
  onSaveVariant: (name: string) => void;
  onLoadVariant: (id: string) => void;
  onRemoveVariant: (id: string) => void;
};

export function ExtensionStudioExportSheet({
  editingThemeName,
  savedVariants,
  tx,
  sharedT,
  onCopySettings,
  onCopyThemeJson,
  onExportDraftJson,
  onSaveVariant,
  onLoadVariant,
  onRemoveVariant,
}: ExtensionStudioExportSheetProps) {
  return (
    <div className={styles.exportSheet}>
      <section className={styles.exportCol}>
        <span className={sheetStyles.kicker}>{tx("sheet.export")}</span>
        <div className={styles.exportBtnList}>
          <Button
            variant="secondary"
            size="sm"
            className={styles.toolsSecondaryBtn}
            onClick={onCopySettings}
          >
            {sharedT("export.primary.settings")}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            className={styles.toolsSecondaryBtn}
            onClick={onCopyThemeJson}
          >
            {sharedT("composer.copyPalette")}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            className={styles.toolsSecondaryBtn}
            onClick={onExportDraftJson}
          >
            {tx("action.exportJson")}
          </Button>
        </div>
      </section>

      <section className={`${styles.exportCol} ${sheetStyles.sheetColDivider}`}>
        <div className={styles.toolsHead}>
          <span className={sheetStyles.kicker}>{tx("variants.title")}</span>
          <Button
            variant="secondary"
            size="sm"
            className={styles.toolsSecondaryBtn}
            disabled={savedVariants.length >= MAX_STUDIO_SAVED_VARIANTS}
            onClick={() => onSaveVariant(nextVariantName(editingThemeName, savedVariants))}
          >
            {tx("variants.save")}
          </Button>
        </div>
        {savedVariants.length === 0 ? (
          <p className={styles.toolsMuted}>{tx("variants.empty")}</p>
        ) : (
          <div className={styles.variantList}>
            {savedVariants.map((variant) => (
              <div key={variant.id} className={styles.variantRow}>
                <Button
                  variant="ghost"
                  size="sm"
                  className={styles.variantLoadBtn}
                  onClick={() => onLoadVariant(variant.id)}
                >
                  {variant.name}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={tx("a11y.removeVariant", { name: variant.name })}
                  onClick={() => onRemoveVariant(variant.id)}
                >
                  ×
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
