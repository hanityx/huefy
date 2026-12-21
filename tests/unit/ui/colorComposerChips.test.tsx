import React from "react";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ColorComposer } from "../../../src/features/builder/ColorComposer";
import {
  chipActionKey,
  chipAriaState,
  isChipActivationKey,
  isForceToggleLock,
  resolveChipActivation,
  type ChipContext,
} from "../../../src/features/builder/colorComposerChips";
import type { RecipeRole } from "../../../src/shared/domain/themeRecipe";
import { themeToComposerPalette } from "../../../src/shared/domain/composerPalette";
import { defaultTheme } from "../../../src/shared/model/models";
import { LOCALE_OPTIONS, translate, type MessageKey } from "../../../src/shared/model/i18n";

const t = (key: MessageKey, params?: Record<string, string | number>) =>
  translate("en", key, params);

type Input =
  | { kind: "click"; shiftKey?: boolean; altKey?: boolean }
  | { kind: "key"; key: string; shiftKey?: boolean; altKey?: boolean; repeat?: boolean };

/**
 * Mirrors ColorComposer's chip wiring: onClick and onKeyDown both funnel into
 * `activateChip(role, isForceToggleLock(event))`, which resolves the action
 * with `resolveChipActivation`.
 */
const createChipHarness = (selectable: boolean, activeRole: RecipeRole = "keyword") => {
  const state = { activeRole, locked: new Set<RecipeRole>() };
  const activate = (role: RecipeRole, input: Input) => {
    if (input.kind === "key" && (!isChipActivationKey(input.key) || input.repeat)) return;
    const event = { shiftKey: Boolean(input.shiftKey), altKey: Boolean(input.altKey) };
    const activation = resolveChipActivation(
      { selectable, isActive: role === state.activeRole },
      isForceToggleLock(event),
    );
    if (activation === "select" && selectable) state.activeRole = role;
    else if (state.locked.has(role)) state.locked.delete(role);
    else state.locked.add(role);
  };
  const aria = (role: RecipeRole) =>
    chipAriaState({
      selectable,
      isActive: role === state.activeRole,
      locked: state.locked.has(role),
    });
  return { state, activate, aria };
};

const plainInputs: Array<[string, Input]> = [
  ["click", { kind: "click" }],
  ["Enter", { kind: "key", key: "Enter" }],
  ["Space", { kind: "key", key: " " }],
];

