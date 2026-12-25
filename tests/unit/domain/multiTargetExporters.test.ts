import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildFormatFiles, parseInstallArgs } from "../../../cli/huefy";
import { useThemeExports, type ThemeExports } from "../../../src/app/exports/useThemeExports";
import {
  EXPORT_FORMATS,
  FORMAT_CATEGORY,
  FORMAT_KEYS,
  MULTI_TARGET_EXPORT_FORMATS,
  triggerExportByFormat,
  type ExportHandlers,
} from "../../../src/features/export/exportFormats";
import { ExportPanel } from "../../../src/features/export/ExportPanel";
import { generatePairedTheme } from "../../../src/shared/domain/colorEngine";
import { buildVsCodeThemeJson } from "../../../src/shared/infra/vscode";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";
import {
  buildCmuxConfig,
  buildGhosttyConfig,
  buildJetBrainsIcls,
  buildTerminalBundleArchive,
  exportThemeTarget,
  getCmuxFilename,
  getGhosttyFilename,
  getJetBrainsFilename,
  listExportTargets,
  type TerminalBundleArchivePayload,
} from "../../../src/shared/targets";

const TERMINAL_TARGET_IDS = [
  "iterm2",
  "windowsterminal",
  "alacritty",
  "kitty",
  "ghostty",
  "cmux",
  "warp",
] as const;

