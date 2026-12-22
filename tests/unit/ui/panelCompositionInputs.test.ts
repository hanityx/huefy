import { describe, expect, it, vi } from "vitest";
import { defaultTheme, referenceSeed } from "../../../src/shared/model/models";
import { defaultPreviewPresetId } from "../../../src/shared/model/preview";
import { createPanelCompositionParams } from "../../../src/app/panel/panelCompositionInputs";

describe("createPanelCompositionParams", () => {
  it("flattens builder, preview, and selection state into composition params", () => {
    const setLocale = vi.fn();
    const loadReferenceJson = vi.fn();
    const setPreviewText = vi.fn();

    const params = createPanelCompositionParams({
      locale: "en",
      setLocale,
      builder: {
        themeState: {
          theme: defaultTheme,
          status: "ready",
          toast: {
            visible: false,
            message: "",
          },
        },
        reference: {
          theme: referenceSeed,
          loadReferenceJson,
          discardPalette: vi.fn(),
        },
        history: {
          history: [defaultTheme],
          future: [],
          undo: vi.fn(),
          redo: vi.fn(),
        },
        previewSession: {
          setThemePreview: vi.fn(),
          commitThemePreview: vi.fn(),
        },
        pins: {
          items: [],
          pinCurrent: vi.fn(),
          applyPin: vi.fn(),
          removePin: vi.fn(),
        },
        mutations: {
          setUiColor: vi.fn(),
          setTokenColor: vi.fn(),
          setTypographyValue: vi.fn(),
          runGlobalAdjust: vi.fn(),
          applyPopularTheme: vi.fn(),
        },
        exports: {
          copyConfig: vi.fn(),
          exportThemeJson: vi.fn(),
          exportIterm2: vi.fn(),
          exportWindowsTerminal: vi.fn(),
          exportAlacritty: vi.fn(),
          exportKitty: vi.fn(),
          exportTerminalBundle: vi.fn(),
          exportGhostty: vi.fn(),
          exportCmux: vi.fn(),
          exportJetBrains: vi.fn(),
          exportTarget: vi.fn(),
        },
      },
      preview: {
        previewText: "const x = 1;",
        previewFileName: "preview.ts",
        previewPresetId: defaultPreviewPresetId,
        selectedPreviewLanguage: "typescript",
        activeTokenKey: "keyword",
        setActiveTokenKey: vi.fn(),
        setPreviewText,
        switchPreviewPreset: vi.fn(),
        resetPreviewText: vi.fn(),
        previewUiColor: vi.fn(),
        previewTokenColor: vi.fn(),
        previewPalette: vi.fn(),
      },
      selections: {
        setFamousThemeId: vi.fn(),
      },
      tokenLabel: (key) => key,
      t: (key) => key,
    });

    expect(params.historyCount).toBe(1);
    expect(params.previewText).toBe("const x = 1;");
    expect(params.referenceTheme).toBe(referenceSeed);

    params.onSetLocale("ko");
    params.onSetPreviewText("next text");
    params.onLoadReferenceJson('{"name":"Dracula"}');

    expect(setLocale).toHaveBeenCalledWith("ko");
    expect(setPreviewText).toHaveBeenCalledWith("next text");
    expect(loadReferenceJson).toHaveBeenCalledWith('{"name":"Dracula"}');
  });
});
