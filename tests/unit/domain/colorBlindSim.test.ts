import { describe, expect, it } from "vitest";
import {
  analyzeColorBlindConflicts,
  oklchDistance,
  simulateColorBlindHex,
  simulateColorBlindTheme,
} from "../../../src/shared/domain/colorEngine";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";

describe("colorBlindSim (D5)", () => {
  it("keeps mode='none' lossless and ignores invalid hex inputs", () => {
    expect(simulateColorBlindHex("#7CD4C6", "none")).toBe("#7cd4c6");
    expect(simulateColorBlindHex("#abc", "none")).toBe("#aabbcc");
    expect(simulateColorBlindHex("invalid", "deuteranopia")).toBe("invalid");

    const cloned = simulateColorBlindTheme(defaultTheme, "none");
    expect(cloned).toEqual(defaultTheme);
    expect(cloned).not.toBe(defaultTheme);
  });

  it("preserves neutral grays (#000000, #808080, #ffffff) across all dichromacy matrices", () => {
    for (const mode of ["protanopia", "deuteranopia", "tritanopia"] as const) {
      expect(simulateColorBlindHex("#000000", mode)).toBe("#000000");
      expect(simulateColorBlindHex("#ffffff", mode)).toBe("#ffffff");
      // Mid-gray remains neutral within 1 LSB rounding
      const mid = simulateColorBlindHex("#808080", mode);
      expect(mid).toMatch(/^#(7f7f7f|808080|818181)$/);
    }
  });

  it("collapses red/green hue separation under protanopia and deuteranopia", () => {
    const red = "#e0604a";
    const green = "#6f8a3c";
    const originalDist = oklchDistance(red, green);

    const protanDist = oklchDistance(
      simulateColorBlindHex(red, "protanopia"),
      simulateColorBlindHex(green, "protanopia"),
    );
    const deutanDist = oklchDistance(
      simulateColorBlindHex(red, "deuteranopia"),
      simulateColorBlindHex(green, "deuteranopia"),
    );

    expect(originalDist).toBeGreaterThan(0.2);
    expect(protanDist).toBeLessThan(originalDist * 0.45);
    expect(deutanDist).toBeLessThan(originalDist * 0.45);
  });

  it("collapses blue/cyan-green separation under tritanopia", () => {
    const blue = "#3b82f6";
    const teal = "#2bb6a8";
    const originalDist = oklchDistance(blue, teal);
    const tritanDist = oklchDistance(
      simulateColorBlindHex(blue, "tritanopia"),
      simulateColorBlindHex(teal, "tritanopia"),
    );

    expect(tritanDist).toBeLessThan(originalDist * 0.6);
  });

  it("simulates full theme immutably and detects CVD-induced syntax collisions", () => {
    const theme = cloneTheme(defaultTheme);
    theme.ui.background = "#0d1117";
    theme.ui.foreground = "#e6edf3";
    // Distinct red error and green string in normal vision, near-identical under deuteranopia
    theme.tokens.error.color = "#c95b42";
    theme.tokens.string.color = "#6a9546";

    const beforeSnapshot = JSON.stringify(theme);
    const simulated = simulateColorBlindTheme(theme, "deuteranopia");
    expect(JSON.stringify(theme)).toBe(beforeSnapshot);
    expect(simulated.tokens.error.color).not.toBe(theme.tokens.error.color);

    const report = analyzeColorBlindConflicts(theme, "deuteranopia");
    expect(report.mode).toBe("deuteranopia");
    expect(report.pairCountChecked).toBe(56);

    const errorString = report.conflicts.find(
      (c) =>
        (c.roleA === "error" && c.roleB === "string") ||
        (c.roleA === "string" && c.roleB === "error"),
    );
    expect(errorString).toBeDefined();
    expect(errorString?.collapsedByCvd).toBe(true);
    expect(errorString?.simulatedDistance).toBeLessThan(errorString?.originalDistance ?? 1);
    expect(errorString?.reason).toContain("deuteranopia");
  });
});
