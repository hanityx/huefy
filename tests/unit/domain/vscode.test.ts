import { describe, expect, it } from "vitest";
import { themeFromRecipe } from "../../../cli/themeSource";
import { buildHuefyMonacoThemeData } from "../../../src/features/editor/monacoThemeData";
import { buildJetBrainsIcls } from "../../../src/shared/targets/jetbrainsIcls";
import { generateComposerPalette } from "../../../src/features/builder/composer/colorComposerLogic";
import { FEED_CATALOG_ITEMS } from "../../../src/shared/domain/feedCatalog";
import {
  encodeRecipeParam,
  recipeToTheme,
  type ThemeRecipe,
} from "../../../src/shared/domain/themeRecipe";
import { themeFromEncodedRecipe } from "../../../src/shared/infra/vscodeLiveApplyHost";
import { sanitizeTheme } from "../../../src/shared/model/sanitize";
import { getWcagContrastRatio } from "../../../scripts/qa/validators/colors.mjs";
import {
  buildSettingsPayload,
  buildSettingsSnippet,
  buildVsCodeThemeJson,
  parseVsCodeTheme,
  parseVsCodeThemeValue,
} from "../../../src/shared/infra/vscode";
import {
  cloneTheme,
  defaultTheme,
  lockedRolesOf,
  withLockedRoles,
} from "../../../src/shared/model/models";

describe("explicit appearance belongs to its source background", () => {
  const recipe = {
    schema: 1,
    hue: 210,
    mood: "safe",
    seed: 1715004,
    appearance: "light",
    overrides: { background: "#777777" },
  } as const;
  it("keeps the recipe mode for web, CLI, Monaco and JetBrains until the background changes", () => {
    const cli = themeFromRecipe({ recipe, id: "test", name: "Gray" });
    const web = themeFromEncodedRecipe(encodeRecipeParam(recipe))!;
    for (const source of [cli, web, sanitizeTheme(web, defaultTheme)]) {
      const theme = cloneTheme(source);
      theme.tokens.comment.color = "#ffbb33";
      expect(buildVsCodeThemeJson(theme).type).toBe("light");
      expect(buildHuefyMonacoThemeData(theme).base).toBe("vs");
      expect(buildJetBrainsIcls(theme)).toContain('parent_scheme="Default"');
      theme.ui.background = "#181818";
      expect(buildVsCodeThemeJson(theme).type).toBe("dark");
      expect(buildHuefyMonacoThemeData(theme).base).toBe("vs-dark");
      expect(buildJetBrainsIcls(theme)).toContain('parent_scheme="Darcula"');
    }
  });

  it("honors VS Code uiTheme over type and forgets previous hints on an untyped import", () => {
    const colors = { "editor.background": "#777777" };
    const typed = parseVsCodeThemeValue({ type: "light", colors }, defaultTheme);
    expect(buildVsCodeThemeJson(typed).type).toBe("light");
    const host = parseVsCodeThemeValue({ type: "dark", uiTheme: "hc-light", colors }, typed);
    expect(buildVsCodeThemeJson(host).type).toBe("light");
    expect(buildVsCodeThemeJson(parseVsCodeThemeValue({ colors }, host)).type).toBe("dark");
  });

  it("infers an untagged v1 recipe from the final overridden background", () => {
    const legacy = { ...recipe, appearance: undefined, overrides: { background: "#ffffff" } };
    const theme = themeFromEncodedRecipe(encodeRecipeParam(legacy))!;
    expect(buildVsCodeThemeJson(theme).type).toBe("light");
  });
});

