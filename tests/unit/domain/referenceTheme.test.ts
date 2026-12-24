import { describe, expect, it } from "vitest";
import {
  parseChangedReferenceTheme,
  parseReferenceTheme,
} from "../../../src/app/reference/referenceDraft";
import { cloneTheme, referenceSeed } from "../../../src/shared/model/models";

describe("parseReferenceTheme", () => {
  it("returns null for invalid JSON input", () => {
    expect(parseReferenceTheme("{bad-json", referenceSeed)).toBeNull();
  });

  it("applies parsed fields and keeps missing fields from fallback theme", () => {
    const fallback = cloneTheme(referenceSeed);
    fallback.tokens.string.color = "#123456";

    const parsed = parseReferenceTheme(
      JSON.stringify({
        name: "Imported Ref",
        tokenColors: [{ scope: "keyword", settings: { foreground: "#abcdef" } }],
      }),
      fallback,
    );

    expect(parsed).not.toBeNull();
    expect(parsed?.name).toBe("Imported Ref");
    expect(parsed?.tokens.keyword.color).toBe("#abcdef");
    expect(parsed?.tokens.string.color).toBe("#123456");
  });
});

describe("loading a reference theme", () => {
  it.each([
    [
      "same name and colors",
      {
        name: referenceSeed.name,
        colors: { "editor.background": referenceSeed.ui.background.toUpperCase() },
      },
    ],
    [
      "unknown token scope",
      { tokenColors: [{ scope: "meta.custom.scope", settings: { foreground: "#123456" } }] },
    ],
    [
      "malformed color",
      { tokenColors: [{ scope: "keyword.control", settings: { foreground: "#xyzxyz" } }] },
    ],
  ])("keeps the current source for %s", (_, value) => {
    const raw = JSON.stringify(value);
    expect(parseReferenceTheme(raw, referenceSeed)).not.toBeNull();
    expect(parseChangedReferenceTheme(raw, referenceSeed)).toBeNull();
  });

  it.each([
    ["name", { name: "Imported Ref" }, { name: "Imported Ref" }],
    [
      "editor",
      { colors: { "editor.selectionBackground": "#123456" } },
      { ui: { selection: "#123456" } },
    ],
    [
      "token",
      { tokenColors: [{ scope: "keyword.control", settings: { foreground: "#ff00aa" } }] },
      { tokens: { keyword: { color: "#ff00aa" } } },
    ],
  ])("accepts a single %s change", (_, value, expected) => {
    expect(parseChangedReferenceTheme(JSON.stringify(value), referenceSeed)).toMatchObject(
      expected,
    );
  });
});

