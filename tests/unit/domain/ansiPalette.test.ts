import { describe, expect, it } from "vitest";
import {
  ANSI_CHROMATIC_MIN_CONTRAST,
  ANSI_MUTED_MIN_CONTRAST,
  deriveAnsiPalette,
  type AnsiPalette,
} from "../../../src/shared/domain/ansiPalette";
import {
  clampHue,
  getContrastRatio,
  hexToOklch,
  isDarkColor,
} from "../../../src/shared/domain/colorMath";
import { parseVsCodeTheme } from "../../../src/shared/infra/vscodeParser";
import { famousThemes } from "../../../src/shared/model/famousThemes";
import { cloneTheme, defaultTheme, type Theme } from "../../../src/shared/model/models";

const CHROMATIC_SLOTS = [
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
] as const;

const NORMAL_BRIGHT_PAIRS = [
  ["red", "brightRed"],
  ["green", "brightGreen"],
  ["yellow", "brightYellow"],
  ["blue", "brightBlue"],
  ["magenta", "brightMagenta"],
  ["cyan", "brightCyan"],
] as const;

const isHueInWindow = (hue: number, minHue: number, maxHue: number) => {
  const h = clampHue(hue);
  return minHue <= maxHue ? h >= minHue && h <= maxHue : h >= minHue || h <= maxHue;
};

