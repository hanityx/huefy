import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ExportPanel } from "../../../src/features/export/ExportPanel";
import { translate, type MessageKey } from "../../../src/shared/model/i18n";

const t = (key: MessageKey, params?: Record<string, string | number>) =>
  translate("en", key, params);

const renderPanel = (includeMultiTarget = false) =>
  renderToStaticMarkup(
    <ExportPanel
      includeMultiTarget={includeMultiTarget}
      t={t}
      onExportThemeJson={() => {}}
      onCopySettings={() => {}}
      onExportIterm2={() => {}}
      onExportWindowsTerminalJson={() => {}}
      onExportAlacrittyToml={() => {}}
      onExportKittyConf={() => {}}
      onExportTerminalBundle={() => {}}
      onExportGhostty={() => {}}
      onExportCmux={() => {}}
      onExportJetBrains={() => {}}
    />,
  );

describe("ExportPanel", () => {
  it("gives the export format select an explicit accessible name", () => {
    const markup = renderPanel();
    expect(markup).toContain('aria-label="Export format"');
    expect(markup).toContain("VS Code theme.json");
    expect(markup).toContain("VS Code settings snippet");
    expect(markup).not.toContain("VS Code format");
    expect(markup).not.toContain("iTerm2");
    expect(markup).not.toContain("kitty");
  });

  it("labels all ten multi-target formats and shows the helper note once", () => {
    const markup = renderPanel(true);
    expect(markup).toContain('value="ghostty"');
    expect(markup).toContain('value="cmux"');
    expect(markup).toContain('value="jetbrains"');
    expect(markup).toContain('value="nvim"');
    expect(markup).toContain('value="nvimInstaller"');
    expect(markup).toContain('aria-label="Export format"');
    expect(markup.match(/<option\b/g)).toHaveLength(12);
    expect(markup).toContain("Export format · 12");
    expect(markup).toContain("Destination · Editor");
    expect(markup).toContain(">Save</span>");
    expect(markup).not.toContain("Browser mode");
    expect(markup).not.toContain("VS Code format");
    expect(markup).not.toContain("Format notes");
    expect(markup.match(/Add this JSON file to a VS Code color-theme extension\./g)).toHaveLength(
      1,
    );
  });
});