const mockT = (key: string) =>
  ({
    "export.selectFormat": "Export format",
    "export.compact.download": "Download",
    "export.compact.copy": "Copy",
    "export.environment.browserTitle": "Browser",
    "export.categoryLabel": "Destination",
    "export.category.editor": "Editor",
    "export.category.terminal": "Terminal",
    "export.format.vscodejson": "VS Code theme.json",
    "export.format.settings": "VS Code settings snippet",
    "export.format.jetbrains": "JetBrains .icls",
    "export.format.iterm2": "iTerm2 .itermcolors",
    "export.format.windowsterminal": "Windows Terminal JSON",
    "export.format.alacritty": "Alacritty TOML",
    "export.format.kitty": "kitty conf",
    "export.format.ghostty": "Ghostty config",
    "export.format.cmux": "cmux config",
    "export.format.terminalbundle": "Terminal Bundle (all formats)",
  })[key] ?? key;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("multi-target exporters (Ghostty, cmux, JetBrains .icls)", () => {
  it("exports Warp YAML with escaped names and the shared ANSI palette", () => {
    for (const theme of [cloneTheme(defaultTheme), generatePairedTheme(defaultTheme, "light")]) {
      theme.name = 'Winter "雪"\naccent: injected';
      const file = exportThemeTarget(theme, "warp");
      expect(file.filename).toMatch(/-warp\.yaml$/);
      expect(file.mimeType).toBe("application/yaml");
      expect(file.content).toContain('name: "Winter \\"雪\\" accent: injected"');
      expect(file.content).toContain(
        `details: ${theme.ui.background === defaultTheme.ui.background ? "darker" : "lighter"}`,
      );
      expect(file.content).toContain(`accent: "${theme.tokens.keyword.color.toLowerCase()}"`);
      expect(file.content).toContain("terminal_colors:\n  normal:");
      expect(file.content).toContain("\n  bright:");
      const slots = [...file.content.matchAll(/^    [a-z]+: "(#[a-f0-9]{6})"$/gm)].map((m) => m[1]);
      const expected = [...buildGhosttyConfig(theme).matchAll(/^palette = \d+=(#\w+)$/gm)].map(
        (m) => m[1],
      );
      expect(slots).toHaveLength(16);
      expect(slots).toEqual(expected);
      for (const format of ["warp", "bundle", "all"] as const) {
        expect(
          buildFormatFiles(theme, format).find((f) => f.filename === file.filename)?.content,
        ).toBe(file.content);
      }
    }
  });

  it("generates a valid Ghostty config with 16 ANSI palette entries and filename", () => {
    const theme = cloneTheme(defaultTheme);
    theme.name = "Midnight\nInject";

    const output = buildGhosttyConfig(theme);
    expect(getGhosttyFilename(theme)).toBe("midnight-inject-ghostty.conf");
    expect(output).toContain("# Huefy Ghostty theme: Midnight Inject");
    expect(output).toContain(`background = ${theme.ui.background}`);
    expect(output).toContain(`foreground = ${theme.ui.foreground}`);
    expect(output).toContain(`cursor-color = ${theme.ui.foreground}`);
    expect(output).toContain(`cursor-text = ${theme.ui.background}`);
    expect(output).toContain(`selection-background = ${theme.ui.selection}`);
    expect(output).toContain(`selection-foreground = ${theme.ui.foreground}`);

    for (let i = 0; i < 16; i += 1) {
      expect(output).toMatch(new RegExp(`^palette = ${i}=#[0-9a-f]{6}$`, "m"));
    }
  });

  it("generates a Ghostty-compatible cmux config with cursor-color, cursor-text, and 16 palette entries", () => {
    const theme = cloneTheme(defaultTheme);
    theme.name = "Nord Breeze";

    const output = buildCmuxConfig(theme);
    expect(getCmuxFilename(theme)).toBe("nord-breeze-cmux.conf");
    expect(output).toContain("# Huefy cmux theme: Nord Breeze");
    expect(output).toContain(`background = ${theme.ui.background}`);
    expect(output).toContain(`foreground = ${theme.ui.foreground}`);
    expect(output).toContain(`cursor-color = ${theme.ui.foreground}`);
    expect(output).toContain(`cursor-text = ${theme.ui.background}`);
    expect(output).toContain(`selection-background = ${theme.ui.selection}`);
    expect(output).toContain(`selection-foreground = ${theme.ui.foreground}`);

    for (let i = 0; i < 16; i += 1) {
      expect(output).toMatch(new RegExp(`^palette = ${i}=#[0-9a-f]{6}$`, "m"));
    }
  });

  it("generates valid JetBrains .icls XML with XML escaping, Darcula/Default parent, colors, and all 10 token mappings", () => {
    const dark = cloneTheme(defaultTheme);
    dark.name = `Slate & <"Obsidian"> 'Pro'`;

    const darkXml = buildJetBrainsIcls(dark);
    expect(getJetBrainsFilename(dark)).toBe("slate-obsidian-pro.icls");
    expect(darkXml).toContain(
      '<scheme name="Slate &amp; &lt;&quot;Obsidian&quot;&gt; &apos;Pro&apos;" version="142" parent_scheme="Darcula">',
    );
    expect(darkXml).toContain("</scheme>");
    expect(darkXml).toContain('<option name="CARET_COLOR"');
    expect(darkXml).toContain('<option name="CARET_ROW_COLOR"');
    expect(darkXml).toContain('<option name="GUTTER_BACKGROUND"');
    expect(darkXml).toContain('<option name="SELECTION_BACKGROUND"');

    const expectedAttributes = [
      "TEXT",
      "DEFAULT_KEYWORD",
      "DEFAULT_STRING",
      "DEFAULT_NUMBER",
      "DEFAULT_LINE_COMMENT",
      "DEFAULT_BLOCK_COMMENT",
      "DEFAULT_CLASS_NAME",
      "DEFAULT_INTERFACE_NAME",
      "DEFAULT_FUNCTION_DECLARATION",
      "DEFAULT_FUNCTION_CALL",
      "DEFAULT_LOCAL_VARIABLE",
      "DEFAULT_OPERATION_SIGN",
      "DEFAULT_INSTANCE_FIELD",
      "ERRORS_ATTRIBUTES",
    ];
    for (const attr of expectedAttributes) {
      expect(darkXml).toContain(`<option name="${attr}">`);
    }

    const light = generatePairedTheme(defaultTheme, "light");
    const lightXml = buildJetBrainsIcls(light);
    expect(lightXml).toContain('parent_scheme="Default"');
  });

  it("exposes unified target registry and single-file terminal bundle archive (1 download, all 7 terminals)", () => {
    const allTargets = listExportTargets();
    const editorTargets = listExportTargets("editor");
    const terminalTargets = listExportTargets("terminal");

    expect(allTargets.map((t) => t.id)).toEqual([
      "jetbrains",
      "iterm2",
      "windowsterminal",
      "alacritty",
      "kitty",
      "ghostty",
      "cmux",
      "warp",
    ]);
    expect(editorTargets.map((t) => t.id)).toEqual(["jetbrains"]);
    expect(terminalTargets.map((t) => t.id)).toEqual([...TERMINAL_TARGET_IDS]);

    const ghostty = exportThemeTarget(defaultTheme, "ghostty");
    expect(ghostty.filename).toBe("huefy-ghostty.conf");
    expect(ghostty.content).toContain("palette = 15=#");

    const archive = buildTerminalBundleArchive(defaultTheme);
    expect(archive.filename).toBe("huefy-terminal-bundle.json");
    expect(archive.mimeType).toBe("application/json");
    const parsed = JSON.parse(archive.content) as TerminalBundleArchivePayload;
    expect(parsed.schema).toBe(1);
    expect(parsed.targets).toEqual([...TERMINAL_TARGET_IDS]);
    expect(parsed.files).toHaveLength(7);
    expect(parsed.files.map((f) => f.target)).toContain("ghostty");
    expect(parsed.files.map((f) => f.target)).toContain("cmux");
  });

  it("emits exactly 1 browser download for exportTerminalBundle (no multi-download spam)", () => {
    const capturedResults: ThemeExports[] = [];
    const showToast = vi.fn();
    const setStatus = vi.fn();

    function CaptureHook({ onCapture }: { onCapture: (api: ThemeExports) => void }) {
      const api = useThemeExports({
        theme: defaultTheme,
        t: mockT,
        showToast,
        setStatus,
      });
      onCapture(api);
      return null;
    }

    renderToStaticMarkup(
      createElement(CaptureHook, {
        onCapture: (api: ThemeExports) => {
          capturedResults.push(api);
        },
      }),
    );
    const captured = capturedResults[0] ?? null;
    expect(captured).not.toBeNull();

    const clickedDownloads: string[] = [];
    const globalObj = globalThis as typeof globalThis & {
      document?: unknown;
      window?: unknown;
    };
    const prevDocument = globalObj.document;
    const prevWindow = globalObj.window;

    const createObjectURLSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:huefy-test");
    const revokeObjectURLSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    globalObj.document = {
      createElement: () => {
        const anchor = {
          href: "",
          download: "",
          click: () => {
            clickedDownloads.push(anchor.download);
          },
          remove: () => {},
        };
        return anchor;
      },
      body: {
        appendChild: () => {},
      },
    };
    globalObj.window = {
      setTimeout: (fn: () => void) => {
        fn();
        return 0;
      },
    };

    try {
      const exportsApi = captured as ThemeExports | null;
      exportsApi?.exportTerminalBundle();
      exportsApi?.exportThemeJson();
      exportsApi?.exportIterm2();
      exportsApi?.exportWindowsTerminal();
      exportsApi?.exportAlacritty();
      exportsApi?.exportKitty();
      exportsApi?.exportGhostty?.();
      exportsApi?.exportCmux?.();
      exportsApi?.exportWarp?.();
      exportsApi?.exportJetBrains?.();
    } finally {
      globalObj.document = prevDocument;
      globalObj.window = prevWindow;
    }

    expect(createObjectURLSpy).toHaveBeenCalledTimes(10);
    expect(revokeObjectURLSpy).toHaveBeenCalledTimes(10);
    expect(clickedDownloads).toEqual([
      "huefy-terminal-bundle.json",
      "huefy-color-theme.json",
      "huefy.itermcolors",
      "huefy-windows-terminal.json",
      "huefy-alacritty.toml",
      "huefy-kitty.conf",
      "huefy-ghostty.conf",
      "huefy-cmux.conf",
      "huefy-warp.yaml",
      "huefy.icls",
    ]);
  });

  it("wires ghostty, cmux, and jetbrains into exportFormats and ExportPanel multi-target mode", () => {
    expect(EXPORT_FORMATS).toContain("ghostty");
    expect(EXPORT_FORMATS).toContain("cmux");
    expect(EXPORT_FORMATS).toContain("jetbrains");
    expect(FORMAT_CATEGORY.jetbrains).toBe("editor");
    expect(FORMAT_CATEGORY.ghostty).toBe("terminal");
    expect(FORMAT_CATEGORY.cmux).toBe("terminal");
    expect(FORMAT_KEYS.ghostty).toBe("export.format.ghostty");
    expect(FORMAT_KEYS.cmux).toBe("export.format.cmux");
    expect(FORMAT_KEYS.jetbrains).toBe("export.format.jetbrains");
    expect(MULTI_TARGET_EXPORT_FORMATS).toEqual([
      "jetbrains",
      "iterm2",
      "windowsterminal",
      "alacritty",
      "kitty",
      "ghostty",
      "cmux",
      "warp",
      "terminalbundle",
    ]);

    const handlers: ExportHandlers = {
      onExportThemeJson: vi.fn(),
      onCopySettings: vi.fn(),
      onExportIterm2: vi.fn(),
      onExportWindowsTerminalJson: vi.fn(),
      onExportAlacrittyToml: vi.fn(),
      onExportKittyConf: vi.fn(),
      onExportTerminalBundle: vi.fn(),
      onExportGhostty: vi.fn(),
      onExportCmux: vi.fn(),
      onExportJetBrains: vi.fn(),
    };

    triggerExportByFormat("ghostty", handlers);
    triggerExportByFormat("cmux", handlers);
    triggerExportByFormat("jetbrains", handlers);

    expect(handlers.onExportGhostty).toHaveBeenCalledTimes(1);
    expect(handlers.onExportCmux).toHaveBeenCalledTimes(1);
    expect(handlers.onExportJetBrains).toHaveBeenCalledTimes(1);

    const markup = renderToStaticMarkup(
      createElement(ExportPanel, {
        includeMultiTarget: true,
        t: mockT,
        ...handlers,
      }),
    );
    expect(markup).toContain("Ghostty config");
    expect(markup).toContain("cmux config");
    expect(markup).toContain("JetBrains .icls");
  });

  it("supports ghostty, cmux, jetbrains, and all formats in CLI", () => {
    expect(parseInstallArgs(["install", "id-1", "--format", "ghostty"]).options.format).toBe(
      "ghostty",
    );
    expect(parseInstallArgs(["install", "id-1", "--format", "cmux"]).options.format).toBe("cmux");
    expect(parseInstallArgs(["install", "id-1", "--format", "jetbrains"]).options.format).toBe(
      "jetbrains",
    );
    expect(parseInstallArgs(["install", "id-1", "--format", "all"]).options.format).toBe("all");

    const ghosttyFiles = buildFormatFiles(defaultTheme, "ghostty");
    expect(ghosttyFiles).toHaveLength(1);
    expect(ghosttyFiles[0]?.filename).toBe("huefy-ghostty.conf");

    const cmuxFiles = buildFormatFiles(defaultTheme, "cmux");
    expect(cmuxFiles).toHaveLength(1);
    expect(cmuxFiles[0]?.filename).toBe("huefy-cmux.conf");

    const jbFiles = buildFormatFiles(defaultTheme, "jetbrains");
    expect(jbFiles).toHaveLength(1);
    expect(jbFiles[0]?.filename).toBe("huefy.icls");
    expect(jbFiles[0]?.content).toContain('<scheme name="Huefy"');

    const vscodeFiles = buildFormatFiles(defaultTheme, "vscode");
    expect(vscodeFiles).toHaveLength(1);
    expect(vscodeFiles[0]?.filename).toBe("huefy-color-theme.json");

    const allFiles = buildFormatFiles(defaultTheme, "all");
    expect(allFiles).toHaveLength(9);
    expect(allFiles.map((f) => f.filename)).toContain("huefy-color-theme.json");
  });

  it("strips illegal XML 1.0 codepoints from .icls names and matches VS Code dark/light parity on #888888", () => {
    const edge = cloneTheme(defaultTheme);
    edge.name = "Edge\u0000\uFFFE\uFFFF\uD800 Theme";
    edge.ui.background = "#888888";

    const xml = buildJetBrainsIcls(edge);
    expect(xml).toContain('<scheme name="Edge Theme"');
    for (const forbidden of ["\u0000", "\uFFFE", "\uFFFF", "\uD800"]) {
      expect(xml.includes(forbidden)).toBe(false);
    }

    const vscodeType = buildVsCodeThemeJson(edge).type;
    expect(xml).toContain(`parent_scheme="${vscodeType === "dark" ? "Darcula" : "Default"}"`);

    const midGray = cloneTheme(defaultTheme);
    midGray.ui.background = "#a9a9a9";
    midGray.ui.foreground = "#a9a9a9";
    expect(buildGhosttyConfig(midGray)).toContain("cursor-text = #000000");
    expect(buildCmuxConfig(midGray)).toContain("cursor-text = #000000");
  });
});
