import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildFormatFiles, parseInstallArgs } from "../../../cli/huefy";
import { useThemeExports, type ThemeExports } from "../../../src/app/exports/useThemeExports";
import {
  EXPORT_FORMATS,
  FORMAT_CATEGORY,
  FORMAT_KEYS,
} from "../../../src/features/export/exportFormats";
import { ExportPanel } from "../../../src/features/export/ExportPanel";
import { generatePairedTheme } from "../../../src/shared/domain/colorEngine";
import { buildVsCodeThemeJson } from "../../../src/shared/infra/vscode";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";
import {
  buildCmuxConfig,
  buildGhosttyConfig,
  buildJetBrainsIcls,
  buildNvimTheme,
  buildTerminalBundleArchive,
  buildWarpYaml,
  buildWezTermToml,
  buildZedThemeJson,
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
  "wezterm",
  "warp",
] as const;

const mockT = (key: string) =>
  ({
    "export.selectFormat": "Export format",
    "export.compact.download": "Download",
    "export.compact.copy": "Copy",
    "export.categoryLabel": "Destination",
    "export.category.editor": "Editor",
    "export.category.terminal": "Terminal",
    "export.format.vscodejson": "VS Code theme.json",
    "export.format.settings": "VS Code settings snippet",
    "export.format.jetbrains": "JetBrains .icls",
    "export.format.nvim": "Neovim .lua",
    "export.format.zed": "Zed .json",
    "export.format.iterm2": "iTerm2 .itermcolors",
    "export.format.windowsterminal": "Windows Terminal JSON",
    "export.format.alacritty": "Alacritty TOML",
    "export.format.kitty": "kitty conf",
    "export.format.ghostty": "Ghostty config",
    "export.format.cmux": "cmux config",
    "export.format.wezterm": "WezTerm TOML",
    "export.format.warp": "Warp YAML",
    "export.format.terminalbundle": "Terminal Bundle (all formats)",
  })[key] ?? key;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("multi-target exporters (Ghostty, cmux, WezTerm, Warp, JetBrains, Neovim, Zed)", () => {
  it("exports Neovim Lua, Zed JSON, WezTerm TOML, and Warp YAML safely across dark, light, and adversarial inputs", () => {
    const ghosttySlots = (t: typeof defaultTheme) =>
      [...buildGhosttyConfig(t).matchAll(/^palette = \d+=(#\w+)$/gm)].map((m) => m[1]);

    for (const appearance of ["dark", "light"] as const) {
      const theme =
        appearance === "light"
          ? generatePairedTheme(defaultTheme, "light")
          : cloneTheme(defaultTheme);
      const expectedAnsi = ghosttySlots(theme);

      const lua = exportThemeTarget(theme, "nvim");
      expect(lua.filename).toBe(appearance === "light" ? "huefy-light.lua" : "huefy.lua");
      expect(buildFormatFiles(theme, "neovim")[0]?.content).toBe(lua.content);
      expect(lua.content).toContain(`vim.o.background = "${appearance}"`);
      expect(lua.content).toContain(`hl(0, "@keyword", { fg = "${theme.tokens.keyword.color}" })`);
      expect(lua.content).not.toMatch(/vim\.loop|fs_unlink/);

      theme.name = 'Slate "Pro"';
      const zed = exportThemeTarget(theme, "zed");
      const family = JSON.parse(zed.content);
      expect(zed.filename).toBe("slate-pro-zed.json");
      expect(family.$schema).toBe("https://zed.dev/schema/themes/v0.2.0.json");
      expect(family.themes[0]).toMatchObject({ name: theme.name, appearance });
      expect(family.themes[0].style.syntax.keyword.color).toBe(theme.tokens.keyword.color);
      expect(
        Object.keys(family.themes[0].style).filter((k) => k.startsWith("terminal.ansi.")),
      ).toHaveLength(16);

      theme.name = 'Winter "雪"\naccent: [colors]';
      const wez = exportThemeTarget(theme, "wezterm");
      expect(wez.content).toContain('name = "Winter \\"雪\\" accent: [colors]"');
      const wezSlots = ["ansi", "brights"].flatMap((k) =>
        JSON.parse(wez.content.split(`${k} = `)[1].split("\n")[0]),
      );
      expect(wezSlots).toEqual(expectedAnsi);
      expect(
        buildFormatFiles(theme, "bundle").find((f) => f.filename === wez.filename)?.content,
      ).toBe(wez.content);

      const warp = exportThemeTarget(theme, "warp");
      expect(warp.content).toContain('name: "Winter \\"雪\\" accent: [colors]"');
      expect(warp.content).toContain(`details: ${appearance === "dark" ? "darker" : "lighter"}`);
      expect(
        [...warp.content.matchAll(/^ {4}[a-z]+: "(#[a-f0-9]{6})"$/gm)].map((m) => m[1]),
      ).toEqual(expectedAnsi);
      expect(
        buildFormatFiles(theme, "all").find((f) => f.filename === warp.filename)?.content,
      ).toBe(warp.content);
    }

    const injected = cloneTheme(defaultTheme);
    injected.name = 'Bad"\nos.execute("id")\u0007\u0085\uD800\uFFFE\uFFFF';
    injected.ui.background = '#000000"\nos.execute("id")';
    expect(buildNvimTheme(injected)).not.toContain("os.execute");
    expect(JSON.parse(buildZedThemeJson(injected)).name).toBe('Bad" os.execute("id") \uFFFD');
    expect(buildWezTermToml(injected)).toContain('name = "Bad\\" os.execute(\\"id\\") \uFFFD"');
    expect(buildWarpYaml(injected)).toContain('name: "Bad\\" os.execute(\\"id\\") \uFFFD"');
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

  it("exposes unified target registry and single-file terminal bundle archive (1 download, all 8 terminals)", () => {
    const allTargets = listExportTargets();
    const editorTargets = listExportTargets("editor");
    const terminalTargets = listExportTargets("terminal");

    expect(allTargets.map((t) => t.id)).toEqual([
      "jetbrains",
      "nvim",
      "zed",
      "iterm2",
      "windowsterminal",
      "alacritty",
      "kitty",
      "ghostty",
      "cmux",
      "wezterm",
      "warp",
    ]);
    expect(editorTargets.map((t) => t.id)).toEqual(["jetbrains", "nvim", "zed"]);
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
    expect(parsed.files).toHaveLength(8);
    expect(parsed.files.map((f) => f.target)).toContain("ghostty");
    expect(parsed.files.map((f) => f.target)).toContain("cmux");
    expect(parsed.files.map((f) => f.target)).toContain("wezterm");
    expect(parsed.files.map((f) => f.target)).toContain("warp");
  });

  it("dispatches all 13 downloadable formats cleanly via unified exportFormat (no multi-download spam)", () => {
    const capturedResults: ThemeExports[] = [];
    const showToast = vi.fn();

    function CaptureHook({ onCapture }: { onCapture: (api: ThemeExports) => void }) {
      const api = useThemeExports({
        theme: defaultTheme,
        t: mockT,
        showToast,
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
      const exportsApi = captured as ThemeExports;
      for (const format of EXPORT_FORMATS) {
        if (format === "settings") continue;
        exportsApi.exportFormat(format);
      }
    } finally {
      globalObj.document = prevDocument;
      globalObj.window = prevWindow;
    }

    expect(createObjectURLSpy).toHaveBeenCalledTimes(13);
    expect(revokeObjectURLSpy).toHaveBeenCalledTimes(13);
    expect(clickedDownloads).toEqual([
      "huefy-color-theme.json",
      "huefy.icls",
      "huefy.lua",
      "huefy-zed.json",
      "huefy.itermcolors",
      "huefy-windows-terminal.json",
      "huefy-alacritty.toml",
      "huefy-kitty.conf",
      "huefy-ghostty.conf",
      "huefy-cmux.conf",
      "huefy-wezterm.toml",
      "huefy-warp.yaml",
      "huefy-terminal-bundle.json",
    ]);
  });

  it("wires all multi-target formats into exportFormats and ExportPanel", () => {
    for (const id of ["jetbrains", "nvim", "zed"] as const) {
      expect(EXPORT_FORMATS).toContain(id);
      expect(FORMAT_CATEGORY[id]).toBe("editor");
      expect(FORMAT_KEYS[id]).toBe(`export.format.${id}`);
    }
    for (const id of ["ghostty", "cmux", "wezterm", "warp"] as const) {
      expect(EXPORT_FORMATS).toContain(id);
      expect(FORMAT_CATEGORY[id]).toBe("terminal");
      expect(FORMAT_KEYS[id]).toBe(`export.format.${id}`);
    }

    const markup = renderToStaticMarkup(
      createElement(ExportPanel, {
        includeMultiTarget: true,
        t: mockT,
        onExport: vi.fn(),
      }),
    );
    expect(markup).toContain("JetBrains .icls");
    expect(markup).toContain("Neovim .lua");
    expect(markup).toContain("Zed .json");
    expect(markup).toContain("Ghostty config");
    expect(markup).toContain("cmux config");
    expect(markup).toContain("WezTerm TOML");
    expect(markup).toContain("Warp YAML");
  });

  it("supports all editor and terminal formats in CLI", () => {
    for (const fmt of [
      "ghostty",
      "cmux",
      "jetbrains",
      "nvim",
      "neovim",
      "zed",
      "wezterm",
      "warp",
      "all",
    ] as const) {
      expect(parseInstallArgs(["install", "id-1", "--format", fmt]).options.format).toBe(fmt);
    }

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
    expect(allFiles).toHaveLength(12);
    expect(allFiles.map((f) => f.filename)).toEqual(
      expect.arrayContaining([
        "huefy-color-theme.json",
        "huefy.icls",
        "huefy.lua",
        "huefy-zed.json",
        "huefy-wezterm.toml",
        "huefy-warp.yaml",
      ]),
    );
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
    expect(buildWezTermToml(midGray)).toContain('cursor_fg = "#000000"');
  });
});
