import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  getWcagMilestone,
  hexToOrbPoint,
  hueToComposerPoint,
  stepRoleWheel,
  inferAppearanceFromPalette,
} from "../../../src/features/builder/composer/colorComposerLogic";
import {
  isInteractiveControlTarget,
  isShortcutEditableTarget,
  resolveStudioShortcut,
} from "../../../src/features/builder/composer/colorComposerShortcuts";
import { inferColorScheme } from "../../../src/shared/infra/colorMode";
import type { ComposerPalette } from "../../../src/shared/domain/composerPalette";

const palette = (background: string): ComposerPalette => ({
  background,
  foreground: "#ffffff",
  selection: "#333333",
  activeLine: "#222222",
  keyword: "#ff79c6",
  function: "#8be9fd",
  string: "#f1fa8c",
  number: "#bd93f9",
  comment: "#6272a4",
  type: "#50fa7b",
  variable: "#f8f8f2",
  operator: "#ffb86c",
  property: "#ff79c6",
  error: "#ff5555",
});

const fakeElement = (opts: {
  tagName?: string;
  isContentEditable?: boolean;
  matchesSelector?: (selector: string) => boolean;
}): EventTarget =>
  ({
    tagName: opts.tagName ?? "DIV",
    isContentEditable: opts.isContentEditable ?? false,
    closest: (selector: string) => (opts.matchesSelector?.(selector) ? ({} as unknown) : null),
  }) as unknown as EventTarget;

describe("color composer logic", () => {
  it("maps hue and radius to composer wheel coordinates", () => {
    expect(hueToComposerPoint(0)).toEqual({ x: 50, y: 15 });
    expect(hueToComposerPoint(90, 2)).toEqual({ x: 100, y: 50 });
    expect(hueToComposerPoint(270, -1)).toEqual({ x: 50, y: 50 });
  });

  it("agrees with exported themes across the grayscale ramp", () => {
    for (let channel = 0; channel < 256; channel++) {
      const background = "#" + channel.toString(16).padStart(2, "0").repeat(3);
      expect(inferAppearanceFromPalette(palette(background)), background).toBe(
        inferColorScheme(background),
      );
    }
  });

  it("infers light and dark appearance from palette background", () => {
    expect(inferAppearanceFromPalette(palette("#f8fafc"))).toBe("light");
    expect(inferAppearanceFromPalette(palette("#111827"))).toBe("dark");
  });

  it("derives consistent OKLCH values directly from the rendered active role HEX", () => {
    const orb = hexToOrbPoint("#FC8F07");
    expect(Math.round(orb.hue)).toBe(60);
    expect(orb.chroma).toBeCloseTo(0.175, 2);
    expect(Number(orb.lightness.toFixed(2))).toBe(0.75);
  });

  it("reaches neutral black and white from a chromatic role", () => {
    for (const hex of ["#6099B0", "#FF0000", "#0000FF"]) {
      for (const value of [0, 1]) {
        const result = stepRoleWheel("keyword", hex, false, null, { kind: "lightness", value });
        expect(result).toMatchObject({ status: "changed", hex: value ? "#FFFFFF" : "#000000" });
      }
    }
  });

  it("maps every reachable radius back to its position after release, not just safe or bold", () => {
    const colors = new Set<string>();
    for (const x of [60, 70, 90]) {
      const result = stepRoleWheel("keyword", "#6099B0", false, null, {
        kind: "wheel",
        point: { x, y: 50 },
      });
      if (result.status !== "changed") throw new Error("Expected a direct color edit");
      const orb = hexToOrbPoint(result.hex);
      expect(Math.abs(orb.x - x)).toBeLessThan(1);
      expect(Math.abs(orb.y - 50)).toBeLessThan(1);
      expect(orb.lightness).toBeCloseTo(0.65235, 2);
      colors.add(result.hex);
    }
    expect(colors.size).toBe(3);
  });

  it("classifies WCAG contrast milestones across AAA, AA, Large, and Fail thresholds", () => {
    expect(getWcagMilestone(7.0)).toBe("AAA");
    expect(getWcagMilestone(12.4)).toBe("AAA");
    expect(getWcagMilestone(6.99)).toBe("AA");
    expect(getWcagMilestone(4.5)).toBe("AA");
    expect(getWcagMilestone(4.49)).toBe("Large");
    expect(getWcagMilestone(3.0)).toBe("Large");
    expect(getWcagMilestone(2.99)).toBe("Fail");
    expect(getWcagMilestone(1.0)).toBe("Fail");
  });
});

