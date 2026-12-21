import { Suspense, lazy, useMemo, useState, type MouseEvent } from "react";
import styles from "./../App.module.css";
import type { useAppController } from "@/app/controller/useAppController";
import {
  buildFeedHref,
  buildHomeHref,
  buildStudioHref,
  navigateProductHref,
} from "@/product/productRoute";
import { revalidatePreloadedAssets, withPreloadRecovery } from "@/app/revalidatePreloadedAssets";
import {
  isDarkColor,
  simulateColorBlindTheme,
  type ColorBlindMode,
} from "@/shared/domain/colorEngine";
import { getChangedFineTuneRoles } from "@/shared/infra/vscode";
import { type Theme, type ThemeAppearance } from "@/shared/model/models";
import { type PreviewLanguage } from "@/shared/model/preview";
import { type MessageKey } from "@/shared/model/i18n";
import { Button, ErrorBoundary, Toast, Toolbar, VscodePreviewShell } from "@/shared/ui";

const EditorPreview = lazy(
  withPreloadRecovery(() => import("../../features/editor/EditorPreview")),
);
const BuilderPanel = lazy(
  withPreloadRecovery(() =>
    import("../../features/builder/BuilderPanel").then((module) => ({
      default: module.BuilderPanel,
    })),
  ),
);

type AppShellProps = ReturnType<typeof useAppController>;

const renderPreview = (
  activeTheme: Theme,
  previewText: string,
  previewLanguage: PreviewLanguage,
  previewFileName: string,
  loadingText: string,
  title: string,
  t: (key: MessageKey, params?: Record<string, string | number>) => string,
  options?: {
    editable?: boolean;
    onChange?: (value: string) => void;
    onSelectEditorFont?: (fontFamily: string) => void;
    enableTerminalView?: boolean;
    hideWorkbenchSidebar?: boolean;
    subtitle?: string;
    editorAriaLabel?: string;
    isLivePreview?: boolean;
  },
) => (
  <VscodePreviewShell
    theme={activeTheme}
    previewLanguage={previewLanguage}
    previewFileName={previewFileName}
    previewTitle={title}
    previewSubtitle={options?.subtitle ?? t("preview.shell.subtitle")}
    hideWorkbenchSidebar={options?.hideWorkbenchSidebar}
    editorFontLabel={t("uiBase.editorFontFamily")}
    localFontBadge={t("studio.fontLocalBadge")}
    onSelectEditorFont={options?.onSelectEditorFont}
    enableTerminalView={options?.enableTerminalView}
    terminalTabLabel={t("export.category.terminal")}
    terminalPreviewAriaLabel={t("preview.terminalTitle")}
    viewTabsAriaLabel={t("preview.shell.viewTabsAria")}
    labels={{
      explorer: t("preview.shell.explorer"),
      commandPalette: t("preview.shell.commandPalette"),
      liveBadge: t("preview.shell.liveBadge"),
      diffFile: t("preview.shell.diffFile"),
      problems: t("preview.shell.problems"),
      output: t("preview.shell.output"),
      terminal: t("preview.shell.terminal"),
      watchMode: t("preview.shell.watchMode"),
    }}
  >
    <Suspense fallback={<div className={styles["editor-fallback"]} />}>
      <EditorPreview
        value={previewText}
        language={previewLanguage}
        readOnly={!options?.editable}
        isLivePreview={options?.isLivePreview}
        onChange={options?.onChange}
        theme={activeTheme}
        className={styles["editor-preview"]}
        ariaLabel={options?.editorAriaLabel}
        keyboardLabel={`${t("disclosure.quick")} · ${options?.editorAriaLabel ?? title}`}
        loadingText={loadingText}
        unavailableText={t("preview.unavailable")}
      />
    </Suspense>
  </VscodePreviewShell>
);

