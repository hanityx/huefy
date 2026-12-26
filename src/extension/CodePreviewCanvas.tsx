import { memo, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { deriveAnsiPalette } from "@/shared/domain/ansiPalette";
import { findMinimalContrastHex, mutedForeground } from "@/shared/domain/colorEngine";
import { tokenKeys, type Theme, type TokenKey } from "@/shared/model/models";
import { Button, TerminalPreviewCanvas, cn } from "@/shared/ui";
import { buildTerminalCssVariables } from "@/shared/ui/terminalPreviewVars";
import styles from "./CodePreviewCanvas.module.css";

export const CodePreviewCanvas = memo(function CodePreviewCanvas({
  theme,
  previewAriaLabel,
  onSelectToken,
  terminalTabLabel = "Terminal",
  terminalPreviewAriaLabel = "Terminal live preview",
  viewTabsAriaLabel = "Preview view",
  fontFamily,
  fontControl,
}: {
  theme: Theme;
  previewAriaLabel: string;
  onSelectToken?: (key: TokenKey) => void;
  terminalTabLabel?: string;
  terminalPreviewAriaLabel?: string;
  viewTabsAriaLabel?: string;
  fontFamily?: string;
  fontControl?: ReactNode;
}) {
  const [activeView, setActiveView] = useState<"editor" | "terminal">("editor");
  const ansiPalette = useMemo(() => deriveAnsiPalette(theme), [theme]);
  const metadataColor = findMinimalContrastHex(mutedForeground(theme), theme.ui.background, 4.5);
  const resolvedFontFamily = fontFamily?.trim()
    ? `'${fontFamily.trim().replace(/['"\\]/g, "")}', var(--huefy-webview-code-font)`
    : "var(--huefy-webview-code-font)";
  const previewStyle = {
    "--huefy-preview-bg": theme.ui.background,
    "--huefy-preview-fg": theme.ui.foreground,
    "--huefy-preview-selection": theme.ui.selection,
    "--huefy-preview-line": theme.ui.activeLine,
    // Language, encoding and line ending are Huefy metadata, not syntax.
    "--huefy-preview-metadata": metadataColor,
    "--shell-bg": theme.ui.background,
    "--shell-fg": theme.ui.foreground,
    "--shell-muted": metadataColor,
    "--shell-border": "var(--huefy-webview-border)",
    "--shell-font-family": resolvedFontFamily,
    "--shell-font-size": "var(--cb-text-13)",
    "--shell-line-height": "1.65",
    "--huefy-syntax-keyword": theme.tokens.keyword.color,
    "--huefy-syntax-variable": theme.tokens.variable.color,
    "--huefy-syntax-operator": theme.tokens.operator.color,
    "--huefy-syntax-function": theme.tokens.function.color,
    "--huefy-syntax-string": theme.tokens.string.color,
    "--huefy-syntax-comment": theme.tokens.comment.color,
    "--huefy-syntax-type": theme.tokens.type.color,
    "--huefy-syntax-property": theme.tokens.property.color,
    "--huefy-syntax-number": theme.tokens.number.color,
    "--huefy-syntax-error": theme.tokens.error.color,
    "--huefy-token-color": theme.tokens.keyword.color,
    ...buildTerminalCssVariables(theme, ansiPalette),
  } as CSSProperties;

  return (
    <div id="huefy-extension-preview" className={styles.editorShell} style={previewStyle}>
      <div className={styles.editorTabs}>
        <div className={styles.editorTabGroup} role="tablist" aria-label={viewTabsAriaLabel}>
          <Button
            variant="ghost"
            size="sm"
            role="tab"
            aria-selected={activeView === "editor"}
            data-testid="extension-preview-tab-editor"
            className={cn(
              styles.editorTab,
              styles.editorTabButton,
              activeView === "editor" && styles.editorTabActive,
            )}
            onClick={() => setActiveView("editor")}
          >
            rateLimiter.ts
          </Button>
          <span className={cn(styles.editorTab, styles.editorTabSecondary)} aria-hidden="true">
            router.go
          </span>
          <span className={cn(styles.editorTab, styles.editorTabSecondary)} aria-hidden="true">
            cache.rs
          </span>
          <span className={styles.editorTabDivider} aria-hidden="true" />
          <Button
            variant="ghost"
            size="sm"
            role="tab"
            aria-selected={activeView === "terminal"}
            data-testid="extension-preview-tab-terminal"
            className={cn(
              styles.editorTab,
              styles.editorTabButton,
              styles.editorTabTerminal,
              activeView === "terminal" && styles.editorTabActive,
            )}
            onClick={() => setActiveView("terminal")}
          >
            <svg
              className={styles.editorTerminalGlyph}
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
        <div className={styles.editorTabControls}>
          {fontControl}
          <div className={styles.editorLangMeta}>
            {activeView === "terminal" ? (
              <>
                <span>zsh</span>
                <span>ANSI 16</span>
              </>
            ) : (
              <>
                <span>TypeScript</span>
                <span>UTF-8</span>
                <span>LF</span>
              </>
            )}
          </div>
        </div>
      </div>
      {activeView === "terminal" ? (
        <TerminalPreviewCanvas
          theme={theme}
          palette={ansiPalette}
          ariaLabel={terminalPreviewAriaLabel}
        />
      ) : (
        <div
          className={styles.editorBody}
          role="region"
          aria-label={previewAriaLabel}
          // oxlint-disable-next-line a11y/no-noninteractive-tabindex -- Scrollable preview region must be keyboard-focusable (WCAG 2.1.1 / axe scrollable-region-focusable)
          tabIndex={0}
        >
          <pre
            className={styles.code}
            onPointerUp={(event) => {
              if (event.button !== 0 || !window.getSelection()?.isCollapsed) return;
              const target = event.target;
              if (!(target instanceof HTMLElement)) return;
              const key = tokenKeys.find((role) =>
                target.classList.contains(styles[`syntax${role[0].toUpperCase()}${role.slice(1)}`]),
              );
              if (key) onSelectToken?.(key);
            }}
          >
            <code>
              <span className={styles.line}>
                <span className={styles.ln}>1</span>
                <span className={styles.syntaxKeyword}>import</span> {"{ "}
                <span className={styles.syntaxVariable}>performance</span>
                {" } "}
                <span className={styles.syntaxKeyword}>from</span>{" "}
                <span className={styles.syntaxString}>&quot;node:perf_hooks&quot;</span>;
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>2</span>{" "}
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>3</span>
                <span className={styles.syntaxComment}>
                  // Sliding-window HTTP quota limiter with deterministic retry budget
                </span>
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>4</span>
                <span className={styles.syntaxKeyword}>export interface</span>{" "}
                <span className={styles.syntaxType}>QuotaDecision</span> {"{"}
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>5</span>
                {"  "}
                <span className={styles.syntaxProperty}>allowed</span>
                <span className={styles.syntaxOperator}>:</span>{" "}
                <span className={styles.syntaxType}>boolean</span>;
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>6</span>
                {"  "}
                <span className={styles.syntaxProperty}>remaining</span>
                <span className={styles.syntaxOperator}>:</span>{" "}
                <span className={styles.syntaxType}>number</span>;
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>7</span>
                {"  "}
                <span className={styles.syntaxProperty}>retryAfterSec</span>
                <span className={styles.syntaxOperator}>?:</span>{" "}
                <span className={styles.syntaxType}>number</span>;
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>8</span>
                {"}"}
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>9</span>{" "}
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>10</span>
                <span className={styles.syntaxKeyword}>const</span>{" "}
                <span className={styles.syntaxVariable}>WINDOW_MS</span>{" "}
                <span className={styles.syntaxOperator}>=</span>{" "}
                <span className={styles.syntaxNumber}>60_000</span>;
              </span>
              <span className={`${styles.line} ${styles.lineActive}`}>
                <span className={styles.ln}>11</span>
                <span className={styles.syntaxKeyword}>const</span>{" "}
                <span className={styles.selectionToken}>MAX_REQUESTS</span>{" "}
                <span className={styles.syntaxOperator}>=</span>{" "}
                <span className={styles.syntaxNumber}>120</span>;
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>12</span>
                <span className={styles.syntaxKeyword}>const</span>{" "}
                <span className={styles.syntaxVariable}>buckets</span>{" "}
                <span className={styles.syntaxOperator}>=</span>{" "}
                <span className={styles.syntaxKeyword}>new</span>{" "}
                <span className={styles.syntaxType}>Map</span>
                <span className={styles.syntaxOperator}>&lt;</span>
                <span className={styles.syntaxType}>string</span>,{" "}
                <span className={styles.syntaxType}>number</span>[]
                <span className={styles.syntaxOperator}>&gt;</span>();
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>13</span>{" "}
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>14</span>
                <span className={styles.syntaxKeyword}>export function</span>{" "}
                <span className={styles.syntaxFunction}>evaluateQuota</span>(
                <span className={styles.syntaxVariable}>clientKey</span>
                <span className={styles.syntaxOperator}>:</span>{" "}
                <span className={styles.syntaxType}>string</span>)
                <span className={styles.syntaxOperator}>:</span>{" "}
                <span className={styles.syntaxType}>QuotaDecision</span> {"{"}
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>15</span>
                {"  "}
                <span className={styles.syntaxKeyword}>if</span> (
                <span className={styles.syntaxOperator}>!</span>
                <span className={styles.syntaxVariable}>clientKey</span>.
                <span className={styles.syntaxFunction}>trim</span>()) {"{"}
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>16</span>
                {"    "}
                <span className={styles.syntaxKeyword}>throw new</span>{" "}
                <span className={styles.syntaxError}>RangeError</span>(
                <span className={styles.syntaxString}>&quot;clientKey must be non-empty&quot;</span>
                );
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>17</span>
                {"  }"}
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>18</span>
                {"  "}
                <span className={styles.syntaxKeyword}>const</span>{" "}
                <span className={styles.syntaxVariable}>now</span>{" "}
                <span className={styles.syntaxOperator}>=</span>{" "}
                <span className={styles.syntaxVariable}>performance</span>.
                <span className={styles.syntaxFunction}>now</span>();
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>19</span>
                {"  "}
                <span className={styles.syntaxKeyword}>const</span>{" "}
                <span className={styles.syntaxVariable}>recent</span>{" "}
                <span className={styles.syntaxOperator}>=</span> (
                <span className={styles.syntaxVariable}>buckets</span>.
                <span className={styles.syntaxFunction}>get</span>(
                <span className={styles.syntaxVariable}>clientKey</span>){" "}
                <span className={styles.syntaxOperator}>??</span> []).
                <span className={styles.syntaxFunction}>filter</span>((
                <span className={styles.syntaxVariable}>ts</span>){" "}
                <span className={styles.syntaxOperator}>=&gt;</span>{" "}
                <span className={styles.syntaxVariable}>now</span>{" "}
                <span className={styles.syntaxOperator}>-</span>{" "}
                <span className={styles.syntaxVariable}>ts</span>{" "}
                <span className={styles.syntaxOperator}>&lt;</span>{" "}
                <span className={styles.syntaxVariable}>WINDOW_MS</span>);
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>20</span>
                {"  "}
                <span className={styles.syntaxKeyword}>if</span> (
                <span className={styles.syntaxVariable}>recent</span>.
                <span className={styles.syntaxProperty}>length</span>{" "}
                <span className={styles.syntaxOperator}>&gt;=</span>{" "}
                <span className={styles.syntaxVariable}>MAX_REQUESTS</span>) {"{"}
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>21</span>
                {"    "}
                <span className={styles.syntaxKeyword}>const</span>{" "}
                <span className={styles.syntaxVariable}>retryAfterSec</span>{" "}
                <span className={styles.syntaxOperator}>=</span>{" "}
                <span className={styles.syntaxType}>Math</span>.
                <span className={styles.syntaxFunction}>ceil</span>((
                <span className={styles.syntaxVariable}>recent</span>[
                <span className={styles.syntaxNumber}>0</span>]{" "}
                <span className={styles.syntaxOperator}>+</span>{" "}
                <span className={styles.syntaxVariable}>WINDOW_MS</span>{" "}
                <span className={styles.syntaxOperator}>-</span>{" "}
                <span className={styles.syntaxVariable}>now</span>) /{" "}
                <span className={styles.syntaxNumber}>1000</span>);
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>22</span>
                {"    "}
                <span className={styles.syntaxKeyword}>return</span> {"{ "}
                <span className={styles.syntaxProperty}>allowed</span>
                <span className={styles.syntaxOperator}>:</span>{" "}
                <span className={styles.syntaxNumber}>false</span>,{" "}
                <span className={styles.syntaxProperty}>remaining</span>
                <span className={styles.syntaxOperator}>:</span>{" "}
                <span className={styles.syntaxNumber}>0</span>,{" "}
                <span className={styles.syntaxProperty}>retryAfterSec</span>
                {" };"}
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>23</span>
                {"  }"}
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>24</span>
                {"  "}
                <span className={styles.syntaxVariable}>recent</span>.
                <span className={styles.syntaxFunction}>push</span>(
                <span className={styles.syntaxVariable}>now</span>);
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>25</span>
                {"  "}
                <span className={styles.syntaxVariable}>buckets</span>.
                <span className={styles.syntaxFunction}>set</span>(
                <span className={styles.syntaxVariable}>clientKey</span>,{" "}
                <span className={styles.syntaxVariable}>recent</span>);
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>26</span>
                {"  "}
                <span className={styles.syntaxKeyword}>return</span> {"{ "}
                <span className={styles.syntaxProperty}>allowed</span>
                <span className={styles.syntaxOperator}>:</span>{" "}
                <span className={styles.syntaxNumber}>true</span>,{" "}
                <span className={styles.syntaxProperty}>remaining</span>
                <span className={styles.syntaxOperator}>:</span>{" "}
                <span className={styles.syntaxVariable}>MAX_REQUESTS</span>{" "}
                <span className={styles.syntaxOperator}>-</span>{" "}
                <span className={styles.syntaxVariable}>recent</span>.
                <span className={styles.syntaxProperty}>length</span>
                {" };"}
              </span>
              <span className={styles.line}>
                <span className={styles.ln}>27</span>
                {"}"}
              </span>
            </code>
          </pre>
        </div>
      )}
    </div>
  );
});
