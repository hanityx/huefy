import { describe, expect, it } from "vitest";
import { getContrastRatio } from "../../../src/shared/domain/colorEngine";
import {
  cloneTheme,
  createThemeMeta,
  defaultTheme,
  MAX_HISTORY_COUNT,
  MAX_PIN_COUNT,
  resolveTokenKey,
  tokenKeys,
  touchTheme,
} from "../../../src/shared/model/models";
import { getSurfaceDefaults, SURFACE_DEFAULTS } from "../../../src/shared/model/surfaceDefaults";

describe("model helpers", () => {
  it("cloneTheme returns a deep-enough copy for ui and tokens", () => {
    const cloned = cloneTheme(defaultTheme);

    expect(cloned).toEqual(defaultTheme);
    expect(cloned).not.toBe(defaultTheme);
    expect(cloned.ui).not.toBe(defaultTheme.ui);
    expect(cloned.tokens.keyword).not.toBe(defaultTheme.tokens.keyword);
  });

  it("touchTheme updates only updatedAt when timestamp is provided", () => {
    const base = cloneTheme(defaultTheme);
    base.meta.createdAt = 100;
    base.meta.updatedAt = 100;

    const touched = touchTheme(base, 200);

    expect(touched.meta.createdAt).toBe(100);
    expect(touched.meta.updatedAt).toBe(200);
    expect(touched).not.toBe(base);
    expect(touched.tokens).not.toBe(base.tokens);
  });

  it("creates deterministic metadata when timestamp is provided", () => {
    expect(createThemeMeta(123)).toEqual({ createdAt: 123, updatedAt: 123 });
  });

  it("resolves token keys with safe fallback", () => {
    expect(resolveTokenKey("keyword")).toBe("keyword");
    expect(resolveTokenKey("unknown")).toBe("keyword");
  });

  it("exposes shared limits for pin and history capacity", () => {
    expect(MAX_PIN_COUNT).toBe(10);
    expect(MAX_HISTORY_COUNT).toBe(100);
  });

  it("keeps token key registry immutable", () => {
    expect(Object.isFrozen(tokenKeys)).toBe(true);
    expect(() => {
      (tokenKeys as Array<(typeof tokenKeys)[number]>).push("keyword");
    }).toThrow();
    expect(tokenKeys).toHaveLength(10);
  });

  it("provides single-source dark and light surface defaults and Geist Mono typography", () => {
    expect(SURFACE_DEFAULTS.dark).toEqual({
      background: "#121418",
      foreground: "#dde1e7",
      selection: "#262a31",
      activeLine: "#181b20",
    });
    expect(SURFACE_DEFAULTS.light).toEqual({
      background: "#ffffff",
      foreground: "#14171c",
      selection: "#dde5f2",
      activeLine: "#f5f7fa",
    });
    expect(defaultTheme.ui.background).toBe(SURFACE_DEFAULTS.dark.background);
    expect(defaultTheme.ui.selection).toBe(SURFACE_DEFAULTS.dark.selection);
    expect(defaultTheme.ui.activeLine).toBe(SURFACE_DEFAULTS.dark.activeLine);
    expect(getSurfaceDefaults("dark")).toEqual(SURFACE_DEFAULTS.dark);
    expect(getSurfaceDefaults("light")).toEqual(SURFACE_DEFAULTS.light);
    expect(defaultTheme.typography.editorFontFamily).toBe("Geist Mono");
    expect(defaultTheme.typography.terminalFontFamily).toBe("Geist Mono");
  });

  it("keeps default Dark theme comments WCAG AA (>= 4.5:1) on background, activeLine, and selection", () => {
    expect(
      getContrastRatio(defaultTheme.tokens.comment.color, defaultTheme.ui.background),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      getContrastRatio(defaultTheme.tokens.comment.color, defaultTheme.ui.activeLine),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      getContrastRatio(defaultTheme.tokens.comment.color, defaultTheme.ui.selection),
    ).toBeGreaterThanOrEqual(4.5);
  });
});