export function AppShell({
  toast,
  invalidRecipeNotice,
  persistence,
  isPreviewActive = false,
  t,
  toolbarProps,
  builderPanelPropsBase,
  builderPreviewInput,
  referenceTheme,
}: AppShellProps) {
  const [compareMode, setCompareMode] = useState<"edited" | "original">("edited");
  const [colorBlindMode, setColorBlindMode] = useState<ColorBlindMode>("none");
  const [appearanceOverride, setAppearanceOverride] = useState<ThemeAppearance | null>(null);
  const [isComposerPreviewActive, setIsComposerPreviewActive] = useState(false);

  const detectedAppearance: ThemeAppearance = isDarkColor(builderPreviewInput.theme.ui.background)
    ? "dark"
    : "light";
  const activeAppearance = appearanceOverride ?? detectedAppearance;

  const changedRoleCount = useMemo(
    () => getChangedFineTuneRoles(referenceTheme, builderPreviewInput.theme).length,
    [builderPreviewInput.theme, referenceTheme],
  );

  const activePreviewTheme = useMemo(() => {
    const base = compareMode === "original" ? referenceTheme : builderPreviewInput.theme;
    return colorBlindMode === "none" ? base : simulateColorBlindTheme(base, colorBlindMode);
  }, [builderPreviewInput.theme, colorBlindMode, compareMode, referenceTheme]);

  const openSourcesSheet = (event: MouseEvent<HTMLButtonElement>) => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(
      new CustomEvent("huefy:open-dock", {
        detail: { target: "themes", opener: event.currentTarget, keyboard: event.detail === 0 },
      }),
    );
  };

  const builderPreview = renderPreview(
    activePreviewTheme,
    builderPreviewInput.previewText,
    builderPreviewInput.previewLanguage,
    builderPreviewInput.previewFileName,
    t("preview.loading"),
    activePreviewTheme.name,
    t,
    {
      editable: compareMode === "edited",
      isLivePreview: compareMode === "edited" && (isPreviewActive || isComposerPreviewActive),
      onChange: builderPanelPropsBase.onSetPreviewText,
      onSelectEditorFont: (fontFamily) =>
        builderPanelPropsBase.onSetTypographyValue("editorFontFamily", fontFamily),
      enableTerminalView: true,
      subtitle: "",
      editorAriaLabel: t("preview.builderTitle"),
    },
  );

  const historyCount = builderPanelPropsBase.historyCount ?? 0;
  const futureCount = builderPanelPropsBase.futureCount ?? 0;

  const topbarLeftExtra = (
    <Button
      variant="ghost"
      size="sm"
      className={styles["base-trigger"]}
      onClick={openSourcesSheet}
      aria-label={t("studio.baseTriggerAria")}
    >
      <strong className={styles["base-trigger-name"]}>{referenceTheme.name}</strong>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
        <path
          d="M2.2 3.8 5 6.6l2.8-2.8"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </Button>
  );

  const topbarRightExtra = (
    <>
      <div className={styles["topbar-history"]}>
        <Button
          variant="ghost"
          size="sm"
          className={styles["icon-btn"]}
          disabled={historyCount === 0}
          onClick={builderPanelPropsBase.onUndo}
          aria-label={t("action.undo")}
          title={t("action.undo")}
        >
          <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
            <path
              d="M4.5 4.2 2 6.7l2.5 2.5M2.4 6.7h6.1a3.2 3.2 0 1 1 0 6.4H6.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className={styles["icon-btn"]}
          disabled={futureCount === 0}
          onClick={builderPanelPropsBase.onRedo}
          aria-label={t("action.redo")}
          title={t("action.redo")}
        >
          <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
            <path
              d="M9.5 4.2 12 6.7 9.5 9.2M11.6 6.7H5.5a3.2 3.2 0 1 0 0 6.4h2"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </Button>
      </div>
      <span className={styles["topbar-sep"]} aria-hidden="true" />
      <div className={styles["ab-segmented"]} role="group" aria-label={t("studio.compareAria")}>
        <Button
          variant="ghost"
          size="sm"
          className={`${styles["ab-btn"]} ${
            compareMode === "original" ? styles["ab-btn-active"] : ""
          }`}
          aria-pressed={compareMode === "original"}
          onClick={() => setCompareMode("original")}
        >
          {t("studio.original")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className={`${styles["ab-btn"]} ${
            changedRoleCount > 0 ? styles["ab-btn-edited"] : ""
          } ${compareMode === "edited" ? styles["ab-btn-active"] : ""}`}
          aria-pressed={compareMode === "edited"}
          onClick={() => setCompareMode("edited")}
        >
          <span>{t("studio.edited")}</span>
          {changedRoleCount > 0 ? (
            <span className={styles["ab-badge"]}>{changedRoleCount}</span>
          ) : null}
        </Button>
      </div>
    </>
  );

  const browserRoutes = {
    home: buildHomeHref(),
    feed: buildFeedHref(),
    studio: buildStudioHref(),
  };

  return (
    <ErrorBoundary
      title={t("errorBoundary.title")}
      message={t("errorBoundary.message")}
      actionLabel={t("errorBoundary.reload")}
      beforeReload={revalidatePreloadedAssets}
    >
      <div className={styles.page} data-theme={activeAppearance}>
        <Toast className={styles.toast} message={toast.message} visible={toast.visible} />
        <Toolbar
          {...toolbarProps}
          currentView="studio"
          browserRoutes={browserRoutes}
          leftExtra={topbarLeftExtra}
          rightExtra={topbarRightExtra}
        />

        {invalidRecipeNotice?.visible ? (
          <div
            className={styles["storage-banner"]}
            role="alert"
            data-testid="invalid-recipe-banner"
          >
            <span className={styles["storage-banner-text"]}>
              {t("themeDetail.missingDescription")}
            </span>
            <div className={styles["storage-banner-actions"]}>
              <Button variant="secondary" size="sm" onClick={invalidRecipeNotice.dismiss}>
                {t("studio.portableKeepDraft")}
              </Button>
              <Button
                href={browserRoutes.feed}
                variant="secondary"
                size="sm"
                onClick={(event) => navigateProductHref(event, browserRoutes.feed)}
              >
                {t("themeDetail.backAction")}
              </Button>
            </div>
          </div>
        ) : null}

        {persistence?.storageError ? (
          <div className={styles["storage-banner"]} role="alert">
            <span className={styles["storage-banner-text"]}>{t("studio.storageSaveFailed")}</span>
            <div className={styles["storage-banner-actions"]}>
              <Button variant="secondary" size="sm" onClick={persistence.retryPersistence}>
                {t("studio.actionRetry")}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={builderPanelPropsBase.onExportThemeJson}
              >
                {t("studio.actionExportJson")}
              </Button>
            </div>
          </div>
        ) : null}

        <main className={styles["grid-browser"]}>
          <Suspense fallback={null}>
            <BuilderPanel
              {...builderPanelPropsBase}
              referenceTheme={referenceTheme}
              comparingOriginal={compareMode === "original"}
              colorBlindMode={colorBlindMode}
              onSetColorBlindMode={setColorBlindMode}
              onAppearanceChange={setAppearanceOverride}
              onPreviewActiveChange={setIsComposerPreviewActive}
              preview={builderPreview}
            />
          </Suspense>
        </main>
      </div>
    </ErrorBoundary>
  );
}
