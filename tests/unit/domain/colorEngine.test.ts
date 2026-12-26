import { describe, expect, it } from "vitest";
import {
  applyGlobalAdjust,
  clampHue,
  enforceContrast,
  getContrastRatio,
  hexToOklch,
  normalizeHex,
  oklchToHex,
} from "../../../src/shared/domain/colorEngine";
import {
  cloneTheme,
  defaultTheme,
  lockedRolesOf,
  withLockedRoles,
} from "../../../src/shared/model/models";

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

  it("returns expected contrast anchors for black and white", () => {
    expect(getContrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 2);
    expect(getContrastRatio("#123456", "#123456")).toBeCloseTo(1, 4);
  });

  it("keeps locked tokens unchanged in global adjust", () => {
    const theme = withLockedRoles(cloneTheme(defaultTheme), ["keyword"]);
    const next = applyGlobalAdjust(
      theme.tokens,
      theme.ui.background,
      "vivid",
      lockedRolesOf(theme),
    );
    expect(next.keyword.color).toBe(theme.tokens.keyword.color);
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
