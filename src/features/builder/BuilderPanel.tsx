import { themeToComposerPalette, type ComposerPalette } from "@/shared/domain/composerPalette";
import { PortableSourceControls } from "@/features/builder/PortableSourceControls";
import { usePortableSourceReconnect } from "./usePortableSourceReconnect";
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./BuilderPanel.module.css";
import { type BuilderPanelProps } from "@/features/builder/BuilderPanel.types";
import { PreviewTokenSelection } from "@/features/editor/previewTokenSelection";
import { BuilderPreviewCard } from "@/features/builder/BuilderPreviewCard";
import { ColorComposer } from "@/features/builder/ColorComposer";
import { usePaletteToolPreviews } from "@/features/builder/usePaletteToolPreviews";
import {
  BuilderDockExport,
  BuilderDockPinTray,
  BuilderMobileStudioSheet,
  BuilderStudioDock,
} from "./BuilderStudioDock";
import { BuilderFineTunePanel } from "./BuilderFineTunePanel";
import { BuilderPaletteTools } from "./BuilderPaletteTools";
import { useBuilderStudioLayout } from "./useBuilderStudioLayout";
import { useBuilderThemeImport } from "./useBuilderThemeImport";
import { Button, FileField, SelectField, TextAreaField, TextField } from "@/shared/ui";
import {
  detectThemeAppearance,
  getContrastRatio,
  type WcagTargetLevel,
} from "@/shared/domain/colorEngine";
import type { RecipeRole } from "@/shared/domain/themeRecipe";
import { isSameHexColor } from "@/shared/model/hexUtils";
import { getChangedFineTuneRoles, type FineTuneUiRole } from "@/shared/infra/vscode";
import { filterFamousThemes, type FamousThemeAppearanceFilter } from "@/shared/model/famousThemes";
import { resolvePreviewPresetId } from "@/shared/model/preview";
import { useStudioPublish } from "./useStudioPublish";
import { famousThemeNoteMessageKey } from "@/shared/model/i18n";
import { MAX_PIN_COUNT, tokenKeys, type TokenKey } from "@/shared/model/models";
import {
  getFamousThemeName,
  pickFamousThemeSwatches,
  pickThemeSwatches,
} from "@/features/builder/builderPanelThemeItems";

