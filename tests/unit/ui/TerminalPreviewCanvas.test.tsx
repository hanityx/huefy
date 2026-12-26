import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { deriveAnsiPalette } from "../../../src/shared/domain/ansiPalette";
import { parseVsCodeTheme } from "../../../src/shared/infra/vscodeParser";
import { famousThemes } from "../../../src/shared/model/famousThemes";
import { defaultTheme } from "../../../src/shared/model/models";
import { TerminalPreviewCanvas } from "../../../src/shared/ui/TerminalPreviewCanvas";
import { VscodePreviewShell } from "../../../src/shared/ui/VscodePreviewShell";
import {
  ANSI_SWATCH_ITEMS,
  buildTerminalCssVariables,
  resolveCursorTextColor,
} from "../../../src/shared/ui/terminalPreviewVars";
import { CodePreviewCanvas } from "../../../src/extension/CodePreviewCanvas";

const SHELL_LABELS = {
  explorer: "Explorer",
  commandPalette: "Command Palette",
  liveBadge: "LIVE",
  diffFile: "preview.diff",
  problems: "PROBLEMS",
  output: "OUTPUT",
  terminal: "TERMINAL",
  watchMode: "preview synced",
};

describe("TerminalPreviewCanvas & VscodePreviewShell terminal view", () => {
  it("renders all 16 ANSI swatches, realistic git/vitest/ls output, and zero inline styles", () => {
    const ansi = deriveAnsiPalette(defaultTheme);
    const markup = renderToStaticMarkup(
      <TerminalPreviewCanvas theme={defaultTheme} palette={ansi} />,
    );

    expect(markup).toContain('data-preview-engine="terminal"');
    expect(markup).toContain('data-testid="terminal-ansi-bar"');
    expect(markup).toContain("git status");
    expect(markup).toContain("vitest run");
    expect(markup).toContain("PASS");
    expect(markup).toContain("WARN");
    expect(markup).toContain("FAIL");
    expect(markup).toContain("ls ");
    expect(markup).toContain("VS Code Terminal · Ghostty · iTerm2");
    expect(markup).not.toContain("style=");

    for (const item of ANSI_SWATCH_ITEMS) {
      expect(markup).toContain(`data-ansi-index="${item.index}"`);
      expect(markup).toContain(`data-ansi-hex="${ansi[item.key]}"`);
    }
  });

  it("exposes accessible Editor and Terminal tabs in VscodePreviewShell when enabled and binds --term-* CSS vars", () => {
    const ansi = deriveAnsiPalette(defaultTheme);
    const interactiveMarkup = renderToStaticMarkup(
      <VscodePreviewShell
        theme={defaultTheme}
        previewLanguage="js"
        previewTitle="Huefy"
        previewSubtitle=""
        labels={SHELL_LABELS}
        enableTerminalView
        terminalTabLabel="터미널"
        viewTabsAriaLabel="미리보기 전환"
        onSelectEditorFont={() => {}}
      >
        <div>editor-child</div>
      </VscodePreviewShell>,
    );

    expect(interactiveMarkup).toContain('role="tablist"');
    expect(interactiveMarkup).toContain('data-testid="preview-tab-editor"');
    expect(interactiveMarkup).toContain('data-testid="preview-tab-terminal"');
    expect(interactiveMarkup).toContain("터미널");
    expect(interactiveMarkup).toContain('aria-selected="true"');
    expect(interactiveMarkup).toContain('tabindex="0"');
    expect(interactiveMarkup).toContain('tabindex="-1"');
    expect(interactiveMarkup).toContain('role="tabpanel"');
    expect(interactiveMarkup).toContain("aria-controls=");
    expect(interactiveMarkup).toContain("aria-labelledby=");
    expect(interactiveMarkup).toContain(`--term-ansi-1:${ansi.red}`);
    expect(interactiveMarkup).toContain(`--term-ansi-10:${ansi.brightGreen}`);
    expect(interactiveMarkup).toContain(`--term-cursor:${ansi.cursor}`);

    const readOnlyMarkup = renderToStaticMarkup(
      <VscodePreviewShell
        theme={defaultTheme}
        previewLanguage="js"
        previewTitle="Huefy"
        previewSubtitle=""
        labels={SHELL_LABELS}
      >
        <div>editor-child</div>
      </VscodePreviewShell>,
    );
    expect(readOnlyMarkup).not.toContain('data-testid="preview-tab-terminal"');
  });

  it("binds terminal ANSI CSS variables and Terminal tab inside Extension CodePreviewCanvas", () => {
    const lightEntry = famousThemes.find((entry) => entry.id === "catppuccin-latte");
    if (!lightEntry) throw new Error("catppuccin-latte starter missing");
    const lightTheme = parseVsCodeTheme(lightEntry.json, defaultTheme);
    const ansi = deriveAnsiPalette(lightTheme);

    const markup = renderToStaticMarkup(
      <CodePreviewCanvas
        theme={lightTheme}
        previewAriaLabel="Extension preview"
        terminalTabLabel="Terminal"
      />,
    );

    expect(markup).toContain('data-testid="extension-preview-tab-editor"');
    expect(markup).toContain('data-testid="extension-preview-tab-terminal"');
    expect(markup).toContain(`--term-ansi-2:${ansi.green}`);
    expect(markup).toContain(`--term-ansi-10:${ansi.brightGreen}`);
  });

  it("computes contrasting cursor text color and full 21 terminal CSS variables", () => {
    const vars = buildTerminalCssVariables(defaultTheme);
    expect(Object.keys(vars)).toHaveLength(21);
    expect(vars["--term-bg"]).toBe(defaultTheme.ui.background);
    expect(vars["--term-fg"]).toBe(defaultTheme.ui.foreground);
    expect(vars["--term-cursor"]).toBe(defaultTheme.ui.foreground);

    // Identical bg & cursor falls back to highest-contrast black or white.
    expect(resolveCursorTextColor("#121418", "#121418")).toBe("#ffffff");
    expect(resolveCursorTextColor("#f5f5f5", "#f5f5f5")).toBe("#000000");
  });
});
