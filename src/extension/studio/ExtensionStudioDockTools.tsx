import type { RefObject } from "react";
import type { ColorBlindMode, WcagTargetLevel } from "@/shared/domain/colorEngine";
import type { RecipeRole } from "@/shared/domain/themeRecipe";
import type { FineTuneUiRole } from "@/shared/infra/vscode";
import type { Locale } from "@/shared/model/i18n";
import type { Theme, TokenKey } from "@/shared/model/models";
import type { StudioDraftState } from "@/extension/drafts/studioDraftStore";
import { Button } from "@/shared/ui";
import { ExtensionStudioExportSheet } from "./ExtensionStudioExportSheet";
import { ExtensionStudioFineTuneSheet } from "./ExtensionStudioFineTuneSheet";
import { ExtensionStudioToolsSheet } from "./ExtensionStudioToolsSheet";
import type { ExtSheet, SharedTranslate, StudioTranslate } from "./studioConstants";
import styles from "./ExtensionStudioSheets.module.css";

function DockToolsRail({
  activeSheet,
  sheetId,
  dockRailRef,
  tx,
  sharedT,
  onOpenSheet,
  onCloseSheet,
  onDismissFloatingComposer,
}: {
  activeSheet: ExtSheet | null;
  sheetId: string;
  dockRailRef: RefObject<HTMLDivElement | null>;
  tx: StudioTranslate;
  sharedT: SharedTranslate;
  onOpenSheet: (sheet: ExtSheet, trigger: HTMLElement, fromKeyboard: boolean) => void;
  onCloseSheet: () => void;
  onDismissFloatingComposer: () => void;
}) {
  return (
    <div
      ref={dockRailRef}
      className={styles.dockRail}
      role="toolbar"
      aria-label={sharedT("dock.toolsAria")}
    >
      {(
        [
          ["finetune", tx("sheet.fineTune")],
          ["tools", tx("sheet.tools")],
          ["export", tx("sheet.export")],
        ] as const
      ).map(([id, label]) => (
        <Button
          key={id}
          variant="ghost"
          size="sm"
          aria-expanded={activeSheet === id}
          aria-controls={activeSheet === id ? sheetId : undefined}
          className={`${styles.railBtn} ${activeSheet === id ? styles.railBtnActive : ""}`}
          onClick={(event) => {
            onDismissFloatingComposer();
            if (activeSheet === id) onCloseSheet();
            else onOpenSheet(id, event.currentTarget, event.detail === 0);
          }}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}

type ExtensionStudioDockToolsProps = {
  activeSheet: ExtSheet | null;
  sheetId: string;
  sheetRegionRef: RefObject<HTMLDivElement | null>;
  sheetBodyRef: RefObject<HTMLDivElement | null>;
  dockRailRef: RefObject<HTMLDivElement | null>;
  changedCount: number;
  editingTheme: Theme;
  sourceTheme: Theme;
  cvdSimulatedTheme: Theme;
  changedRoleSet: ReadonlySet<string>;
  hasChangesFromSource: boolean;
  savedVariants: StudioDraftState["savedVariants"];
  activeRoleKey: RecipeRole | null;
  wcagTarget: WcagTargetLevel;
  colorBlindMode: ColorBlindMode;
  locale: Locale;
  tx: StudioTranslate;
  sharedT: SharedTranslate;
  onOpenSheet: (sheet: ExtSheet, trigger: HTMLElement, fromKeyboard: boolean) => void;
  onCloseSheet: () => void;
  onDismissFloatingComposer: () => void;
  onSelectRole: (role: RecipeRole) => void;
  onSetTokenColor: (key: TokenKey, hex: string) => void;
  onSetUiColor: (key: FineTuneUiRole, hex: string) => void;
  onWcagTargetChange: (level: WcagTargetLevel) => void;
  onColorBlindModeChange: (mode: ColorBlindMode) => void;
  onApplyTheme: (theme: Theme) => void;
  onResetToSource: () => void;
  onCopySettings: () => void;
  onCopyThemeJson: () => void;
  onExportDraftJson: () => void;
  onSaveVariant: (name: string) => void;
  onLoadVariant: (id: string) => void;
  onRemoveVariant: (id: string) => void;
};

export function ExtensionStudioDockTools(props: ExtensionStudioDockToolsProps) {
  const { activeSheet, sheetId, sheetRegionRef, sheetBodyRef, changedCount, tx, sharedT } = props;
  const sheetTitle =
    activeSheet === "finetune"
      ? tx("sheet.fineTune")
      : activeSheet === "tools"
        ? tx("sheet.tools")
        : tx("sheet.export");

  return (
    <div className={styles.dockTools}>
      {activeSheet ? (
        <div
          ref={sheetRegionRef}
          id={sheetId}
          className={styles.dockSheet}
          role="region"
          aria-label={sheetTitle}
        >
          <div className={styles.dockSheetHead}>
            <span className={styles.dockSheetTitle}>
              {sheetTitle}
              {activeSheet === "export" && changedCount > 0 && ` · ${sharedT("studio.edited")}`}
            </span>
            <div className={styles.dockSheetHeadRight}>
              <Button
                variant="ghost"
                size="sm"
                className={styles.dockSheetClose}
                aria-label={sharedT("dock.closePanel")}
                onClick={props.onCloseSheet}
              >
                ×
              </Button>
            </div>
          </div>

          <div ref={sheetBodyRef} className={styles.dockSheetBody}>
            {activeSheet === "finetune" ? (
              <ExtensionStudioFineTuneSheet
                editingTheme={props.editingTheme}
                sourceTheme={props.sourceTheme}
                changedRoleSet={props.changedRoleSet}
                activeRoleKey={props.activeRoleKey}
                onSelectRole={props.onSelectRole}
                onSetTokenColor={props.onSetTokenColor}
                onSetUiColor={props.onSetUiColor}
                tx={tx}
                sharedT={sharedT}
              />
            ) : null}

            {activeSheet === "tools" ? (
              <ExtensionStudioToolsSheet
                editingTheme={props.editingTheme}
                cvdSimulatedTheme={props.cvdSimulatedTheme}
                hasChangesFromSource={props.hasChangesFromSource}
                wcagTarget={props.wcagTarget}
                colorBlindMode={props.colorBlindMode}
                locale={props.locale}
                tx={tx}
                sharedT={sharedT}
                onWcagTargetChange={props.onWcagTargetChange}
                onColorBlindModeChange={props.onColorBlindModeChange}
                onApplyTheme={props.onApplyTheme}
                onResetToSource={props.onResetToSource}
              />
            ) : null}

            {activeSheet === "export" ? (
              <ExtensionStudioExportSheet
                editingThemeName={props.editingTheme.name}
                savedVariants={props.savedVariants}
                tx={tx}
                sharedT={sharedT}
                onCopySettings={props.onCopySettings}
                onCopyThemeJson={props.onCopyThemeJson}
                onExportDraftJson={props.onExportDraftJson}
                onSaveVariant={props.onSaveVariant}
                onLoadVariant={props.onLoadVariant}
                onRemoveVariant={props.onRemoveVariant}
              />
            ) : null}
          </div>
        </div>
      ) : null}

      <DockToolsRail
        activeSheet={activeSheet}
        sheetId={sheetId}
        dockRailRef={props.dockRailRef}
        tx={tx}
        sharedT={sharedT}
        onOpenSheet={props.onOpenSheet}
        onCloseSheet={props.onCloseSheet}
        onDismissFloatingComposer={props.onDismissFloatingComposer}
      />
    </div>
  );
}
