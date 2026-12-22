import React from "react";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BuilderPanel } from "../../../src/features/builder/BuilderPanel";
import { defaultTheme } from "../../../src/shared/model/models";
import { previewPresets } from "../../../src/shared/model/preview";
import { famousThemes } from "../../../src/shared/model/famousThemes";
import { translate, type MessageKey } from "../../../src/shared/model/i18n";

const t = (key: MessageKey, params?: Record<string, string | number>) =>
  translate("en", key, params);

describe("BuilderPanel", () => {
  const renderPanel = (translate = t) =>
    renderToStaticMarkup(
      <BuilderPanel
        theme={defaultTheme}
        activeTokenKey="keyword"
        previewText={previewPresets[0].code}
        previewFileName={previewPresets[0].fileName}
        previewPresetId={previewPresets[0].id}
        previewPresets={previewPresets}
        famousThemes={famousThemes}
        historyCount={1}
        futureCount={0}
        pins={[defaultTheme]}
        preview={<div>Preview canvas</div>}
        tokenLabel={(key) => key}
        t={translate}
        onSetActiveTokenKey={() => {}}
        onPreviewUiColor={() => {}}
        onPreviewTokenColor={() => {}}
        onPreviewPalette={() => {}}
        onDiscardPalette={() => {}}
        onSetTypographyValue={() => {}}
        onCommitThemePreview={() => {}}
        onRunGlobalAdjust={() => {}}
        onUndo={() => {}}
        onRedo={() => {}}
        onPinCurrent={() => {}}
        onApplyPin={() => {}}
        onRemovePin={() => {}}
        onSetFamousThemeId={() => {}}
        onApplyPopularTheme={() => {}}
        onCopyConfig={() => {}}
        onExportThemeJson={() => {}}
        onSwitchPreviewPreset={() => {}}
        onResetPreviewText={() => {}}
        onSetPreviewText={() => {}}
      />,
    );

  it("starts with the dock studio and removes the old file-name row", () => {
    const markup = renderPanel();

    expect(markup).toContain('role="toolbar"');
    expect(markup).not.toContain("Terminal bundle");
    expect(markup).toContain('aria-label="Color composer"');
    expect(markup).toContain("Copy palette JSON");
    expect(markup).toContain("Record usage intent");
    expect(markup).not.toContain('aria-label="File name"');
  });

  it("keeps source theme actions inside composer presets", () => {
    const markup = renderPanel();

    expect(markup).toContain('aria-label="Apply VS Code Dark+"');
    expect(markup).toContain('aria-label="Apply Dracula"');
    expect(markup).not.toContain("<span>Loaded</span>");
  });

  it("offers Publish next to Pin in the mobile sheet when publishing is configured", () => {
    const markup = renderPanel();
    const mobileRow = markup.slice(markup.indexOf("Copy link"));

    expect(mobileRow).toMatch(/>Pin<\/button><button[^>]*>Publish<\/button>/);
  });

  it("uses dock buttons instead of tab semantics while sheets are unmounted", () => {
    const markup = renderPanel();

    expect(markup).toContain('role="toolbar"');
    expect(markup).toContain('aria-label="Studio dock tools"');
    expect(markup).toContain('aria-label="Pins"');
    expect(markup).toContain("Pin");
    expect(markup).not.toContain("1/10");
    expect(markup).toContain('id="huefy-dock-tab-adjust"');
    expect(markup).toContain('id="huefy-dock-tab-themes"');
    expect(markup).toContain('id="huefy-dock-tab-tools"');
    expect(markup).toContain('id="huefy-dock-tab-export"');
    expect(markup).toContain(">Sources<");
    expect(markup).toContain(">Tools<");
    expect(markup).toContain(">Export<");
    expect(markup).not.toContain('id="huefy-dock-tab-compare"');
    expect(markup).not.toContain(">Compare<");
    expect(markup).not.toContain('role="tab"');
    expect(markup).not.toContain('aria-controls="huefy-dock-sheet-');
  });

  it("localizes dock assistive labels through the shared translator", () => {
    const koTranslator = (key: MessageKey, params?: Record<string, string | number>) =>
      key === "dock.toolsAria"
        ? "스튜디오 독 도구"
        : key === "dock.closePanel"
          ? "패널 닫기"
          : t(key, params);
    const markup = renderPanel(koTranslator);

    expect(markup).toContain('aria-label="스튜디오 독 도구"');
    expect(markup).not.toContain('aria-label="Studio dock tools"');
  });

  it("guards anonymous publishing upfront when both localStorage and sessionStorage are unavailable", () => {
    const composerSource = readFileSync("src/features/builder/ColorComposer.tsx", "utf8");

    expect(composerSource).toContain('probeAnonDeleteTokenStorage() === "none"');
    expect(composerSource).toContain('t("publish.errorStorageUnavailable")');
    expect(composerSource).toContain("disabled={publishSubmitting || publishStorageBlocked}");
  });
});
