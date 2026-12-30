import { describe, expect, it } from "vitest";
import { parseApplyDeeplink } from "../../../extensions/vscode/src/protocol/deeplink";
import {
  DEFAULT_RECIPE,
  encodeRecipeParam,
  recipeToPalette,
} from "../../../src/shared/domain/themeRecipe";
import {
  buildComposerRecipe,
  restoreComposerRemix,
} from "../../../src/features/builder/composer/colorComposerRecipe";
import { buildVsCodeApplyDeeplink } from "../../../src/shared/infra/vscodeDeeplink";

describe("color composer recipe", () => {
  it("uses the currently displayed palette as recipe overrides for VS Code handoff", () => {
    const recipe = buildComposerRecipe({
      hue: 156,
      radius: 0.25,
      seed: 0x1a2b3c,
      name: "Studio handoff",
      parentId: null,
      appearance: "dark",
      palette: {
        background: "#0b1221",
        foreground: "#dfe8f5",
        selection: "#264f78",
        activeLine: "#1f2a3d",
        keyword: "#7cd4c6",
        function: "#f7b731",
        string: "#a8dadc",
        number: "#f1faee",
        comment: "#6c757d",
        type: "#ee5a6f",
        variable: "#dfe8f5",
        operator: "#dfe8f5",
        property: "#9cdcfe",
        error: "#ff6b6b",
      },
    });
    const parsed = parseApplyDeeplink(
      new URL(buildVsCodeApplyDeeplink(recipe)).pathname,
      new URL(buildVsCodeApplyDeeplink(recipe)).search,
    );

    expect(recipe.overrides?.background).toBe("#0b1221");
    expect(recipe.overrides?.foreground).toBe("#dfe8f5");
    expect(recipe.overrides?.selection).toBe("#264f78");
    expect(recipe.overrides?.activeLine).toBe("#1f2a3d");
    expect(parsed?.payload?.["workbench.colorCustomizations"]["editor.background"]).toBe("#0b1221");
    expect(parsed?.payload?.["workbench.colorCustomizations"]["editor.foreground"]).toBe("#dfe8f5");
    expect(
      parsed?.payload?.["editor.semanticTokenColorCustomizations"].rules.keyword.foreground,
    ).toBe("#7cd4c6");
  });
});

describe("composer remix restoration", () => {
  const palette = recipeToPalette(DEFAULT_RECIPE);
  const source = encodeRecipeParam({ ...DEFAULT_RECIPE, id: "base", overrides: palette });
  const search = "?" + new URLSearchParams({ recipe: source, locks: "keyword" });

  it("applies only matching history with its own locks before the first frame", () => {
    const overrides = { ...palette, comment: "#00aaff" };
    const saved = {
      source,
      recipe: encodeRecipeParam({ ...DEFAULT_RECIPE, overrides }),
      locks: "comment",
    };
    const restored = restoreComposerRemix(search, saved);
    expect(restored?.palette.comment).toBe("#00aaff");
    expect(restored?.locks).toEqual({ comment: "#00aaff" });
    expect(restoreComposerRemix(search, { ...saved, locks: "" })?.locks).toEqual({});
  });

  it("ignores unrelated or malformed draft data, including stale lock names", () => {
    for (const saved of [
      { source: "other", recipe: source, locks: "background" },
      { source, recipe: "invalid", locks: "background" },
    ]) {
      const restored = restoreComposerRemix(search, saved);
      expect(restored?.recipe.id).toBe("base");
      expect(restored?.locks).toEqual({ keyword: palette.keyword.toLowerCase() });
    }
    expect(restoreComposerRemix("?recipe=bad")).toBeNull();
    expect(restoreComposerRemix("")).toBeNull();
  });

  it("keeps legacy sparse overrides locked without an explicit lock parameter", () => {
    const overrides = { keyword: "#feefee" };
    const recipe = encodeRecipeParam({ ...DEFAULT_RECIPE, overrides });
    expect(restoreComposerRemix("?" + new URLSearchParams({ recipe }))?.locks).toEqual(overrides);
  });
});