describe("external VS Code theme JSON/JSONC import (Web Sources)", () => {
  const realThemeFixtures: Array<{
    name: string;
    bg: string;
    keyword: string;
    jsonc: string;
  }> = [
    {
      name: "Dracula Official",
      bg: "#282a36",
      keyword: "#ff79c6",
      jsonc: `\uFEFF{
        // Dracula theme with schema URL and trailing commas
        "$schema": "vscode://schemas/color-theme",
        "name": "Dracula Official",
        "colors": {
          "editor.background": "#282a36",
          "editor.foreground": "#f8f8f2",
          "editor.selectionBackground": "#44475a",
          "editor.lineHighlightBackground": "#44475a75",
        },
        /* 10 syntax roles */
        "tokenColors": [
          { "scope": "keyword", "settings": { "foreground": "#ff79c6" } },
          { "scope": "entity.name.function", "settings": { "foreground": "#50fa7b" } },
          { "scope": "string", "settings": { "foreground": "#f1fa8c" } },
          { "scope": "constant.numeric", "settings": { "foreground": "#bd93f9" } },
          { "scope": "comment", "settings": { "foreground": "#6272a4" } },
          { "scope": "entity.name.class", "settings": { "foreground": "#8be9fd" } },
          { "scope": "variable", "settings": { "foreground": "#f8f8f2" } },
          { "scope": "keyword.operator", "settings": { "foreground": "#ff79c6" } },
          { "scope": "variable.other.property", "settings": { "foreground": "#8be9fd" } },
          { "scope": "invalid", "settings": { "foreground": "#ff5555" } },
        ],
      }`,
    },
    {
      name: "Tokyo Night",
      bg: "#1a1b26",
      keyword: "#bb9af7",
      jsonc: `{
        // https://github.com/enkia/tokyo-night-vscode-theme
        "name": "Tokyo Night",
        "colors": {
          "editor.background": "#1a1b26",
          "editor.foreground": "#c0caf5",
          "editor.selectionBackground": "#283457",
          "editor.lineHighlightBackground": "#292e42",
        },
        "tokenColors": [
          { "scope": "keyword", "settings": { "foreground": "#bb9af7" } },
          { "scope": "entity.name.function", "settings": { "foreground": "#7aa2f7" } },
          { "scope": "string", "settings": { "foreground": "#9ece6a" } },
          { "scope": "constant.numeric", "settings": { "foreground": "#ff9e64" } },
          { "scope": "comment", "settings": { "foreground": "#565f89" } },
          { "scope": "entity.name.type", "settings": { "foreground": "#2ac3de" } },
          { "scope": "variable", "settings": { "foreground": "#c0caf5" } },
          { "scope": "keyword.operator", "settings": { "foreground": "#89ddff" } },
          { "scope": "variable.other.property", "settings": { "foreground": "#73daca" } },
          { "scope": "invalid", "settings": { "foreground": "#f7768e" } },
        ],
      }`,
    },
    {
      name: "Nord",
      bg: "#2e3440",
      keyword: "#81a1c1",
      jsonc: `{
        "name": "Nord",
        "colors": {
          "editor.background": "#2e3440",
          "editor.foreground": "#d8dee9",
          "editor.selectionBackground": "#434c5e",
          "editor.lineHighlightBackground": "#3b4252",
        },
        "tokenColors": [
          { "scope": "keyword", "settings": { "foreground": "#81a1c1" } },
          { "scope": "entity.name.function", "settings": { "foreground": "#88c0d0" } },
          { "scope": "string", "settings": { "foreground": "#a3be8c" } },
          { "scope": "constant.numeric", "settings": { "foreground": "#b48ead" } },
          { "scope": "comment", "settings": { "foreground": "#616e88" } },
          { "scope": "entity.name.type", "settings": { "foreground": "#8fbcbb" } },
          { "scope": "variable", "settings": { "foreground": "#d8dee9" } },
          { "scope": "keyword.operator", "settings": { "foreground": "#81a1c1" } },
          { "scope": "variable.other.property", "settings": { "foreground": "#8fbcbb" } },
          { "scope": "invalid", "settings": { "foreground": "#bf616a" } },
        ],
      }`,
    },
    {
      name: "One Dark Pro",
      bg: "#282c34",
      keyword: "#c678dd",
      jsonc: `{
        "name": "One Dark Pro",
        "colors": {
          "editor.background": "#282c34",
          "editor.foreground": "#abb2bf",
          "editor.selectionBackground": "#3e4451",
          "editor.lineHighlightBackground": "#2c313c",
        },
        "tokenColors": [
          { "scope": "keyword", "settings": { "foreground": "#c678dd" } },
          { "scope": "entity.name.function", "settings": { "foreground": "#61afef" } },
          { "scope": "string", "settings": { "foreground": "#98c379" } },
          { "scope": "constant.numeric", "settings": { "foreground": "#d19a66" } },
          { "scope": "comment", "settings": { "foreground": "#5c6370" } },
          { "scope": "entity.name.type", "settings": { "foreground": "#e5c07b" } },
          { "scope": "variable", "settings": { "foreground": "#e06c75" } },
          { "scope": "keyword.operator", "settings": { "foreground": "#56b6c2" } },
          { "scope": "variable.other.property", "settings": { "foreground": "#d19a66" } },
          { "scope": "invalid", "settings": { "foreground": "#be5046" } },
        ],
      }`,
    },
    {
      name: "GitHub Light",
      bg: "#ffffff",
      keyword: "#cf222e",
      jsonc: `{
        "name": "GitHub Light",
        "colors": {
          "editor.background": "#ffffff",
          "editor.foreground": "#24292f",
          "editor.selectionBackground": "#0969da33",
          "editor.lineHighlightBackground": "#f6f8fa",
        },
        "tokenColors": [
          { "scope": "keyword", "settings": { "foreground": "#cf222e" } },
          { "scope": "entity.name.function", "settings": { "foreground": "#8250df" } },
          { "scope": "string", "settings": { "foreground": "#0a3069" } },
          { "scope": "constant.numeric", "settings": { "foreground": "#0550ae" } },
          { "scope": "comment", "settings": { "foreground": "#6e7781" } },
          { "scope": "entity.name.type", "settings": { "foreground": "#953800" } },
          { "scope": "variable", "settings": { "foreground": "#24292f" } },
          { "scope": "keyword.operator", "settings": { "foreground": "#0550ae" } },
          { "scope": "variable.other.property", "settings": { "foreground": "#116329" } },
          { "scope": "invalid", "settings": { "foreground": "#cf222e" } },
        ],
      }`,
    },
  ];

  it("parses Dracula, Tokyo Night, Nord, One Dark Pro, and GitHub Light JSONC cleanly across 14 roles", () => {
    for (const fixture of realThemeFixtures) {
      const theme = parseChangedReferenceTheme(fixture.jsonc, referenceSeed);
      expect(theme?.name, fixture.name).toBe(fixture.name);
      expect(theme?.ui.background, fixture.name).toBe(fixture.bg);
      expect(theme?.tokens.keyword.color, fixture.name).toBe(fixture.keyword);
      expect(theme?.ui.selection, fixture.name).toMatch(/^#[0-9a-f]{6}$/);
      expect(theme?.ui.activeLine, fixture.name).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("rejects non-object JSON roots and unterminated JSONC comments cleanly without crashing", () => {
    for (const invalid of ["null", "[]", "42", '"just a string"', '{"name":"x" /* unclosed']) {
      expect(parseReferenceTheme(invalid, referenceSeed), invalid).toBeNull();
      expect(parseChangedReferenceTheme(invalid, referenceSeed), invalid).toBeNull();
    }
  });
});
