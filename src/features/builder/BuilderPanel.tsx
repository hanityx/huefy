// The web Studio: pick colors, start from a sample or file, fine-tune, check and export.
// Starts here; this file only places the parts and holds what they share. To change:
// - picking colors: BuilderComposer, composer/ - samples, import, pins: useBuilderSources, BuilderSourcesSheet
// - role list: BuilderFineTunePanel - contrast, pair, color-blind: usePaletteToolPreviews, BuilderPaletteTools
// - dock, focus: BuilderStudioDock, useBuilderStudioLayout - phone: BuilderMobileSheet - feed: useStudioPublish
// Values come from src/app; BuilderPanel.types says what each group is.
import { useMemo, useRef, useState } from "react";
import { PreviewTokenSelection } from "@/features/editor/previewTokenSelection";
import type { ComposerPalette } from "@/shared/domain/composerPalette";
import type { RecipeRole } from "@/shared/domain/themeRecipe";
import { getChangedFineTuneRoles } from "@/shared/infra/vscode";
import { isTokenRole } from "@/shared/model/models";
import { cn } from "@/shared/ui";
import styles from "./BuilderPanel.module.css";
import responsiveStyles from "./BuilderDockResponsive.module.css";
import dockStyles from "./BuilderStudioDock.module.css";
import type { BuilderPanelProps } from "./BuilderPanel.types";
import { BuilderSourcesSheet } from "./BuilderSourcesSheet";
import { BuilderComposer } from "./BuilderComposer";
import { BuilderMobileSheet } from "./BuilderMobileSheet";
import { BuilderStudioDock } from "./BuilderStudioDock";
import { BuilderFineTunePanel } from "./BuilderFineTunePanel";
import { BuilderPaletteTools } from "./BuilderPaletteTools";
import { PortableSourceControls } from "./PortableSourceControls";
import { useBuilderSources } from "./useBuilderSources";
import { useBuilderStudioLayout } from "./useBuilderStudioLayout";
import { usePaletteTools } from "./usePaletteToolPreviews";
import { usePortableSourceReconnect } from "./usePortableSourceReconnect";
import { useStudioPublish } from "./useStudioPublish";

export function BuilderPanel(props: BuilderPanelProps) {
  const { t, theme, reference, samples, portableSource, preview, exportSlot } = props;
  const { dock, composerFloating, closeFloatingComposer, mobileTab, setMobileTab, mobileTabsRef } =
    useBuilderStudioLayout();
  const { dockSheet } = dock;
  const reconnect = usePortableSourceReconnect(portableSource);
  const sources = useBuilderSources(props);

  // The composer fills these, so Tools and the phone buttons act through it.
  const copyRecipeRef = useRef<() => Promise<boolean>>(null);
  const applyPaletteRef = useRef<(palette: ComposerPalette) => void>(null);
  const tools = usePaletteTools(props, applyPaletteRef);
  const sourceName = portableSource.active ? (portableSource.sourceName ?? theme.name) : undefined;
  const { publish, publishRef, publicationUI } = useStudioPublish(t, sourceName);

  const [activeRoleKey, setActiveRoleKey] = useState<RecipeRole | null>(null);
  const selectRole = (role: RecipeRole | null) => {
    setActiveRoleKey(role);
    if (role && isTokenRole(role)) samples.setActiveTokenKey(role);
  };
  const changedRoleSet = useMemo(
    () => new Set(getChangedFineTuneRoles(reference.theme, theme)),
    [reference.theme, theme],
  );
  const sourcesSheet = <BuilderSourcesSheet t={t} sources={sources} samples={samples} />;

  return (
    <section className={styles.panel}>
      <div
        className={cn(
          styles.workspace,
          responsiveStyles.workspace,
          dockStyles.workspace,
          styles["layout-dock"],
          responsiveStyles["layout-dock"],
          dockStyles["layout-dock"],
          dockSheet && responsiveStyles["layout-dock-sheet-open"],
          composerFloating && styles["layout-dock-composer-floating"],
          composerFloating && responsiveStyles["layout-dock-composer-floating"],
          composerFloating && dockStyles["layout-dock-composer-floating"],
          mobileTab === "preview" && responsiveStyles["layout-mobile-preview"],
        )}
      >
        <div className={styles["workspace-main"]}>
          <div className={cn(styles["browser-shell"], responsiveStyles["browser-shell"])}>
            <div className={cn(styles["browser-stage"], responsiveStyles["browser-stage"])}>
              <BuilderComposer
                {...props}
                sources={sources}
                editedCount={changedRoleSet.size}
                activeRoleKey={activeRoleKey}
                onSelectRole={selectRole}
                portableSourceName={sourceName}
                publish={publish}
                publishRef={publishRef}
                copyRecipeRef={copyRecipeRef}
                applyPaletteRef={applyPaletteRef}
                floating={composerFloating}
                onCloseFloating={closeFloatingComposer}
              />
              {publicationUI}
              <div className={cn(styles.card, styles["code-card"])}>
                <PreviewTokenSelection value={selectRole}>{preview}</PreviewTokenSelection>
              </div>
            </div>

            <BuilderMobileSheet
              {...props}
              mobileTab={mobileTab}
              setMobileTab={setMobileTab}
              mobileTabsRef={mobileTabsRef}
              sources={sourcesSheet}
              reconnect={reconnect}
              tools={tools}
              copyRecipeRef={copyRecipeRef}
              onPublish={publish ? () => publishRef.current?.() : undefined}
            />
          </div>

          <BuilderStudioDock t={t} theme={theme} editedCount={changedRoleSet.size} {...dock}>
            {dockSheet === "themes" && sourcesSheet}
            {dockSheet === "adjust" && (
              <>
                <PortableSourceControls t={t} source={portableSource} reconnect={reconnect} />
                <BuilderFineTunePanel
                  {...props}
                  original={reference.theme}
                  changedRoleSet={changedRoleSet}
                  activeRoleKey={activeRoleKey}
                  handleSelectRole={selectRole}
                />
              </>
            )}
            {dockSheet === "tools" && <BuilderPaletteTools {...props} tools={tools} />}
            {dockSheet === "export" && (
              <div className={dockStyles["dock-export-panel"]}>{exportSlot}</div>
            )}
          </BuilderStudioDock>
        </div>
      </div>
    </section>
  );
}
