import { describe, expect, it } from "vitest";

import { buildRandomUi, generateAnchoredThemes } from "../../../src/shared/domain/colorRandom";
import { getContrastRatio, hexToOklch } from "../../../src/shared/domain/colorMath";
import { cloneTheme, defaultTheme, tokenKeys } from "../../../src/shared/model/models";

const createSeededRng = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
};

const expectTokenContrastFloor = (tokens: typeof defaultTheme.tokens, background: string) => {
  tokenKeys.forEach((key) => {
    const minimum = key === "comment" ? 3.2 : 4.5;
    expect(getContrastRatio(tokens[key].color, background)).toBeGreaterThanOrEqual(minimum);
  });
};

describe("colorRandom", () => {
  it("keeps anchored harmony outputs contrast-safe across representative seeds", () => {
    for (const mode of ["safe", "bold"] as const) {
      for (let seed = 1; seed <= 12; seed += 1) {
        const [randomized] = generateAnchoredThemes(
          cloneTheme(defaultTheme),
          (seed * 37) % 360,
          1,
          mode,
          createSeededRng(seed),
          "dark",
        );

        expect(
          getContrastRatio(randomized.ui.foreground, randomized.ui.background),
        ).toBeGreaterThanOrEqual(7);
        expectTokenContrastFloor(randomized.tokens, randomized.ui.background);
      }
    }
  });

  it("preserves light appearance when generating anchored light themes", () => {
    const [randomized] = generateAnchoredThemes(
      cloneTheme(defaultTheme),
      210,
      1,
      "safe",
      createSeededRng(42),
      "light",
    );

    expect(hexToOklch(randomized.ui.background).l).toBeGreaterThan(0.5);
    expect(
      getContrastRatio(randomized.ui.foreground, randomized.ui.background),
    ).toBeGreaterThanOrEqual(7);
    expectTokenContrastFloor(randomized.tokens, randomized.ui.background);
  });

  it("keeps warm anchored editor backgrounds calm in light and dark appearances", () => {
    for (const appearance of ["light", "dark"] as const) {
      const chromaCeiling = appearance === "light" ? 0.03 : 0.045;

      for (const hue of [8, 28, 48, 350]) {
        for (let seed = 301; seed <= 312; seed += 1) {
          const ui = buildRandomUi("safe", createSeededRng(seed), hue, appearance);
          const background = hexToOklch(ui.background);

          expect(background.c).toBeLessThanOrEqual(chromaCeiling);
          expect(getContrastRatio(ui.foreground, ui.background)).toBeGreaterThanOrEqual(7);
        }
      }
    }
  });
});
