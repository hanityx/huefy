import { describe, expect, it, vi } from "vitest";
import {
  createBuilderPanelPropsBase,
  createBuilderPreviewInput,
  createToolbarProps,
} from "../../../src/app/panel/panelProps";
import { defaultTheme, referenceSeed } from "../../../src/shared/model/models";
import { defaultPreviewPresetId } from "../../../src/shared/model/preview";
import type { UsePanelCompositionParams } from "../../../src/app/panel/usePanelComposition.types";

describe("panelProps helpers", () => {
  it("wires toolbar locale props cleanly", () => {
    const onSetLocale = vi.fn();
    const t = vi.fn();

    const toolbarProps = createToolbarProps({
      locale: "en",
      t,
      onSetLocale,
    });

    expect(toolbarProps.locale).toBe("en");
    expect(toolbarProps.onSetLocale).toBe(onSetLocale);
    expect(toolbarProps.t).toBe(t);
  });

  it("creates builder preview input with selected preview language", () => {
    const builder = createBuilderPreviewInput({
      theme: defaultTheme,
      previewFileName: "preview.ts",
      previewText: "builder code",
      selectedPreviewLanguage: "typescript",
    });

    expect(builder.theme.name).toBe(defaultTheme.name);
    expect(builder.previewFileName).toBe("preview.ts");
    expect(builder.previewLanguage).toBe("typescript");
  });

  it("builds builder panel props and multi-target exportSlot from composition params", () => {
    const onExportThemeJson = vi.fn();
    const onLoadReferenceJson = vi.fn();

    const params: UsePanelCompositionParams = {
      locale: "en",
      theme: defaultTheme,
      referenceTheme: referenceSeed,
      historyCount: 2,
      futureCount: 1,
      pins: [],
      previewText: "const x = 1;",
      previewFileName: "preview.ts",
      previewPresetId: defaultPreviewPresetId,
      selectedPreviewLanguage: "typescript",
      activeTokenKey: "keyword",
      tokenLabel: (key) => key,
      t: (key) => key,
      onSetLocale: vi.fn(),
      onSetActiveTokenKey: vi.fn(),
      onSetFamousThemeId: vi.fn(),
      onSetPreviewText: vi.fn(),
      onSwitchPreviewPreset: vi.fn(),
      onResetPreviewText: vi.fn(),
      onPreviewUiColor: vi.fn(),
      onPreviewTokenColor: vi.fn(),
      onPreviewPalette: vi.fn(),
      onSetTypographyValue: vi.fn(),
      onCommitThemePreview: vi.fn(),
      onRunGlobalAdjust: vi.fn(),
      onUndo: vi.fn(),
      onRedo: vi.fn(),
      onPinCurrent: vi.fn(),
      onApplyPin: vi.fn(),
      onRemovePin: vi.fn(),
      onApplyPopularTheme: vi.fn(),
      onCopyConfig: vi.fn(),
      onExportThemeJson,
      onExportIterm2: vi.fn(),
      onExportWindowsTerminal: vi.fn(),
      onExportAlacritty: vi.fn(),
      onExportKitty: vi.fn(),
      onExportTerminalBundle: vi.fn(),
      onLoadReferenceJson,
      onDiscardPalette: vi.fn(),
    };

    const builderProps = createBuilderPanelPropsBase(params);

    expect(builderProps.previewPresets.length).toBeGreaterThan(0);
    expect(builderProps.famousThemes.length).toBeGreaterThan(0);
    expect(builderProps.referenceTheme).toBe(referenceSeed);
    expect(builderProps.exportSlot).toBeTruthy();
    expect(builderProps.onLoadReferenceJson).toBe(onLoadReferenceJson);
    builderProps.onExportThemeJson();
    expect(onExportThemeJson).toHaveBeenCalledTimes(1);
  });
});
