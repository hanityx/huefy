import {
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { deriveAnsiPalette } from "@/shared/domain/ansiPalette";
import { findMinimalContrastHex } from "@/shared/domain/colorEngine";
import { type PreviewLanguage } from "@/shared/model/preview";
import { mutedForeground, type Theme } from "@/shared/model/models";
import styles from "./VscodePreviewShell.module.css";
import { toFileBaseName } from "@/shared/infra/fileName";
import { buildWorkbenchColorCustomizations } from "@/shared/infra/vscodePayload";
import { Button } from "@/shared/ui/Button";
import { cn } from "@/shared/ui/cn";
import { EditorFontSwitcher } from "@/shared/ui/EditorFontSwitcher";
import { TerminalPreviewCanvas } from "@/shared/ui/TerminalPreviewCanvas";
import { buildTerminalCssVariables } from "@/shared/ui/terminalPreviewVars";

type PreviewSurfaceView = "editor" | "terminal";

type VscodePreviewShellProps = {
  theme: Theme;
  previewLanguage: PreviewLanguage;
  previewFileName?: string;
  previewTitle: string;
  previewSubtitle: string;
  labels: {
    explorer: string;
    commandPalette: string;
    liveBadge: string;
    diffFile: string;
    problems: string;
    output: string;
    terminal: string;
    watchMode: string;
  };
  editorFontLabel?: string;
  localFontBadge?: string;
  onSelectEditorFont?: (fontFamily: string) => void;
  enableTerminalView?: boolean;
  terminalTabLabel?: string;
  terminalPreviewAriaLabel?: string;
  viewTabsAriaLabel?: string;
  children: ReactNode;
  hideWorkbenchSidebar?: boolean;
};

const extensionByLanguage: Record<PreviewLanguage, string> = {
  js: "js",
  jsx: "jsx",
  ts: "ts",
  tsx: "tsx",
  json: "json",
  css: "css",
  python: "py",
  markdown: "md",
  html: "html",
  shell: "sh",
  yaml: "yml",
  sql: "sql",
  text: "txt",
};

const languageDisplayName: Record<PreviewLanguage, string> = {
  js: "JavaScript",
  jsx: "JSX",
  ts: "TypeScript",
  tsx: "TSX",
  json: "JSON",
  css: "CSS",
  python: "Python",
  markdown: "Markdown",
  html: "HTML",
  shell: "Shell",
  yaml: "YAML",
  sql: "SQL",
  text: "Plain Text",
};

const secondaryFileByLanguage: Record<PreviewLanguage, string> = {
  js: "router.js",
  jsx: "statusCard.jsx",
  ts: "router.go",
  tsx: "statusCard.tsx",
  json: "theme.json",
  css: "tokens.css",
  python: "worker.py",
  markdown: "notes.md",
  html: "index.html",
  shell: "check.sh",
  yaml: "config.yml",
  sql: "queries.sql",
  text: "notes.txt",
};

const tertiaryFileByLanguage: Record<PreviewLanguage, string> = {
  js: "cache.js",
  jsx: "panel.jsx",
  ts: "cache.rs",
  tsx: "panel.tsx",
  json: "settings.json",
  css: "layout.css",
  python: "retry.py",
  markdown: "readme.md",
  html: "meta.html",
  shell: "build.sh",
  yaml: "pipeline.yml",
  sql: "schema.sql",
  text: "changelog.txt",
};

export const VscodePreviewShell = ({
  theme,
  previewLanguage,
  previewFileName,
  editorFontLabel = "Editor font",
  localFontBadge,
  onSelectEditorFont,
  enableTerminalView = false,
  terminalTabLabel = "Terminal",
  terminalPreviewAriaLabel = "Terminal live preview",
  viewTabsAriaLabel = "Preview view",
  children,
}: VscodePreviewShellProps) => {
  const [activeView, setActiveView] = useState<PreviewSurfaceView>("editor");
  const currentView: PreviewSurfaceView = enableTerminalView ? activeView : "editor";
  const tabGroupRef = useRef<HTMLDivElement>(null);
  const tabsBaseId = useId();
  const editorTabId = `${tabsBaseId}-tab-editor`;
  const terminalTabId = `${tabsBaseId}-tab-terminal`;
  const editorPanelId = `${tabsBaseId}-panel-editor`;
  const terminalPanelId = `${tabsBaseId}-panel-terminal`;

  const baseName = toFileBaseName(theme.name);
  const primaryFile =
    previewFileName?.trim() || `${baseName}.${extensionByLanguage[previewLanguage]}`;
  const secondaryFile = secondaryFileByLanguage[previewLanguage];
  const tertiaryFile = tertiaryFileByLanguage[previewLanguage];
  const wb = buildWorkbenchColorCustomizations(theme);
  const ansiPalette = deriveAnsiPalette(theme);

  const selectViewAndFocus = (nextView: PreviewSurfaceView) => {
    setActiveView(nextView);
    const selector =
      nextView === "editor"
        ? '[data-testid="preview-tab-editor"]'
        : '[data-testid="preview-tab-terminal"]';
    tabGroupRef.current?.querySelector<HTMLButtonElement>(selector)?.focus();
  };

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    let nextView: PreviewSurfaceView | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      nextView = currentView === "editor" ? "terminal" : "editor";
    } else if (event.key === "Home") {
      nextView = "editor";
    } else if (event.key === "End") {
      nextView = "terminal";
    }
    if (!nextView) return;
    event.preventDefault();
    selectViewAndFocus(nextView);
  };

  const editorStyle = {
    "--shell-bg": theme.ui.background,
    "--shell-fg": theme.ui.foreground,
    // Language and encoding metadata are chrome, not editor comments.
    "--shell-muted": findMinimalContrastHex(
      mutedForeground(theme),
      wb["editorGroupHeader.tabsBackground"],
      4.5,
    ),
    "--shell-accent": theme.tokens.keyword.color,
    "--shell-selection": theme.ui.selection,
    "--shell-error": theme.tokens.error.color,
    "--shell-string": theme.tokens.string.color,
    "--shell-number": theme.tokens.number.color,
    "--shell-border": wb["sideBar.border"],
    "--shell-tabsheader-bg": wb["editorGroupHeader.tabsBackground"],
    "--shell-tab-active-bg": wb["tab.activeBackground"],
    "--shell-tab-active-fg": wb["tab.activeForeground"],
    "--shell-tab-inactive-bg": wb["tab.inactiveBackground"],
    "--shell-tab-inactive-fg": wb["tab.inactiveForeground"],
    "--shell-font-family": `"${theme.typography.editorFontFamily}", "Geist Mono", "SFMono-Regular", Consolas, monospace`,
    "--shell-font-size": `${theme.typography.editorFontSize}px`,
    "--shell-line-height": String(theme.typography.editorLineHeight),
    "--shell-ligatures": theme.typography.editorLigatures
      ? '"calt" 1, "liga" 1'
      : '"calt" 0, "liga" 0',
    ...buildTerminalCssVariables(theme, ansiPalette),
  } as CSSProperties;

  return (
    <div className={styles.shell} style={editorStyle}>
      <div className={styles.tabs}>
        {enableTerminalView ? (
          <div
            ref={tabGroupRef}
            className={styles.tabGroup}
            role="tablist"
            aria-label={viewTabsAriaLabel}
          >
            <Button
              variant="ghost"
              size="sm"
              id={editorTabId}
              role="tab"
              aria-selected={currentView === "editor"}
              aria-controls={editorPanelId}
              tabIndex={currentView === "editor" ? 0 : -1}
              data-testid="preview-tab-editor"
              className={cn(
                styles.tab,
                styles.tabInteractive,
                currentView === "editor" && styles.tabActive,
              )}
              onClick={() => setActiveView("editor")}
              onKeyDown={handleTabKeyDown}
            >
              {primaryFile}
            </Button>
            <div className={cn(styles.tab, styles.tabSecondary)} aria-hidden="true">
              {secondaryFile}
            </div>
            <div className={cn(styles.tab, styles.tabSecondary)} aria-hidden="true">
              {tertiaryFile}
            </div>
            <span className={styles.tabDivider} aria-hidden="true" />
            <Button
              variant="ghost"
              size="sm"
              id={terminalTabId}
              role="tab"
              aria-selected={currentView === "terminal"}
              aria-controls={terminalPanelId}
              tabIndex={currentView === "terminal" ? 0 : -1}
              data-testid="preview-tab-terminal"
              className={cn(
                styles.tab,
                styles.tabInteractive,
                styles.tabTerminal,
                currentView === "terminal" && styles.tabActive,
              )}
              onClick={() => setActiveView("terminal")}
              onKeyDown={handleTabKeyDown}
            >
              <svg
                className={styles.terminalGlyph}
                width="12"
                height="12"
                viewBox="0 0 12 12"
                aria-hidden="true"
              >
                <path
                  d="M2.2 3.2 5.2 6 2.2 8.8M6.4 8.8h3.4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>{terminalTabLabel}</span>
            </Button>
          </div>
        ) : (
          <div className={styles.tabGroup}>
            <div className={cn(styles.tab, styles.tabActive)}>{primaryFile}</div>
            <div className={cn(styles.tab, styles.tabSecondary)}>{secondaryFile}</div>
            <div className={cn(styles.tab, styles.tabSecondary)}>{tertiaryFile}</div>
          </div>
        )}

        <div className={styles.tabControls}>
          {onSelectEditorFont ? (
            <EditorFontSwitcher
              value={theme.typography.editorFontFamily}
              label={editorFontLabel}
              localBadgeLabel={localFontBadge}
              onSelectFont={onSelectEditorFont}
            />
          ) : null}
          <div className={styles.langMeta}>
            {onSelectEditorFont ? <span className={styles.metaDivider} aria-hidden="true" /> : null}
            {currentView === "terminal" ? (
              <>
                <span className={styles.langLabel}>zsh</span>
                <span className={styles.langSpec}>ANSI 16</span>
              </>
            ) : (
              <>
                <span className={styles.langLabel}>{languageDisplayName[previewLanguage]}</span>
                <span className={styles.langSpec}>UTF-8</span>
                <span className={styles.langSpec}>LF</span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className={styles.editorSlot}>
        <div
          id={enableTerminalView ? editorPanelId : undefined}
          role={enableTerminalView ? "tabpanel" : undefined}
          aria-labelledby={enableTerminalView ? editorTabId : undefined}
          hidden={currentView === "terminal"}
          className={cn(styles.editorInner, currentView === "terminal" && styles.viewHidden)}
        >
          {children}
        </div>
        {enableTerminalView ? (
          <div
            id={terminalPanelId}
            role="tabpanel"
            aria-labelledby={terminalTabId}
            hidden={currentView !== "terminal"}
            className={cn(styles.terminalPanel, currentView !== "terminal" && styles.viewHidden)}
          >
            {currentView === "terminal" ? (
              <TerminalPreviewCanvas
                theme={theme}
                palette={ansiPalette}
                ariaLabel={terminalPreviewAriaLabel}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
};
