import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ColorComposer } from "../../../src/features/builder/composer/ColorComposer";
import {
  chipActionKey,
  chipAriaState,
  isChipActivationKey,
  isForceToggleLock,
  resolveChipActivation,
  type ChipContext,
} from "../../../src/features/builder/composer/colorComposerChips";
import type { RecipeRole } from "../../../src/shared/domain/themeRecipe";
import { themeToComposerPalette } from "../../../src/shared/domain/composerPalette";
import { defaultTheme } from "../../../src/shared/model/models";
import { LOCALE_OPTIONS, translate, type MessageKey } from "../../../src/shared/model/i18n";

const t = (key: MessageKey, params?: Record<string, string | number>) =>
  translate("en", key, params);

describe("color composer swatch actions", () => {
  it("selects only an inactive selectable role, and Shift or Alt locks directly", () => {
    const inactive = { selectable: true, isActive: false };
    expect(resolveChipActivation(inactive, false)).toBe("select");
    expect(resolveChipActivation({ ...inactive, isActive: true }, false)).toBe("toggleLock");
    expect(isForceToggleLock({ shiftKey: false, altKey: false })).toBe(false);
    for (const modifiers of [
      { shiftKey: true, altKey: false },
      { shiftKey: false, altKey: true },
    ]) {
      expect(resolveChipActivation(inactive, isForceToggleLock(modifiers))).toBe("toggleLock");
    }
  });

  it("activates on Enter or Space, not navigation or typing", () => {
    expect(["Enter", " ", "Tab", "a"].filter(isChipActivationKey)).toEqual(["Enter", " "]);
  });

  it("does not announce a selection when standalone chips toggle their lock", () => {
    const standalone = { selectable: false, isActive: true, locked: true };
    expect(resolveChipActivation(standalone, false)).toBe("toggleLock");
    expect(chipAriaState(standalone)).toEqual({ "aria-current": undefined, "aria-pressed": true });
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
  const render = (
    onSelectRole?: (role: RecipeRole | null) => void,
    lockedRoles?: readonly RecipeRole[],
  ) =>
    renderToStaticMarkup(
      <ColorComposer
        items={[]}
        paletteOverride={palette}
        activeRoleKey="keyword"
        lockedRoles={lockedRoles}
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

  it("renders controlled lockedRoles directly on chips", () => {
    const markup = render(() => {}, ["keyword", "string"]);
    const keyword = chipTag(markup, "Keyword");
    const string = chipTag(markup, "String");
    expect(keyword).toContain('aria-pressed="true"');
    expect(keyword).toContain('data-locked="true"');
    expect(string).toContain('aria-pressed="true"');
    expect(string).toContain('data-locked="true"');
  });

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
