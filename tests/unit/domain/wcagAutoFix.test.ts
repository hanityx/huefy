import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { generatePairedTheme } from "../../../src/shared/domain/themePairGenerator";
import {
  autoFixThemeContrast,
  findMinimalContrastHex,
  getContrastRatio,
  hexToOklch,
} from "../../../src/shared/domain/colorEngine";
import {
  formatContrastRatio,
  getMaxContrastRatio,
  type PaletteLockRole,
} from "../../../src/shared/domain/wcagAutoFix";
import {
  cloneTheme,
  defaultTheme,
  tokenKeys,
  withLockedRoles,
} from "../../../src/shared/model/models";

const angularHueDelta = (h1: number, h2: number) => {
  const diff = Math.abs(((h1 - h2 + 540) % 360) - 180);
  return diff;
};

describe("wcagAutoFix (D1)", () => {
  it("never rounds a failed contrast milestone up to its passing label", () => {
    expect(formatContrastRatio(2.999)).toBe("2.99");
    expect(formatContrastRatio(getContrastRatio("#777777", "#ffffff"))).toBe("4.47");
    expect(formatContrastRatio(6.999)).toBe("6.99");
    expect(formatContrastRatio(4.5)).toBe("4.5");
  });

  it("fixes low-contrast dark-theme tokens and foreground to WCAG AA (4.5:1) without mutating input", () => {
    const broken = cloneTheme(defaultTheme);
    broken.ui.background = "#0f141e";
    broken.ui.foreground = "#364152";
    broken.tokens.keyword.color = "#2a4468";
    broken.tokens.comment.color = "#2d3440";
    broken.tokens.error.color = "#6b1f29";

    const snapshot = JSON.stringify(broken);
    const result = autoFixThemeContrast(broken, "AA");

    expect(JSON.stringify(broken)).toBe(snapshot);
    expect(result.targetLevel).toBe("AA");
    expect(result.targetRatio).toBe(4.5);
    expect(result.allPass).toBe(true);
    expect(result.fixedCount).toBeGreaterThanOrEqual(4);
    expect(result.fixes).toHaveLength(1 + tokenKeys.length);

    expect(
      getContrastRatio(result.theme.ui.foreground, result.theme.ui.background),
    ).toBeGreaterThanOrEqual(4.5);
    for (const key of tokenKeys) {
      const ratio = getContrastRatio(result.theme.tokens[key].color, result.theme.ui.background);
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    }

    const keywordFix = result.fixes.find((item) => item.role === "keyword");
    expect(keywordFix?.changed).toBe(true);
    expect(keywordFix?.beforeHex).toBe("#2a4468");
    expect(keywordFix?.afterRatio).toBeGreaterThanOrEqual(4.5);
    expect(keywordFix?.beforeRatio).toBeLessThan(4.5);
  });

  it("supports AAA (7.0:1) target and preserves OKLCH hue with minimal lightness shift", () => {
    const dark = cloneTheme(defaultTheme);
    dark.ui.background = "#0b1221";
    dark.tokens.string.color = "#4b7d69"; // green-teal hue, ~4:1 contrast

    const beforeOklch = hexToOklch(dark.tokens.string.color);
    const result = autoFixThemeContrast(dark, "AAA");

    expect(result.targetLevel).toBe("AAA");
    expect(result.targetRatio).toBe(7.0);
    expect(result.allPass).toBe(true);

    const afterHex = result.theme.tokens.string.color;
    const afterOklch = hexToOklch(afterHex);
    const afterRatio = getContrastRatio(afterHex, dark.ui.background);

    expect(afterRatio).toBeGreaterThanOrEqual(7.0);
    // Minimal shift: should not jump all the way to pure white when ~7.0-7.6 suffices
    expect(afterRatio).toBeLessThan(8.2);
    expect(angularHueDelta(beforeOklch.h, afterOklch.h)).toBeLessThan(8);
  });

  it("shifts lightness darker for light themes", () => {
    const light = cloneTheme(defaultTheme);
    light.ui.background = "#f8fafc";
    light.ui.foreground = "#94a3b8";
    light.tokens.keyword.color = "#93c5fd";
    light.tokens.comment.color = "#cbd5e1";

    const result = autoFixThemeContrast(light, "AA");

    expect(result.allPass).toBe(true);
    expect(hexToOklch(result.theme.tokens.keyword.color).l).toBeLessThan(hexToOklch("#93c5fd").l);
    expect(
      getContrastRatio(result.theme.tokens.keyword.color, light.ui.background),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      getContrastRatio(result.theme.tokens.comment.color, light.ui.background),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("supports custom comment contrast floor and respectLocks option", () => {
    const theme = withLockedRoles(cloneTheme(defaultTheme), ["keyword"]);
    theme.ui.background = "#101622";
    theme.tokens.comment.color = "#627082"; // ~3.6:1 (passes 3.0, fails 4.5)
    theme.tokens.keyword.color = "#2a4468";

    const relaxed = autoFixThemeContrast(theme, {
      level: "AA",
      commentMinRatio: 3.0,
      respectLocks: true,
    });

    const commentFix = relaxed.fixes.find((f) => f.role === "comment");
    const keywordFix = relaxed.fixes.find((f) => f.role === "keyword");

    expect(commentFix?.changed).toBe(false);
    expect(keywordFix?.changed).toBe(false);
    expect(relaxed.theme.tokens.keyword.color).toBe("#2a4468");
    expect(relaxed.allPass).toBe(false);
  });

  it("leaves already compliant themes untouched with fixedCount=0", () => {
    const firstPass = autoFixThemeContrast(defaultTheme, "AA");
    const secondPass = autoFixThemeContrast(firstPass.theme, "AA");

    expect(secondPass.fixedCount).toBe(0);
    expect(secondPass.allPass).toBe(true);
    expect(secondPass.fixes.every((fix) => !fix.changed)).toBe(true);
  });

  it("reports allPass=false honestly when target ratio is mathematically impossible on mid-gray", () => {
    const midGray = cloneTheme(defaultTheme);
    midGray.ui.background = "#7a7a7a"; // max contrast to white or black is ~4.89:1
    const result = autoFixThemeContrast(midGray, "AAA");

    expect(result.allPass).toBe(false);
    expect(findMinimalContrastHex("#7a7a7a", "#7a7a7a", 7.0)).toMatch(/^#(ffffff|000000)$/);
  });

  it("distinguishes unfixable AAA on #777777 (max ~4.689) from passing even when fixedCount is 0", () => {
    const midGray = cloneTheme(defaultTheme);
    midGray.ui.background = "#777777";
    midGray.ui.foreground = "#000000";
    for (const key of tokenKeys) {
      midGray.tokens[key] = { color: "#000000" };
    }

    const maxRatio = getMaxContrastRatio("#777777");
    expect(maxRatio).toBeCloseTo(4.6895, 3);
    expect(formatContrastRatio(maxRatio, 7.0)).toBe("4.7");
    expect(formatContrastRatio(6.98, 7.0)).toBe("6.98");

    const aaa = autoFixThemeContrast(midGray, "AAA");
    expect(aaa.fixedCount).toBe(0);
    expect(aaa.allPass).toBe(false);
    expect(aaa.targetAchievable).toBe(false);
    expect(aaa.maxAchievableRatio).toBeCloseTo(4.6895, 3);
    expect(aaa.unfixableCount).toBe(1 + tokenKeys.length);
    expect(aaa.fixes.every((fix) => !fix.passes && fix.unfixable && !fix.changed)).toBe(true);

    // Same background at AA (4.5) IS achievable and passing with #000000.
    const aa = autoFixThemeContrast(midGray, "AA");
    expect(aa.fixedCount).toBe(0);
    expect(aa.allPass).toBe(true);
    expect(aa.targetAchievable).toBe(true);
    expect(aa.unfixableCount).toBe(0);
  });

  it("keeps locks across paired themes and repeated AA/AAA fixes, and reports actual contrast", () => {
    const color = fc
      .integer({ min: 0, max: 0xffffff })
      .map((n) => "#" + n.toString(16).padStart(6, "0"));
    const ui = ["background", "foreground", "selection", "activeLine"] as const;
    const roles: PaletteLockRole[] = [...ui, ...tokenKeys];
    const palette = fc.array(color, { minLength: roles.length, maxLength: roles.length });
    fc.assert(
      fc.property(
        palette,
        fc.subarray(roles),
        fc.constantFrom("AA" as const, "AAA" as const),
        (values, lockedRoles, level) => {
          const theme = cloneTheme(defaultTheme);
          ui.forEach((key, i) => {
            theme.ui[key] = values[i];
          });
          tokenKeys.forEach((key, i) => {
            theme.tokens[key].color = values[i + ui.length];
          });
          const options = { level, lockedRoles, respectLocks: true };
          const paired = generatePairedTheme(theme, undefined, options);
          const result = autoFixThemeContrast(theme, options);
          for (const key of ui) {
            if (lockedRoles.includes(key)) {
              expect(paired.ui[key]).toBe(theme.ui[key]);
              expect(result.theme.ui[key]).toBe(theme.ui[key]);
            }
          }
          let failing = 0;
          for (const key of ["foreground" as const, ...tokenKeys]) {
            const before = key === "foreground" ? theme.ui.foreground : theme.tokens[key].color;
            const after =
              key === "foreground" ? result.theme.ui.foreground : result.theme.tokens[key].color;
            const flipped = key === "foreground" ? paired.ui.foreground : paired.tokens[key].color;
            const passes =
              getContrastRatio(after, theme.ui.background) >= (level === "AA" ? 4.5 : 7);
            if (!passes) failing++;
            if (lockedRoles.includes(key)) {
              expect(flipped).toBe(before);
              expect(after).toBe(before);
            } else {
              expect(getContrastRatio(flipped, paired.ui.background)).toBeGreaterThanOrEqual(4.5);
              if (result.targetAchievable) expect(passes).toBe(true);
            }
          }
          expect(result.allPass).toBe(failing === 0);
          expect(result.unfixableCount).toBe(failing);
          expect(autoFixThemeContrast(result.theme, options).fixedCount).toBe(0);
        },
      ),
      { numRuns: 200 },
    );
  });
});