const allSlotsValidHex = (ansi: AnsiPalette) => {
  for (const value of Object.values(ansi)) {
    expect(value).toMatch(/^#[0-9a-f]{6}$/);
  }
};

const famousToThemes = (): Theme[] =>
  famousThemes.map((entry) => parseVsCodeTheme(entry.json, defaultTheme));

describe("deriveAnsiPalette", () => {
  it("keeps red and yellow distinct on a mid-gray terminal background", () => {
    const theme = cloneTheme(defaultTheme);
    theme.ui.background = "#8c8c8c";
    theme.ui.foreground = "#000000";
    for (const token of Object.values(theme.tokens)) token.color = "#000080";
    theme.tokens.error.color = "#471600";

    const ansi = deriveAnsiPalette(theme);
    expect(ansi.red).toBe("#471600");
    expect(ansi.yellow).toBe("#382100");
    expect(ansi.brightYellow).not.toBe(ansi.brightRed);
  });

  it("preserves terminal chrome and produces valid 6-digit hex values across all 16 slots", () => {
    const ansi = deriveAnsiPalette(defaultTheme);
    allSlotsValidHex(ansi);

    expect(ansi.background).toBe(defaultTheme.ui.background);
    expect(ansi.foreground).toBe(defaultTheme.ui.foreground);
    expect(ansi.cursor).toBe(defaultTheme.ui.foreground);
    expect(ansi.white).toBe(defaultTheme.ui.foreground);
    expect(ansi.brightWhite).not.toBe(defaultTheme.ui.foreground);
  });

  it("enforces >= 4.5:1 contrast for ANSI 1-6 & 9-14 and >= 3.0:1 for brightBlack across defaultTheme and all 30 starter themes", () => {
    const catalog: Theme[] = [defaultTheme, ...famousToThemes()];

    expect(catalog.length).toBeGreaterThanOrEqual(31);

    for (const theme of catalog) {
      const ansi = deriveAnsiPalette(theme);
      allSlotsValidHex(ansi);

      for (const slot of CHROMATIC_SLOTS) {
        const ratio = getContrastRatio(ansi[slot], ansi.background);
        expect(
          ratio,
          `${theme.name} [${slot}=${ansi[slot]}] vs bg ${ansi.background}`,
        ).toBeGreaterThanOrEqual(ANSI_CHROMATIC_MIN_CONTRAST);
      }

      const mutedRatio = getContrastRatio(ansi.brightBlack, ansi.background);
      expect(
        mutedRatio,
        `${theme.name} [brightBlack=${ansi.brightBlack}] vs bg ${ansi.background}`,
      ).toBeGreaterThanOrEqual(ANSI_MUTED_MIN_CONTRAST);
    }
  });

  it("deepens bright variants on Light themes instead of washing them into white", () => {
    const lightThemes = famousToThemes().filter((theme) => !isDarkColor(theme.ui.background));

    expect(lightThemes.length).toBeGreaterThanOrEqual(8);

    for (const theme of lightThemes) {
      const ansi = deriveAnsiPalette(theme);
      expect(isDarkColor(ansi.background)).toBe(false);

      // Black is deep readable ink; brightWhite is readable secondary ink on light bg.
      expect(getContrastRatio(ansi.black, ansi.background)).toBeGreaterThanOrEqual(
        ANSI_CHROMATIC_MIN_CONTRAST,
      );
      expect(getContrastRatio(ansi.brightWhite, ansi.background)).toBeGreaterThanOrEqual(
        ANSI_CHROMATIC_MIN_CONTRAST,
      );

      for (const [normalKey, brightKey] of NORMAL_BRIGHT_PAIRS) {
        const normalOklch = hexToOklch(ansi[normalKey]);
        const brightOklch = hexToOklch(ansi[brightKey]);
        expect(ansi[brightKey], `${theme.name} ${brightKey} distinct`).not.toBe(ansi[normalKey]);
        // Never washed out into near-white; bright stays deeper/punchier than normal on Light bg.
        expect(
          brightOklch.l,
          `${theme.name} ${brightKey} L=${brightOklch.l.toFixed(3)} <= ${normalKey} L=${normalOklch.l.toFixed(3)}`,
        ).toBeLessThanOrEqual(normalOklch.l + 0.005);
        expect(brightOklch.l).toBeLessThan(0.75);
      }
    }
  });

  it("lifts bright variants cleanly on Dark themes while keeping them distinct", () => {
    const darkThemes = [
      defaultTheme,
      ...famousToThemes().filter((theme) => isDarkColor(theme.ui.background)),
    ];

    expect(darkThemes.length).toBeGreaterThanOrEqual(23);

    for (const theme of darkThemes) {
      const ansi = deriveAnsiPalette(theme);
      for (const [normalKey, brightKey] of NORMAL_BRIGHT_PAIRS) {
        const normalOklch = hexToOklch(ansi[normalKey]);
        const brightOklch = hexToOklch(ansi[brightKey]);
        expect(ansi[brightKey], `${theme.name} ${brightKey} distinct`).not.toBe(ansi[normalKey]);
        expect(
          brightOklch.l,
          `${theme.name} ${brightKey} L=${brightOklch.l.toFixed(3)} >= ${normalKey} L=${normalOklch.l.toFixed(3)}`,
        ).toBeGreaterThanOrEqual(normalOklch.l - 0.01);
      }
    }
  });

  it("preserves semantic ANSI hue families even when syntax tokens use atypical hues (e.g. violet strings, blue functions)", () => {
    const violetTheme = cloneTheme(defaultTheme);
    violetTheme.name = "Violet Monochrome Test";
    violetTheme.ui.background = "#14121f";
    violetTheme.ui.foreground = "#e6e1f5";
    violetTheme.tokens.string.color = "#c084fc"; // violet string!
    violetTheme.tokens.function.color = "#60a5fa"; // blue function!
    violetTheme.tokens.keyword.color = "#a78bfa"; // violet keyword!
    violetTheme.tokens.type.color = "#818cf8"; // indigo type!
    violetTheme.tokens.property.color = "#d8b4fe"; // lavender property!
    violetTheme.tokens.number.color = "#c4b5fd";
    violetTheme.tokens.error.color = "#e879f9"; // magenta error!

    const ansi = deriveAnsiPalette(violetTheme);

    expect(isHueInWindow(hexToOklch(ansi.red).h, 350, 46)).toBe(true);
    expect(isHueInWindow(hexToOklch(ansi.green).h, 115, 178)).toBe(true);
    expect(isHueInWindow(hexToOklch(ansi.yellow).h, 52, 115)).toBe(true);
    expect(isHueInWindow(hexToOklch(ansi.cyan).h, 172, 226)).toBe(true);
    expect(isHueInWindow(hexToOklch(ansi.blue).h, 222, 280)).toBe(true);
    expect(isHueInWindow(hexToOklch(ansi.magenta).h, 280, 352)).toBe(true);

    for (const slot of CHROMATIC_SLOTS) {
      expect(getContrastRatio(ansi[slot], ansi.background)).toBeGreaterThanOrEqual(
        ANSI_CHROMATIC_MIN_CONTRAST,
      );
    }
  });

  it("produces semantic ANSI hues and valid contrast even for a completely achromatic monochrome light theme", () => {
    const monoLight = cloneTheme(defaultTheme);
    monoLight.name = "Huefy Light";
    monoLight.ui.background = "#f8f9fb";
    monoLight.ui.foreground = "#181a1f";
    monoLight.tokens.comment.color = "#b8bec8"; // low contrast comment
    monoLight.tokens.string.color = "#4b525c";
    monoLight.tokens.function.color = "#2f343c";
    monoLight.tokens.keyword.color = "#1f242c";
    monoLight.tokens.type.color = "#3b414a";
    monoLight.tokens.property.color = "#545b66";
    monoLight.tokens.number.color = "#3d444e";
    monoLight.tokens.error.color = "#262b33";

    const ansi = deriveAnsiPalette(monoLight);

    expect(isHueInWindow(hexToOklch(ansi.red).h, 350, 46)).toBe(true);
    expect(isHueInWindow(hexToOklch(ansi.green).h, 115, 178)).toBe(true);
    expect(isHueInWindow(hexToOklch(ansi.yellow).h, 52, 115)).toBe(true);
    expect(isHueInWindow(hexToOklch(ansi.cyan).h, 172, 226)).toBe(true);
    expect(isHueInWindow(hexToOklch(ansi.blue).h, 222, 280)).toBe(true);
    expect(isHueInWindow(hexToOklch(ansi.magenta).h, 280, 352)).toBe(true);

    for (const slot of CHROMATIC_SLOTS) {
      expect(getContrastRatio(ansi[slot], ansi.background)).toBeGreaterThanOrEqual(
        ANSI_CHROMATIC_MIN_CONTRAST,
      );
    }
    expect(getContrastRatio(ansi.brightBlack, ansi.background)).toBeGreaterThanOrEqual(
      ANSI_MUTED_MIN_CONTRAST,
    );
  });
});
