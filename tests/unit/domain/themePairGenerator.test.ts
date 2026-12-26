import { describe, expect, it } from "vitest";
import {
  detectThemeAppearance,
  generatePairedTheme,
  getContrastRatio,
  hexToOklch,
} from "../../../src/shared/domain/colorEngine";
import {
  cloneTheme,
  defaultTheme,
  lockedRolesOf,
  referenceSeed,
  tokenKeys,
  withLockedRoles,
} from "../../../src/shared/model/models";

const angularHueDelta = (h1: number, h2: number) => Math.abs(((h1 - h2 + 540) % 360) - 180);

describe("themePairGenerator (D4)", () => {
  it("generates a WCAG AA compliant Light pair from a Dark theme while preserving hues and immutability", () => {
    const source = cloneTheme(referenceSeed);
    source.name = "Nordic Dark";
    const beforeSnapshot = JSON.stringify(source);

    const lightPair = generatePairedTheme(source);

    expect(JSON.stringify(source)).toBe(beforeSnapshot);
    expect(detectThemeAppearance(source)).toBe("dark");
    expect(detectThemeAppearance(lightPair)).toBe("light");
    expect(lightPair.name).toBe("Nordic Light");

    // Light canvas and dark foreground with AAA contrast
    expect(hexToOklch(lightPair.ui.background).l).toBeGreaterThan(0.92);
    expect(hexToOklch(lightPair.ui.foreground).l).toBeLessThan(0.32);
    expect(
      getContrastRatio(lightPair.ui.foreground, lightPair.ui.background),
    ).toBeGreaterThanOrEqual(7.0);

    // Every syntax token meets WCAG AA (>= 4.5:1) against the new light background
    for (const key of tokenKeys) {
      const ratio = getContrastRatio(lightPair.tokens[key].color, lightPair.ui.background);
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    }

    // Hue relationships are preserved for chromatic syntax tokens
    const chromaticRoles = ["keyword", "string", "type", "error"] as const;
    for (const role of chromaticRoles) {
      const beforeHue = hexToOklch(source.tokens[role].color).h;
      const afterHue = hexToOklch(lightPair.tokens[role].color).h;
      expect(angularHueDelta(beforeHue, afterHue)).toBeLessThan(15);
    }
  });

  it("generates a WCAG AA compliant Dark pair from a Light theme", () => {
    const light = generatePairedTheme(defaultTheme, "light");
    const darkRoundTrip = generatePairedTheme(light);

    expect(detectThemeAppearance(light)).toBe("light");
    expect(detectThemeAppearance(darkRoundTrip)).toBe("dark");
    expect(darkRoundTrip.name).toBe("Huefy Dark");

    expect(hexToOklch(darkRoundTrip.ui.background).l).toBeLessThan(0.25);
    expect(hexToOklch(darkRoundTrip.ui.foreground).l).toBeGreaterThan(0.8);
    expect(
      getContrastRatio(darkRoundTrip.ui.foreground, darkRoundTrip.ui.background),
    ).toBeGreaterThanOrEqual(7.0);

    for (const key of tokenKeys) {
      expect(
        getContrastRatio(darkRoundTrip.tokens[key].color, darkRoundTrip.ui.background),
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("preserves typography and lockedRoles when generating paired themes", () => {
    const source = withLockedRoles(cloneTheme(defaultTheme), ["keyword"]);
    source.typography.editorFontSize = 16;

    const paired = generatePairedTheme(source, "light");

    expect(lockedRolesOf(paired)).toEqual(["keyword"]);
    expect(paired.tokens.keyword.color).toBe(source.tokens.keyword.color);
    expect(paired.typography.editorFontSize).toBe(16);
  });

  it("keeps appearance and ensures AA when explicitly targeting the same appearance", () => {
    const lowContrastDark = cloneTheme(defaultTheme);
    lowContrastDark.tokens.comment.color = "#283040";

    const verified = generatePairedTheme(lowContrastDark, "dark");

    expect(detectThemeAppearance(verified)).toBe("dark");
    expect(verified.name).toBe(lowContrastDark.name);
    expect(
      getContrastRatio(verified.tokens.comment.color, verified.ui.background),
    ).toBeGreaterThanOrEqual(4.5);
  });
});