describe("derived workbench contrast", () => {
  const pairs = [
    ["button.foreground", "button.background", 4.5],
    ["button.foreground", "button.hoverBackground", 4.5],
    ["badge.foreground", "badge.background", 4.5],
    ["activityBarBadge.foreground", "activityBarBadge.background", 4.5],
    ["statusBarItem.remoteForeground", "statusBarItem.remoteBackground", 4.5],
    ["statusBar.debuggingForeground", "statusBar.debuggingBackground", 4.5],
    ["list.activeSelectionForeground", "list.activeSelectionBackground", 4.5],
    ["list.inactiveSelectionForeground", "list.inactiveSelectionBackground", 4.5],
    ["list.hoverForeground", "list.hoverBackground", 4.5],
    ["editorCodeLens.foreground", "editor.background", 4.5],
    ["input.placeholderForeground", "input.background", 4.5],
    ["editorInlayHint.foreground", "editorInlayHint.background", 4.5],
    ["tab.inactiveForeground", "tab.inactiveBackground", 3.2],
    ["activityBar.inactiveForeground", "activityBar.background", 3.2],
  ] as const;

  function checkContrast(colors: Record<string, string>, name: string) {
    for (const [text, fill, min] of pairs) {
      const ratio = getWcagContrastRatio(colors[text], colors[fill]);
      if (!(ratio >= min))
        throw new Error(`${name}: ${text} on ${fill} is ${ratio}, expected >= ${min}`);
    }
  }

  it("checks final output pairs for the official catalog", () => {
    expect(FEED_CATALOG_ITEMS).toHaveLength(108);
    for (const { id, recipe } of FEED_CATALOG_ITEMS) {
      checkContrast(buildVsCodeThemeJson(recipeToTheme(recipe)).colors, id);
    }
  });

  it.each(["dark", "light"] as const)("checks 1,152 generated %s palettes", (appearance) => {
    let count = 0;
    for (const surface of ["default", "harmonized"] as const) {
      for (const mood of ["safe", "bold"] as const) {
        for (const seed of [0, 1, 1715004, 0xffffffff]) {
          for (let hue = 0; hue < 360; hue += 5) {
            const overrides = generateComposerPalette(hue, mood, seed, appearance, surface);
            const recipe: ThemeRecipe = { schema: 1, appearance, mood, seed, hue, overrides };
            const settings = buildSettingsPayload(recipeToTheme(recipe));
            checkContrast(
              settings["workbench.colorCustomizations"],
              `${surface} ${mood} seed=${seed} hue=${hue}`,
            );
            count++;
          }
        }
      }
    }
    expect(count).toBe(1152);
  });

  it.each([
    ["#ffffff", "#202020", "#007554"],
    ["#101820", "#eeeeee", "#777777"],
    ["#ffffff", "#777777", "#000000"],
    ["#101820", "#777777", "#ffffff"],
    ["#777777", "#777777", "#777777"],
    ["#8c8c8c", "#000000", "#000080"],
  ])(
    "preserves manual colors on %s with %s text and %s accent",
    (background, foreground, accent) => {
      const theme = withLockedRoles(cloneTheme(defaultTheme), ["keyword"]);
      theme.tokens.keyword = { color: accent };
      theme.ui = { background, foreground, selection: foreground, activeLine: foreground };
      const colors = buildSettingsPayload(theme)["workbench.colorCustomizations"];
      expect(buildVsCodeThemeJson(theme).colors).toEqual(colors);
      expect(colors["editor.foreground"]).toBe(foreground);
      expect(colors["editor.selectionBackground"]).toBe(foreground);
      expect(colors["button.background"]).toBe(accent);
      expect(theme.tokens.keyword).toEqual({ color: accent });
      expect(lockedRolesOf(theme)).toEqual(["keyword"]);
      expect(colors["button.hoverBackground"]).not.toBe(accent);
      checkContrast(colors, background);
    },
  );
});

