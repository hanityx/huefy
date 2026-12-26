import { describe, expect, it } from "vitest";
import {
  defaultFamousThemeId,
  famousThemes,
  resolveFamousThemeId,
} from "../../../src/shared/model/famousThemes";

describe("theme lookup models", () => {
  it("keeps theme registries immutable", () => {
    expect(Object.isFrozen(famousThemes)).toBe(true);
    expect(() => {
      Array.prototype.push.call(famousThemes, famousThemes[0]);
    }).toThrow();
  });

  it("resolves default famous theme id", () => {
    expect(resolveFamousThemeId(defaultFamousThemeId)).toBe(defaultFamousThemeId);
    expect(famousThemes.length).toBeGreaterThan(0);
  });

  it("falls back to default famous theme for unknown runtime ids", () => {
    expect(resolveFamousThemeId("unknown")).toBe(defaultFamousThemeId);
  });
});