describe("color composer Studio keyboard shortcuts", () => {
  it("resolves Space (shuffle) and backslash (A/B compare) while ignoring number keys 0-7", () => {
    const bodyTarget = fakeElement({ tagName: "BODY" });

    expect(resolveStudioShortcut({ key: " ", code: "Space", target: bodyTarget })).toEqual({
      type: "shuffle",
    });
    expect(resolveStudioShortcut({ key: "\\", code: "Backslash", target: bodyTarget })).toEqual({
      type: "toggleCompare",
    });
    for (const digit of ["0", "1", "2", "3", "4", "5", "6", "7"]) {
      expect(resolveStudioShortcut({ key: digit, target: bodyTarget })).toBeNull();
    }
  });

  it("strictly ignores shortcuts inside inputs, textareas, contenteditable, and Monaco editors", () => {
    const inputTarget = fakeElement({ tagName: "INPUT" });
    const textareaTarget = fakeElement({ tagName: "TEXTAREA" });
    const editableTarget = fakeElement({ tagName: "DIV", isContentEditable: true });
    const monacoTarget = fakeElement({
      tagName: "DIV",
      matchesSelector: (sel) => sel.includes(".monaco-editor"),
    });

    for (const target of [inputTarget, textareaTarget, editableTarget, monacoTarget]) {
      expect(isShortcutEditableTarget(target)).toBe(true);
      expect(resolveStudioShortcut({ key: " ", code: "Space", target })).toBeNull();
      expect(resolveStudioShortcut({ key: "\\", code: "Backslash", target })).toBeNull();
      expect(resolveStudioShortcut({ key: "2", target })).toBeNull();
    }
  });

  it("guards native buttons and links for ALL shortcuts (Space, backslash) and ignores modified/modal shortcuts", () => {
    const buttonTarget = fakeElement({ tagName: "BUTTON" });
    const linkTarget = fakeElement({ tagName: "A" });
    const bodyTarget = fakeElement({ tagName: "BODY" });

    for (const target of [buttonTarget, linkTarget]) {
      expect(isInteractiveControlTarget(target)).toBe(true);
      expect(resolveStudioShortcut({ key: " ", code: "Space", target })).toBeNull();
      expect(resolveStudioShortcut({ key: "\\", code: "Backslash", target })).toBeNull();
      expect(resolveStudioShortcut({ key: "3", target })).toBeNull();
    }

    expect(resolveStudioShortcut({ key: "1", metaKey: true, target: bodyTarget })).toBeNull();
    expect(resolveStudioShortcut({ key: " ", ctrlKey: true, target: bodyTarget })).toBeNull();
    expect(resolveStudioShortcut({ key: " ", target: bodyTarget, modalOpen: true })).toBeNull();
  });

  it("suppresses Space and backslash shortcuts when focus is on slider, spinbutton, listbox, or combobox widgets", () => {
    for (const role of ["slider", "spinbutton", "listbox", "combobox"]) {
      const target = fakeElement({
        tagName: "DIV",
        matchesSelector: (sel) => sel.includes(`[role="${role}"]`),
      });
      expect(isInteractiveControlTarget(target), `role=${role}`).toBe(true);
      expect(resolveStudioShortcut({ key: " ", code: "Space", target })).toBeNull();
      expect(resolveStudioShortcut({ key: "\\", code: "Backslash", target })).toBeNull();
    }
  });

  it("exposes enabled gate, accessible active role lock, forced-colors swatches, and VS Code host copy bridge", () => {
    const shortcutsSrc = readFileSync(
      "src/features/builder/composer/colorComposerShortcuts.ts",
      "utf8",
    );
    const composerSrc = readFileSync("src/features/builder/composer/ColorComposer.tsx", "utf8");
    const composerCss = readFileSync(
      "src/features/builder/composer/ColorComposer.module.css",
      "utf8",
    );

    expect(shortcutsSrc).toContain("enabled = true");
    expect(shortcutsSrc).toContain("copyTextViaVsCode");
    expect(shortcutsSrc).toContain('message.type !== "copy-text-result"');
    expect(shortcutsSrc).toContain('[aria-hidden="true"]');
    expect(composerSrc).toContain("shortcutsEnabled = true");
    expect(composerSrc).toContain("copySeqRef.current !== requestSeq");
    expect(composerSrc).toContain("copiedHex?.value === activeRoleHex");
    expect(composerSrc).toContain('data-testid="composer-active-lock"');
    expect(composerCss).toContain("forced-color-adjust: none;");
  });
});