describe("parseVsCodeTheme", () => {
  it("parses VS Code UI colors and token scopes", () => {
    const current = cloneTheme(defaultTheme);
    const raw = JSON.stringify({
      name: "Imported Theme",
      colors: {
        "editor.background": "#111111",
        "editor.foreground": "#eeeeee",
        "editor.selectionBackground": "#333333",
        "editor.lineHighlightBackground": "#222222",
      },
      tokenColors: [
        { scope: "keyword.control", settings: { foreground: "#ff0000" } },
        { scope: ["string.quoted", "constant.numeric"], settings: { foreground: "#00ff00" } },
        { scope: "invalid", settings: { foreground: "#f44747" } },
      ],
    });

    const parsed = parseVsCodeTheme(raw, current);

    expect(parsed.name).toBe("Imported Theme");
    expect(parsed.ui.background).toBe("#111111");
    expect(parsed.ui.foreground).toBe("#eeeeee");
    expect(parsed.ui.selection).toBe("#333333");
    expect(parsed.ui.activeLine).toBe("#222222");
    expect(parsed.tokens.keyword.color).toBe("#ff0000");
    expect(parsed.tokens.string.color).toBe("#00ff00");
    expect(parsed.tokens.number.color).toBe("#00ff00");
    expect(parsed.tokens.error.color).toBe("#f44747");
    expect(parsed.meta.updatedAt).toBeGreaterThanOrEqual(current.meta.updatedAt);
  });

  it("covers high-impact workbench keys so applied themes feel complete", () => {
    const { colors } = buildVsCodeThemeJson(defaultTheme);
    const hex = /^#([0-9a-f]{6}|[0-9a-f]{8})$/i;
    const expected = [
      "editorBracketHighlight.foreground1",
      "editorBracketHighlight.foreground6",
      "editorError.foreground",
      "gitDecoration.modifiedResourceForeground",
      "diffEditor.insertedTextBackground",
      "editor.findMatchBackground",
      "editorSuggestWidget.selectedBackground",
      "scrollbarSlider.background",
      "editorGutter.addedBackground",
      "breadcrumb.activeSelectionForeground",
    ];
    for (const key of expected) {
      expect(colors[key], key).toMatch(hex);
    }
  });

  it("sets exported theme type based on background lightness", () => {
    const darkPayload = buildVsCodeThemeJson(defaultTheme);
    expect(darkPayload.type).toBe("dark");

    const lightTheme = cloneTheme(defaultTheme);
    lightTheme.ui.background = "#f7f8fb";
    lightTheme.ui.foreground = "#111111";
    const lightPayload = buildVsCodeThemeJson(lightTheme);
    expect(lightPayload.type).toBe("light");
  });

  it("keeps current theme values when tokenColors and colors are missing", () => {
    const current = cloneTheme(defaultTheme);
    const parsed = parseVsCodeTheme(JSON.stringify({ name: "Only Name" }), current);

    expect(parsed.name).toBe("Only Name");
    expect(parsed.ui).toEqual(current.ui);
    expect(parsed.tokens).toEqual(current.tokens);
  });

  it("falls back safely on invalid VS Code theme JSON", () => {
    const current = cloneTheme(defaultTheme);
    expect(() => parseVsCodeTheme("{not-json", current)).not.toThrow();
    const parsed = parseVsCodeTheme("{not-json", current);
    expect(parsed.ui).toEqual(current.ui);
    expect(parsed.tokens).toEqual(current.tokens);
  });

  it("builds settings snippet with expected VS Code keys", () => {
    const snippet = buildSettingsSnippet(defaultTheme);
    const parsed = JSON.parse(snippet) as {
      "workbench.colorCustomizations": Record<string, string>;
      "editor.tokenColorCustomizations": Record<string, unknown>;
      "editor.semanticTokenColorCustomizations": {
        enabled: boolean;
        rules: Record<string, { foreground: string }>;
      };
      "editor.fontFamily": string;
      "editor.fontSize": number;
      "editor.fontLigatures": boolean;
      "terminal.integrated.fontFamily": string;
      "terminal.integrated.fontSize": number;
    };

    expect(parsed["workbench.colorCustomizations"]).toBeTruthy();
    expect(parsed["editor.tokenColorCustomizations"]).toBeTruthy();
    expect(parsed["editor.semanticTokenColorCustomizations"]).toBeTruthy();
    expect(parsed["workbench.colorCustomizations"]["terminal.background"]).toBe(
      defaultTheme.ui.background,
    );
    expect(parsed["workbench.colorCustomizations"]["terminal.ansiRed"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(parsed["workbench.colorCustomizations"]["sideBar.background"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(parsed["workbench.colorCustomizations"]["activityBar.background"]).toMatch(
      /^#[0-9a-f]{6}$/,
    );
    expect(parsed["workbench.colorCustomizations"]["tab.activeBackground"]).toMatch(
      /^#[0-9a-f]{6}$/,
    );
    expect(parsed["workbench.colorCustomizations"]["panel.background"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(parsed["workbench.colorCustomizations"]["button.background"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(parsed["editor.semanticTokenColorCustomizations"].enabled).toBe(true);
    expect(parsed["editor.semanticTokenColorCustomizations"].rules.method.foreground).toBe(
      defaultTheme.tokens.function.color,
    );
    expect(parsed["editor.fontFamily"]).toContain(defaultTheme.typography.editorFontFamily);
    expect(parsed["editor.fontSize"]).toBe(defaultTheme.typography.editorFontSize);
    expect(parsed["editor.fontLigatures"]).toBe(defaultTheme.typography.editorLigatures);
    expect(parsed["terminal.integrated.fontFamily"]).toContain(
      defaultTheme.typography.terminalFontFamily,
    );
    expect(parsed["terminal.integrated.fontSize"]).toBe(defaultTheme.typography.terminalFontSize);
  });

  it("builds exported theme json with expanded workbench and semantic colors", () => {
    const payload = buildVsCodeThemeJson(defaultTheme) as {
      semanticHighlighting: boolean;
      colors: Record<string, string>;
      semanticTokenColors: Record<string, { foreground: string }>;
    };

    expect(payload.semanticHighlighting).toBe(true);
    expect(payload.colors["sideBar.background"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(payload.colors["activityBar.background"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(payload.colors["button.background"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(payload.semanticTokenColors.method.foreground).toBe(defaultTheme.tokens.function.color);
    expect(payload.semanticTokenColors.property.foreground).toBe(
      defaultTheme.tokens.property.color,
    );
  });

  it("imports semantic token colors and typography settings from current VS Code snapshot", () => {
    const current = cloneTheme(defaultTheme);
    const parsed = parseVsCodeTheme(
      JSON.stringify({
        name: "Current Theme Snapshot",
        colors: {
          "editor.background": "#101820",
          "editor.foreground": "#f8fafc",
        },
        semanticTokenColors: {
          method: { foreground: "#aabbcc" },
          property: { foreground: "#ddeeff" },
        },
        "editor.fontFamily": "'IBM Plex Mono', 'SF Mono', monospace",
        "editor.fontSize": 16,
        "editor.lineHeight": 26,
        "editor.fontLigatures": false,
        "terminal.integrated.fontFamily": "'Berkeley Mono', monospace",
        "terminal.integrated.fontSize": 13,
        "terminal.integrated.lineHeight": 1.35,
      }),
      current,
    );

    expect(parsed.name).toBe("Current Theme Snapshot");
    expect(parsed.tokens.function.color).toBe("#aabbcc");
    expect(parsed.tokens.property.color).toBe("#ddeeff");
    expect(parsed.typography.editorFontFamily).toBe("IBM Plex Mono");
    expect(parsed.typography.editorFontSize).toBe(16);
    expect(parsed.typography.editorLineHeight).toBeCloseTo(1.63, 2);
    expect(parsed.typography.editorLigatures).toBe(false);
    expect(parsed.typography.terminalFontFamily).toBe("Berkeley Mono");
    expect(parsed.typography.terminalFontSize).toBe(13);
    expect(parsed.typography.terminalLineHeight).toBe(1.35);
  });

  it("keeps locked token colors when importing TextMate and semantic token colors", () => {
    const current = withLockedRoles(cloneTheme(defaultTheme), ["keyword", "property"]);
    const lockedKeyword = current.tokens.keyword.color;
    const lockedProperty = current.tokens.property.color;

    const parsed = parseVsCodeTheme(
      JSON.stringify({
        tokenColors: [
          { scope: "keyword.control", settings: { foreground: "#ff0000" } },
          { scope: "string.quoted", settings: { foreground: "#00ff00" } },
        ],
        semanticTokenColors: {
          property: { foreground: "#ddeeff" },
          method: { foreground: "#aabbcc" },
        },
      }),
      current,
    );

    expect(parsed.tokens.keyword.color).toBe(lockedKeyword);
    expect(parsed.tokens.property.color).toBe(lockedProperty);
    expect(lockedRolesOf(parsed)).toEqual(["keyword", "property"]);
    expect(parsed.tokens.string.color).toBe("#00ff00");
    expect(parsed.tokens.function.color).toBe("#aabbcc");
  });

  it("maps method/member scopes to function/property tokens", () => {
    const current = cloneTheme(defaultTheme);
    const parsed = parseVsCodeTheme(
      JSON.stringify({
        tokenColors: [
          { scope: "meta.method.ts", settings: { foreground: "#112233" } },
          { scope: "variable.other.member.ts", settings: { foreground: "#445566" } },
        ],
      }),
      current,
    );

    expect(parsed.tokens.function.color).toBe("#112233");
    expect(parsed.tokens.property.color).toBe("#445566");
  });

  it("prefers variable scopes before constant-like suffixes", () => {
    const current = cloneTheme(defaultTheme);
    const parsed = parseVsCodeTheme(
      JSON.stringify({
        tokenColors: [{ scope: "variable.other.constant.ts", settings: { foreground: "#998877" } }],
      }),
      current,
    );

    expect(parsed.tokens.variable.color).toBe("#998877");
    expect(parsed.tokens.number.color).toBe(current.tokens.number.color);
  });

  it("falls back to current colors when incoming hex values are invalid", () => {
    const current = cloneTheme(defaultTheme);
    const parsed = parseVsCodeTheme(
      JSON.stringify({
        colors: {
          "editor.background": "#12",
          "editor.foreground": "#zzzzzz",
          "editor.selectionBackground": "no-color",
        },
        tokenColors: [{ scope: "keyword.control", settings: { foreground: "#xyzxyz" } }],
      }),
      current,
    );

    expect(parsed.ui.background).toBe(current.ui.background);
    expect(parsed.ui.foreground).toBe(current.ui.foreground);
    expect(parsed.ui.selection).toBe(current.ui.selection);
    expect(parsed.tokens.keyword.color).toBe(current.tokens.keyword.color);
  });

  it("ignores unknown scopes and keeps existing token values", () => {
    const current = cloneTheme(defaultTheme);
    const parsed = parseVsCodeTheme(
      JSON.stringify({
        tokenColors: [{ scope: "meta.custom.scope", settings: { foreground: "#123456" } }],
      }),
      current,
    );

    expect(parsed.tokens).toEqual(current.tokens);
  });

  it("ignores malformed scope entries and still applies valid token rules", () => {
    const current = cloneTheme(defaultTheme);
    const parsed = parseVsCodeTheme(
      JSON.stringify({
        tokenColors: [
          { scope: 123, settings: { foreground: "#abcdef" } },
          { scope: ["keyword.control", 42], settings: { foreground: "#112233" } },
        ],
      }),
      current,
    );

    expect(parsed.tokens.keyword.color).toBe("#112233");
    expect(parsed.tokens.string.color).toBe(current.tokens.string.color);
  });

  it("ignores non-string name and color entries", () => {
    const current = cloneTheme(defaultTheme);
    const parsed = parseVsCodeTheme(
      JSON.stringify({
        name: 123,
        colors: {
          "editor.background": "#010203",
          "editor.foreground": 42,
          "editor.selectionBackground": null,
        },
      }),
      current,
    );

    expect(parsed.name).toBe(current.name);
    expect(parsed.ui.background).toBe("#010203");
    expect(parsed.ui.foreground).toBe(current.ui.foreground);
    expect(parsed.ui.selection).toBe(current.ui.selection);
  });

  it("ignores non-array tokenColors payload", () => {
    const current = cloneTheme(defaultTheme);
    const parsed = parseVsCodeTheme(
      JSON.stringify({
        tokenColors: { scope: "keyword.control", settings: { foreground: "#ffffff" } },
      }),
      current,
    );

    expect(parsed.tokens).toEqual(current.tokens);
  });

  it("skips null and primitive tokenColor entries while parsing valid ones", () => {
    const current = cloneTheme(defaultTheme);
    const parsed = parseVsCodeTheme(
      JSON.stringify({
        tokenColors: [
          null,
          "bad",
          [],
          { scope: "keyword.control", settings: { foreground: "#778899" } },
        ],
      }),
      current,
    );

    expect(parsed.tokens.keyword.color).toBe("#778899");
  });

  it("handles non-object root payloads without crashing", () => {
    const current = cloneTheme(defaultTheme);

    expect(() => parseVsCodeTheme("null", current)).not.toThrow();
    expect(() => parseVsCodeTheme("42", current)).not.toThrow();
    expect(() => parseVsCodeTheme("[]", current)).not.toThrow();

    const parsed = parseVsCodeTheme("null", current);
    expect(parsed.name).toBe(current.name);
    expect(parsed.ui).toEqual(current.ui);
    expect(parsed.tokens).toEqual(current.tokens);
  });

  it("ignores array-based colors payloads", () => {
    const current = cloneTheme(defaultTheme);
    const parsed = parseVsCodeTheme(
      JSON.stringify({
        colors: ["#ffffff", "#000000"],
      }),
      current,
    );

    expect(parsed.ui).toEqual(current.ui);
  });

  it("reads explicit editor color keys even when special keys exist", () => {
    const current = cloneTheme(defaultTheme);
    const parsed = parseVsCodeTheme(
      '{"colors":{"__proto__":"#ffffff","editor.background":"#223344"}}',
      current,
    );

    expect(parsed.ui.background).toBe("#223344");
    expect(parsed.ui.foreground).toBe(current.ui.foreground);
    expect(Object.getPrototypeOf(parsed.ui)).toBe(Object.prototype);
  });

  it("parses pre-decoded VS Code payload values", () => {
    const current = cloneTheme(defaultTheme);
    const parsed = parseVsCodeThemeValue(
      {
        name: "Decoded",
        colors: {
          "editor.background": "#0f0f10",
        },
      },
      current,
    );

    expect(parsed.name).toBe("Decoded");
    expect(parsed.ui.background).toBe("#0f0f10");
    expect(parsed.ui.foreground).toBe(current.ui.foreground);
  });

  it("keeps Light workbench rails and surfaces cool neutral (B >= R) on pure white backgrounds", () => {
    const pureWhite = cloneTheme(defaultTheme);
    pureWhite.ui.background = "#ffffff";
    pureWhite.ui.foreground = "#14171c";
    pureWhite.ui.selection = "#dde5f2";
    pureWhite.ui.activeLine = "#f5f7fa";

    const { colors } = buildVsCodeThemeJson(pureWhite);
    const surfaceKeys = [
      "editorGroupHeader.tabsBackground",
      "tab.inactiveBackground",
      "sideBar.background",
      "activityBar.background",
      "titleBar.activeBackground",
      "statusBar.background",
      "tab.border",
    ];
    for (const key of surfaceKeys) {
      const hex = colors[key];
      expect(hex, key).toMatch(/^#[0-9a-f]{6}$/i);
      const r = Number.parseInt(hex.slice(1, 3), 16);
      const b = Number.parseInt(hex.slice(5, 7), 16);
      expect(b, `${key}=${hex} must satisfy B >= R`).toBeGreaterThanOrEqual(r);
    }
  });
});