export function BuilderPanel({
  theme,
  referenceTheme,
  comparingOriginal,
  colorBlindMode = "none",
  previewText,
  previewFileName,
  previewPresetId,
  previewPresets,
  famousThemes,
  historyCount,
  pins,
  shortcutsEnabled = true,
  preview,
  exportSlot,
  portableSource,
  tokenLabel,
  t,
  onSetActiveTokenKey,
  onPreviewUiColor,
  onPreviewTokenColor,
  onCommitUiColor,
  onCommitTokenColor,
  onPreviewPalette,
  onCommitThemePreview,
  onPreviewActiveChange,
  onRunGlobalAdjust,
  onUndo,
  onPinCurrent,
  onApplyPin,
  onRemovePin,
  onSetFamousThemeId,
  onApplyPopularTheme,
  onCopyConfig,
  onExportThemeJson,
  onLoadReferenceJson,
  onDiscardPalette,
  onSetColorBlindMode,
  onAppearanceChange,
  onSwitchPreviewPreset,
  onResetPreviewText,
  onSetPreviewText,
}: BuilderPanelProps) {
  const { dock, composerFloating, closeFloatingComposer, mobileTab, setMobileTab, mobileTabsRef } =
    useBuilderStudioLayout();
  const { dockSheet } = dock;
  const reconnect = usePortableSourceReconnect(portableSource);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new Event("huefy:dock-ready"));
    return () => {
      window.dispatchEvent(new Event("huefy:dock-unmounted"));
    };
  }, []);
  const [activeRoleKey, setActiveRoleKey] = useState<RecipeRole | null>(null);
  const [lockedRoles, setLockedRoles] = useState<readonly RecipeRole[]>([]);
  const [wcagTarget, setWcagTarget] = useState<WcagTargetLevel>("AA");
  const [sourceQuery, setSourceQuery] = useState("");
  const [sourceAppearance, setSourceAppearance] = useState<FamousThemeAppearanceFilter>("all");
  const {
    jsonPaste,
    jsonImportError,
    updateJsonPaste,
    importPastedTheme,
    importThemeFile,
    cancelPendingImport,
  } = useBuilderThemeImport({ portableSource, onApplyPopularTheme, onLoadReferenceJson });
  const copyRecipeRef = useRef<() => Promise<boolean>>(null);
  const applyExternalPaletteRef = useRef<(palette: ComposerPalette) => void>(null);
  const sourceName = portableSource?.active ? (portableSource.sourceName ?? theme.name) : undefined;
  const { publish, publishRef, publicationUI } = useStudioPublish(t, sourceName);

  const composerPalette = useMemo(() => themeToComposerPalette(theme), [theme]);
  // Leaving a shared link starts a new session: its parent and locks must not
  // follow a newly imported file, sample or pin until the next reload.
  const inRemix =
    typeof window !== "undefined" && new URLSearchParams(window.location.search).has("recipe");
  const baseCompareTheme = referenceTheme ?? theme;

  const changedRoleSet = useMemo(
    () => new Set(getChangedFineTuneRoles(baseCompareTheme, theme)),
    [baseCompareTheme, theme],
  );
  const basePalette = useMemo(() => themeToComposerPalette(baseCompareTheme), [baseCompareTheme]);
  const canDiscard = changedRoleSet.size > 0 || Object.keys(portableSource?.edits ?? {}).length > 0;

  const toolPreviews = usePaletteToolPreviews(theme, wcagTarget, lockedRoles);
  const {
    contrast: { theme: contrastTheme, fixes: failingFixes },
    pair: { theme: pairedPreview, hasChanges: pairHasChanges },
  } = toolPreviews;

  const belowAaCount = useMemo(() => {
    let count = 0;
    if (getContrastRatio(theme.ui.foreground, theme.ui.background) < 4.5) {
      count += 1;
    }
    for (const key of tokenKeys) {
      if (getContrastRatio(theme.tokens[key].color, theme.ui.background) < 4.5) {
        count += 1;
      }
    }
    return count;
  }, [theme]);

  const handleSelectRole = (role: RecipeRole | null) => {
    setActiveRoleKey(role);
    if (role && (tokenKeys as readonly string[]).includes(role)) {
      onSetActiveTokenKey(role as TokenKey);
    }
  };

  const handleUpdateUiRole = (role: FineTuneUiRole, nextHex: string) => {
    if (isSameHexColor(theme.ui[role], nextHex)) return;
    if (onCommitUiColor) {
      onCommitUiColor(role, nextHex);
      return;
    }
    onPreviewUiColor(role, nextHex);
    onCommitThemePreview();
  };

  const handleUpdateTokenRole = (role: TokenKey, nextHex: string) => {
    if (isSameHexColor(theme.tokens[role].color, nextHex)) return;
    if (onCommitTokenColor) {
      onCommitTokenColor(role, nextHex);
      return;
    }
    onPreviewTokenColor(role, nextHex);
    onCommitThemePreview();
  };

  const commitToolPalette = (palette: ComposerPalette) => {
    if (applyExternalPaletteRef.current) {
      applyExternalPaletteRef.current(palette);
      return;
    }
    onPreviewPalette(palette);
    onCommitThemePreview();
  };

  const handleApplyWcagFix = () => {
    if (failingFixes.length === 0) return;
    commitToolPalette(themeToComposerPalette(contrastTheme));
  };

  const handleFlipPair = () => {
    if (!pairHasChanges) return;
    commitToolPalette(themeToComposerPalette(pairedPreview));
    onAppearanceChange?.(detectThemeAppearance(pairedPreview));
  };

  const dockSheetOpenClass = dockSheet ? styles["layout-dock-sheet-open"] : "";
  const floatingComposerClass = composerFloating ? styles["layout-dock-composer-floating"] : "";
  const mobilePreviewClass = mobileTab === "preview" ? styles["layout-mobile-preview"] : "";

  const mapFamousThemeItem = (themeItem: (typeof famousThemes)[number]) => {
    const active =
      !portableSource?.active && theme.name === getFamousThemeName(themeItem.json, themeItem.label);
    return {
      key: `famous-${themeItem.id}`,
      kind: active ? t("instant.applied") : t("instant.kindLoaded"),
      rankGroup: "loaded" as const,
      label: themeItem.label,
      detail: t(famousThemeNoteMessageKey(themeItem.id)),
      swatches: pickFamousThemeSwatches(themeItem.json),
      active,
      apply: () => {
        onSetFamousThemeId(themeItem.id);
        onApplyPopularTheme(themeItem.json, themeItem.label);
        cancelPendingImport();
        onLoadReferenceJson?.(themeItem.json);
        onAppearanceChange?.(themeItem.appearance);
      },
    };
  };

  const famousThemeItems = famousThemes.map(mapFamousThemeItem);
  const activeFamousItem = famousThemeItems.find((item) => item.active);
  const filteredFamousThemes = useMemo(
    () => filterFamousThemes(famousThemes, sourceQuery, sourceAppearance),
    [famousThemes, sourceQuery, sourceAppearance],
  );
  const filteredFamousThemeItems = filteredFamousThemes.map(mapFamousThemeItem);
  const isSourceFiltered = sourceQuery.trim().length > 0 || sourceAppearance !== "all";
  const sourceCountLabel = isSourceFiltered
    ? `${filteredFamousThemeItems.length} / ${famousThemes.length}`
    : String(famousThemes.length);

  const applyPinnedTheme = (index: number) => {
    // A deliberate palette choice supersedes a file still being read.
    cancelPendingImport();
    onApplyPin(index);
  };

  const visiblePins = pins.slice(0, MAX_PIN_COUNT);
  const pinnedThemeItems = visiblePins.map((pin, index) => {
    const active = theme.name === pin.name;
    return {
      key: `pin-${pin.meta.updatedAt}-${index}`,
      kind: active ? t("instant.applied") : t("instant.kindPinned"),
      rankGroup: "pinned" as const,
      label: pin.name,
      detail: t("instant.savedLocalTheme"),
      swatches: pickThemeSwatches(pin),
      active,
      apply: () => applyPinnedTheme(index),
    };
  });
  const loadedThemeItems = [...famousThemeItems, ...pinnedThemeItems];
  const fastThemeItems = loadedThemeItems.slice(0, 8);

  const renderSourcesContent = () => (
    <div className={styles["dock-theme-panel"]}>
      <section className={styles["dock-panel-section"]}>
        <div className={styles["dock-sources-head"]}>
          <div className={styles["dock-panel-kicker"]}>
            {`${t("reference.popularThemes")} · ${sourceCountLabel}`}
          </div>
          <div
            className={styles["dock-sources-filter"]}
            role="group"
            aria-label={t("composer.appearance")}
          >
            {(
              [
                ["all", t("studio.sourcesFilterAll")],
                ["dark", t("composer.appearanceDark")],
                ["light", t("composer.appearanceLight")],
              ] as const
            ).map(([filterValue, filterLabel]) => (
              <Button
                key={filterValue}
                variant="ghost"
                size="sm"
                className={`${styles["dock-sources-filter-btn"]} ${
                  sourceAppearance === filterValue ? styles["dock-sources-filter-btn-active"] : ""
                }`}
                aria-pressed={sourceAppearance === filterValue}
                onClick={() => setSourceAppearance(filterValue)}
              >
                {filterLabel}
              </Button>
            ))}
          </div>
        </div>
        <div className={styles["dock-theme-search"]}>
          <TextField
            type="search"
            label={t("instant.searchLabel")}
            hideLabel
            aria-label={t("instant.searchLabel")}
            placeholder={t("studio.sourcesSearchPlaceholder")}
            value={sourceQuery}
            onChange={(event) => setSourceQuery(event.target.value)}
            className={styles["dock-theme-search-field"]}
            inputClassName={styles["dock-theme-search-input"]}
          />
        </div>
        <div className={styles["dock-theme-list"]}>
          {filteredFamousThemeItems.length === 0 ? (
            <p className={`${styles["dock-panel-copy"]} ${styles["dock-theme-empty"]}`}>
              {t("instant.empty")}
            </p>
          ) : (
            filteredFamousThemeItems.map((item) => (
              <Button
                key={item.key}
                variant="ghost"
                size="sm"
                className={`${styles["dock-theme-item"]} ${
                  item.active ? styles["dock-theme-item-active"] : ""
                }`}
                aria-current={item.active ? "true" : undefined}
                onClick={item.apply}
              >
                <span className={styles["dock-theme-item-copy"]}>
                  <strong>{item.label}</strong>
                  <small title={item.detail}>{item.detail}</small>
                </span>
                <span className={styles["dock-theme-swatches"]}>
                  {item.swatches.map((color, index) => (
                    <span key={`${item.key}-${color}-${index}`} style={{ background: color }} />
                  ))}
                </span>
              </Button>
            ))
          )}
        </div>
      </section>

      <section className={styles["dock-panel-section"]}>
        <div className={styles["dock-panel-kicker"]}>{t("studio.importHeading")}</div>
        <FileField
          label={t("studio.importFileLabel")}
          hideLabel
          accept=".json,.jsonc,application/json,application/jsonc"
          onChange={(event) => {
            void importThemeFile(event.target.files?.[0] ?? null);
            event.currentTarget.value = "";
          }}
        />
        <TextAreaField
          label={t("studio.importPasteLabel")}
          hideLabel
          rows={3}
          placeholder={t("studio.importPlaceholder")}
          value={jsonPaste}
          onChange={(event) => updateJsonPaste(event.target.value)}
        />
        {jsonImportError ? (
          <p className={styles["dock-error-copy"]} role="alert">
            {t(jsonImportError)}
          </p>
        ) : null}
        <Button
          variant="secondary"
          size="sm"
          className={styles["dock-import-apply"]}
          onClick={() => void importPastedTheme("Imported Theme")}
          disabled={!jsonPaste.trim()}
        >
          {t("studio.importApply")}
        </Button>
      </section>

      <section className={styles["dock-panel-section"]}>
        <div className={styles["dock-pins-section"]}>
          <div className={styles["dock-panel-kicker"]}>
            {pins.length > 0
              ? `${t("browserExplorer.pins")} · ${pins.length}`
              : t("browserExplorer.pins")}
          </div>
          {pins.length === 0 ? (
            <p className={styles["dock-panel-copy"]}>{t("browserExplorer.noPins")}</p>
          ) : (
            <div className={styles["dock-pin-list"]}>
              {visiblePins.map((pin, index) => (
                <div
                  key={`${pin.name}-${pin.meta.updatedAt}-${index}`}
                  className={styles["dock-pin-row"]}
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    className={styles["dock-pin-name"]}
                    onClick={() => applyPinnedTheme(index)}
                  >
                    {pin.name}
                  </Button>
                  <div className={styles["dock-pin-actions"]}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className={styles["dock-pin-delete"]}
                      onClick={() => onRemovePin(index)}
                    >
                      {t("action.deletePin")}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className={styles["dock-samples-section"]}>
          <div className={styles["dock-panel-kicker"]}>{t("browserExplorer.samples")}</div>
          <div className={styles["dock-samples-controls"]}>
            <SelectField
              label={t("browserExplorer.samples")}
              hideLabel
              className={styles["dock-select-row"]}
              aria-label={t("browserExplorer.samples")}
              value={previewPresetId}
              onChange={(event) =>
                onSwitchPreviewPreset(resolvePreviewPresetId(event.target.value))
              }
            >
              {previewPresets.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.fileName}
                </option>
              ))}
            </SelectField>
            <Button
              variant="ghost"
              size="sm"
              className={`${styles["dock-secondary-action"]} ${styles["dock-samples-reset"]}`}
              onClick={onResetPreviewText}
            >
              {t("browserExplorer.resetSnippet")}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );

  return (
    <section className={styles.panel}>
      <div
        className={`${styles.workspace} ${styles["layout-dock"]} ${dockSheetOpenClass} ${floatingComposerClass} ${mobilePreviewClass}`}
      >
        <div className={styles["workspace-main"]}>
          <div className={styles["browser-shell"]}>
            <div className={styles["browser-stage"]}>
              <ColorComposer
                key={inRemix ? "remix" : "local"}
                items={fastThemeItems.slice(0, 4)}
                displayNameOverride={
                  activeFamousItem?.label ?? (theme.name || baseCompareTheme.name)
                }
                portableSourceName={sourceName}
                paletteOverride={composerPalette}
                sourceAppearance={detectThemeAppearance(theme)}
                originalPalette={comparingOriginal ? basePalette : undefined}
                discardTarget={
                  canDiscard
                    ? {
                        name: baseCompareTheme.name,
                        palette: basePalette,
                        restore: onDiscardPalette,
                      }
                    : undefined
                }
                copyRecipeRef={copyRecipeRef}
                applyExternalPaletteRef={applyExternalPaletteRef}
                publish={publish}
                publishRef={publishRef}
                activeRoleKey={activeRoleKey}
                subtitle={
                  changedRoleSet.size > 0
                    ? t(
                        changedRoleSet.size === 1
                          ? "composer.fromBaseEditedOne"
                          : "composer.fromBaseEdited",
                        {
                          name: baseCompareTheme.name,
                          count: changedRoleSet.size,
                        },
                      )
                    : t("composer.fromBase", { name: baseCompareTheme.name })
                }
                onSelectRole={handleSelectRole}
                onLockedRolesChange={setLockedRoles}
                onAppearanceChange={onAppearanceChange}
                onPreviewPalette={onPreviewPalette}
                onCommitThemePreview={onCommitThemePreview}
                onPreviewActiveChange={onPreviewActiveChange}
                onPinCurrent={onPinCurrent}
                pinDisabled={pins.length >= MAX_PIN_COUNT}
                dockPinsSlot={
                  <BuilderDockPinTray
                    t={t}
                    visiblePins={visiblePins}
                    onApplyPin={applyPinnedTheme}
                    onRemovePin={onRemovePin}
                  />
                }
                t={t}
                openFloatingControls
                floatingControlsOpen={composerFloating}
                onCloseFloatingControls={closeFloatingComposer}
                shortcutsEnabled={shortcutsEnabled}
              />
              {publicationUI}
              <BuilderPreviewCard
                theme={theme}
                previewText={previewText}
                previewFileName={previewFileName}
                previewPresetId={previewPresetId}
                previewPresets={previewPresets}
                preview={
                  <PreviewTokenSelection value={handleSelectRole}>{preview}</PreviewTokenSelection>
                }
                t={t}
                onRunGlobalAdjust={onRunGlobalAdjust}
                onSwitchPreviewPreset={onSwitchPreviewPreset}
                onResetPreviewText={onResetPreviewText}
                onSetPreviewText={onSetPreviewText}
                showToolbar={false}
                showDetailsDisclosure={false}
              />
            </div>

            <BuilderMobileStudioSheet
              mobileTab={mobileTab}
              mobileTabsRef={mobileTabsRef}
              setMobileTab={setMobileTab}
              portableSource={portableSource}
              reconnect={reconnect}
              onExportThemeJson={onExportThemeJson}
              colorBlindMode={colorBlindMode}
              onSetColorBlindMode={onSetColorBlindMode}
              onPinCurrent={onPinCurrent}
              copyRecipeRef={copyRecipeRef}
              onPublish={publish ? () => publishRef.current?.() : undefined}
              sources={mobileTab === "sources" ? renderSourcesContent() : null}
              pinDisabled={pins.length >= MAX_PIN_COUNT}
              contrast={toolPreviews.contrast}
              pairHasChanges={pairHasChanges}
              handleApplyWcagFix={handleApplyWcagFix}
              handleFlipPair={handleFlipPair}
              t={t}
            />
          </div>

          <BuilderStudioDock
            t={t}
            editedCount={changedRoleSet.size}
            belowAaCount={belowAaCount}
            {...dock}
          >
            {dockSheet === "themes" && renderSourcesContent()}
            {dockSheet === "adjust" && (
              <>
                {portableSource ? (
                  <PortableSourceControls t={t} source={portableSource} reconnect={reconnect} />
                ) : null}
                <BuilderFineTunePanel
                  theme={theme}
                  baseCompareTheme={baseCompareTheme}
                  changedRoleSet={changedRoleSet}
                  activeRoleKey={activeRoleKey}
                  handleSelectRole={handleSelectRole}
                  handleUpdateUiRole={handleUpdateUiRole}
                  handleUpdateTokenRole={handleUpdateTokenRole}
                  tokenLabel={tokenLabel}
                  t={t}
                />
              </>
            )}
            {dockSheet === "tools" && (
              <BuilderPaletteTools
                theme={theme}
                colorBlindMode={colorBlindMode}
                onSetColorBlindMode={onSetColorBlindMode}
                wcagTarget={wcagTarget}
                setWcagTarget={setWcagTarget}
                previews={toolPreviews}
                handleApplyWcagFix={handleApplyWcagFix}
                handleFlipPair={handleFlipPair}
                historyCount={historyCount}
                onUndo={onUndo}
                tokenLabel={tokenLabel}
                t={t}
              />
            )}
            {dockSheet === "export" && (
              <BuilderDockExport
                t={t}
                exportSlot={exportSlot}
                onExportThemeJson={onExportThemeJson}
                onCopyConfig={onCopyConfig}
              />
            )}
          </BuilderStudioDock>
        </div>
      </div>
    </section>
  );
}