describe("color composer swatch activation parity", () => {
  it.each(plainInputs)("%s on an inactive chip selects the role only", (_name, input) => {
    const chips = createChipHarness(true);
    chips.activate("string", input);
    expect(chips.state.activeRole).toBe("string");
    expect(chips.state.locked.has("string")).toBe(false);
    expect(chips.aria("string")).toEqual({ "aria-current": "true", "aria-pressed": false });
    expect(chips.aria("keyword")).toEqual({ "aria-current": undefined, "aria-pressed": false });
  });

  it.each(plainInputs)("%s on the already-active chip toggles its lock", (_name, input) => {
    const chips = createChipHarness(true);
    chips.activate("string", input);
    chips.activate("string", input);
    expect(chips.state.activeRole).toBe("string");
    expect(chips.aria("string")).toEqual({ "aria-current": "true", "aria-pressed": true });
    chips.activate("string", input);
    expect(chips.aria("string")).toEqual({ "aria-current": "true", "aria-pressed": false });
  });

  it("produces identical state for click, Enter and Space sequences", () => {
    const sequence: RecipeRole[] = ["string", "string", "number", "keyword", "keyword", "number"];
    const snapshots = plainInputs.map(([, input]) => {
      const chips = createChipHarness(true);
      for (const role of sequence) chips.activate(role, input);
      return { active: chips.state.activeRole, locked: [...chips.state.locked].sort() };
    });
    expect(snapshots[0]).toEqual({ active: "number", locked: ["keyword", "string"] });
    expect(snapshots[1]).toEqual(snapshots[0]);
    expect(snapshots[2]).toEqual(snapshots[0]);
  });

  it.each([
    ["Shift+click", { kind: "click", shiftKey: true }],
    ["Alt+click", { kind: "click", altKey: true }],
    ["Shift+Enter", { kind: "key", key: "Enter", shiftKey: true }],
    ["Shift+Space", { kind: "key", key: " ", shiftKey: true }],
  ] as Array<[string, Input]>)(
    "%s locks an inactive chip directly and keeps the selection",
    (_name, input) => {
      const chips = createChipHarness(true);
      chips.activate("string", input);
      expect(chips.state.activeRole).toBe("keyword");
      expect(chips.aria("string")).toEqual({ "aria-current": undefined, "aria-pressed": true });
      chips.activate("string", input);
      expect(chips.aria("string")).toEqual({ "aria-current": undefined, "aria-pressed": false });
    },
  );

  it("ignores non-activation keys and key auto-repeat", () => {
    const chips = createChipHarness(true);
    chips.activate("string", { kind: "key", key: "Tab" });
    chips.activate("string", { kind: "key", key: "Enter", repeat: true });
    expect(chips.state.activeRole).toBe("keyword");
    expect(chips.state.locked.size).toBe(0);
    expect(isChipActivationKey("Enter")).toBe(true);
    expect(isChipActivationKey(" ")).toBe(true);
    expect(isChipActivationKey("a")).toBe(false);
  });

  it.each(plainInputs)(
    "%s in standalone mode toggles the lock without selection state",
    (_name, input) => {
      const chips = createChipHarness(false);
      chips.activate("string", input);
      expect(chips.aria("string")).toEqual({ "aria-current": undefined, "aria-pressed": true });
      expect(chips.aria("keyword")).toEqual({ "aria-current": undefined, "aria-pressed": false });
      chips.activate("string", input);
      expect(chips.aria("string")).toEqual({ "aria-current": undefined, "aria-pressed": false });
    },
  );

  it("routes pointer and keyboard through the same activateChip handler in ColorComposer", () => {
    const source = readFileSync("src/features/builder/ColorComposer.tsx", "utf8");
    const chipBlock = source.slice(
      source.indexOf("colorChips.map((chip)"),
      source.indexOf("rolesCaption ?"),
    );
    expect(chipBlock).toContain("{...chipAriaState(chipContext)}");
    expect(chipBlock).toContain(
      "onClick={(event) => activateChip(role, isForceToggleLock(event))}",
    );
    expect(chipBlock).toContain(
      "activateChip(role, isForceToggleLock(event));\n                }}",
    );
    expect(chipBlock.match(/activateChip\(role, isForceToggleLock\(event\)\)/g)).toHaveLength(2);
    expect(chipBlock).not.toContain("toggleLock(");
    expect(chipBlock).not.toMatch(/onSelectRole\??\.?\(/);
    expect(chipBlock).not.toContain("isActiveRole || locked");
  });
});

describe("color composer swatch labels", () => {
  const ctx = (selectable: boolean, isActive: boolean, locked: boolean): ChipContext => ({
    selectable,
    isActive,
    locked,
  });

  it("names the real plain action for every chip state", () => {
    expect(chipActionKey(ctx(true, false, false))).toBe("composer.actionSelect");
    expect(chipActionKey(ctx(true, false, true))).toBe("composer.actionSelectLocked");
    expect(chipActionKey(ctx(true, true, false))).toBe("composer.actionLock");
    expect(chipActionKey(ctx(true, true, true))).toBe("composer.actionUnlock");
    expect(chipActionKey(ctx(false, false, false))).toBe("composer.actionLock");
    expect(chipActionKey(ctx(false, true, true))).toBe("composer.actionUnlock");
  });

  it("keeps select and lock wording distinct in all six locales", () => {
    for (const { value } of LOCALE_OPTIONS) {
      const actions = [
        "composer.actionSelect",
        "composer.actionSelectLocked",
        "composer.actionLock",
        "composer.actionUnlock",
      ].map((key) => translate(value, key as MessageKey));
      expect(new Set(actions).size, value).toBe(4);
      const title = translate(value, "composer.chipTitle", {
        label: "L",
        hex: "#ABCDEF",
        action: "A",
      });
      const aria = translate(value, "composer.chipAria", {
        label: "L",
        hex: "#ABCDEF",
        action: "A",
      });
      for (const text of [title, aria]) {
        expect(text, value).toContain("#ABCDEF");
        expect(text, value).toMatch(/A$/);
        expect(text, value).not.toMatch(/click|clic|クリック|点击|클릭/i);
      }
    }
  });

  it("states lock status on locked inactive chips in English", () => {
    expect(
      t("composer.chipAria", {
        label: "String",
        hex: "#F1FA8C",
        action: t(chipActionKey(ctx(true, false, true))),
      }),
    ).toBe("String color #F1FA8C. Locked, select role");
    expect(
      t("composer.chipTitle", {
        label: "String",
        hex: "#F1FA8C",
        action: t(chipActionKey(ctx(true, false, false))),
      }),
    ).toBe("String · #F1FA8C · Select role");
    expect(
      t("composer.chipTitle", {
        label: "Keyword",
        hex: "#FF79C6",
        action: t(chipActionKey(ctx(true, true, true))),
      }),
    ).toBe("Keyword · #FF79C6 · Unlock color");
  });
});

describe("color composer swatch markup", () => {
  const palette = themeToComposerPalette(defaultTheme);
  const render = (onSelectRole?: (role: RecipeRole | null) => void) =>
    renderToStaticMarkup(
      <ColorComposer
        items={[]}
        paletteOverride={palette}
        activeRoleKey="keyword"
        onSelectRole={onSelectRole}
        onPreviewPalette={() => {}}
        onCommitThemePreview={() => {}}
        t={t}
      />,
    );
  const chipTag = (markup: string, label: string) => {
    const tag = markup.match(
      new RegExp(`<span role="button"[^>]*aria-label="${label} color #[^"]*"[^>]*>`),
    )?.[0];
    if (!tag) throw new Error(`No ${label} chip in markup`);
    return tag;
  };

  it("renders selection with aria-current and lock state with aria-pressed only", () => {
    const markup = render(() => {});
    const keyword = chipTag(markup, "Keyword");
    const string = chipTag(markup, "String");
    expect(keyword).toContain('aria-current="true"');
    expect(keyword).toContain('aria-pressed="false"');
    expect(keyword).toMatch(/aria-label="Keyword color #[0-9A-F]{6}\. Lock color"/);
    expect(keyword).toMatch(/title="Keyword · #[0-9A-F]{6} · Lock color"/);
    expect(string).not.toContain("aria-current");
    expect(string).toContain('aria-pressed="false"');
    expect(string).toMatch(/aria-label="String color #[0-9A-F]{6}\. Select role"/);
    expect(string).toMatch(/title="String · #[0-9A-F]{6} · Select role"/);
    expect(markup).not.toContain("Click to lock");
  });

  it("renders standalone chips as lock toggles without aria-current", () => {
    const markup = render();
    for (const label of ["Keyword", "String"]) {
      const tag = chipTag(markup, label);
      expect(tag).not.toContain("aria-current");
      expect(tag).toContain('aria-pressed="false"');
      expect(tag).toMatch(new RegExp(`aria-label="${label} color #[0-9A-F]{6}\\. Lock color"`));
    }
  });
});
