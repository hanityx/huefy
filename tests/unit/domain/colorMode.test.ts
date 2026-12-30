import { describe, expect, it } from "vitest";
import { inferColorScheme } from "../../../src/shared/infra/colorMode";

describe("colorMode", () => {
  it("infers light or dark scheme from luminance threshold", () => {
    expect(inferColorScheme("#101820")).toBe("dark");
    expect(inferColorScheme("#f7f8fb")).toBe("light");
  });

  it("falls back to dark for invalid colors", () => {
    expect(inferColorScheme("not-a-color")).toBe("dark");
  });
});
