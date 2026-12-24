import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyGlobalAdjust,
  buildReferenceSuggestionTheme,
  clampHue,
  enforceContrast,
  getContrastRatio,
  getWcagLevel,
  hexToOklch,
  normalizeHex,
  oklchToHex,
  randomizeThemeWithHarmony,
} from "../../../src/shared/domain/colorEngine";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";

afterEach(() => {
  vi.restoreAllMocks();
});

const createSeededRng = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
};

describe("colorEngine", () => {
  it("normalizes valid hex and falls back for invalid values", () => {
    expect(normalizeHex("#ABCDEF", "#000000")).toBe("#abcdef");
    expect(normalizeHex("not-a-color", "#123456")).toBe("#123456");
  });

  it("keeps already compliant colors unchanged", () => {
    const adjusted = enforceContrast("#ffffff", "#0b1221", 4.5);
    expect(adjusted).toBe("#ffffff");
    expect(getContrastRatio(adjusted, "#0b1221")).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ["#303030", "#1f1f1f"],
    ["#dadada", "#e0e0e0"],
    ["#707070", "#707070"],
  ])("meets the contrast target rather than just improving %s on %s", (color, background) => {
    const adjusted = enforceContrast(color, background, 4.5);
    expect(getContrastRatio(adjusted, background)).toBeGreaterThanOrEqual(4.5);
  });

  it("round-trips oklch to hex output format", () => {
    const oklch = hexToOklch("#7cd4c6");
    const hex = oklchToHex(oklch);
    expect(hex).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("wraps hue values into the 0-360 range", () => {
    expect(clampHue(undefined)).toBe(0);
    expect(clampHue(Number.NaN)).toBe(0);
    expect(clampHue(725)).toBe(5);
    expect(clampHue(-15)).toBe(345);
  });

  it("returns WCAG levels for common thresholds", () => {
    expect(getWcagLevel(7)).toBe("AAA");
    expect(getWcagLevel(4.5)).toBe("AA");
    expect(getWcagLevel(3.9)).toBe("Fail");
  });

  it("returns expected contrast anchors for black and white", () => {
    expect(getContrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 2);
    expect(getContrastRatio("#123456", "#123456")).toBeCloseTo(1, 4);
  });

  it("keeps locked tokens unchanged in global adjust", () => {
    const theme = cloneTheme(defaultTheme);
    theme.tokens.keyword.locked = true;
    const next = applyGlobalAdjust(theme.tokens, theme.ui.background, "vivid");
    expect(next.keyword.color).toBe(theme.tokens.keyword.color);
  });

  it("preserves locked tokens while randomizing", () => {
    vi.spyOn(Math, "random").mockImplementation(() => 0.5);
    const theme = cloneTheme(defaultTheme);
    theme.tokens.keyword.locked = true;
    const randomized = randomizeThemeWithHarmony(theme, "safe");

    expect(randomized.tokens.keyword.color).toBe(theme.tokens.keyword.color);
    expect(randomized.tokens.string.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(randomized.ui.background).toMatch(/^#[0-9a-f]{6}$/);
    expect(randomized.ui.background).not.toBe(theme.ui.background);
    expect(randomized.ui.selection).toMatch(/^#[0-9a-f]{6}$/);
    expect(randomized.ui.activeLine).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("supports deterministic harmony randomization with an injected rng", () => {
    const mathSpy = vi.spyOn(Math, "random");
    const theme = cloneTheme(defaultTheme);

    const first = randomizeThemeWithHarmony(theme, "safe", undefined, createSeededRng(1234));
    const second = randomizeThemeWithHarmony(theme, "safe", undefined, createSeededRng(1234));

    expect(first).toEqual(second);
    expect(mathSpy).not.toHaveBeenCalled();
  });

  it("builds refined reference suggestions with stronger but valid surfaces", () => {
    const theme = cloneTheme(defaultTheme);
    const refined = buildReferenceSuggestionTheme(theme, "refined");

    expect(refined.name).toContain("Refined");
    expect(refined.ui.background).toMatch(/^#[0-9a-f]{6}$/);
    expect(refined.ui.background).not.toBe(theme.ui.background);
    expect(refined.tokens.keyword.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(
      getContrastRatio(refined.tokens.keyword.color, refined.ui.background),
    ).toBeGreaterThanOrEqual(4.5);
    expect(refined.typography.editorLineHeight).toBeLessThan(theme.typography.editorLineHeight);
  });

  it("builds warmer and cooler suggestions with distinct backgrounds", () => {
    const cooler = buildReferenceSuggestionTheme(defaultTheme, "cooler");
    const warmer = buildReferenceSuggestionTheme(defaultTheme, "warmer");

    expect(cooler.name).toContain("Cool Focus");
    expect(warmer.name).toContain("Warm Studio");
    expect(cooler.ui.background).not.toBe(defaultTheme.ui.background);
    expect(warmer.ui.background).not.toBe(defaultTheme.ui.background);
    expect(cooler.ui.background).not.toBe(warmer.ui.background);
    expect(
      getContrastRatio(cooler.tokens.function.color, cooler.ui.background),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      getContrastRatio(warmer.tokens.string.color, warmer.ui.background),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps global vivid and soft adjustments contrast-safe", () => {
    const vivid = applyGlobalAdjust(defaultTheme.tokens, defaultTheme.ui.background, "vivid");
    const soft = applyGlobalAdjust(defaultTheme.tokens, defaultTheme.ui.background, "soft");

    expect(vivid.keyword.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(soft.keyword.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(
      getContrastRatio(vivid.keyword.color, defaultTheme.ui.background),
    ).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(soft.keyword.color, defaultTheme.ui.background)).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(
      getContrastRatio(vivid.comment.color, defaultTheme.ui.background),
    ).toBeGreaterThanOrEqual(3.2);
    expect(getContrastRatio(soft.comment.color, defaultTheme.ui.background)).toBeGreaterThanOrEqual(
      3.2,
    );
  });
});
