import { describe, expect, it } from "vitest";
import {
  clampRecipe,
  parseRecipe,
  recipeToSlice,
  sanitizeRecipeOverrides,
  serializeRecipe,
  type ThemeRecipe,
} from "../../../src/shared/domain/themeRecipe";
import { buildVsCodeThemeJson } from "../../../src/shared/infra/vscode";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";

describe("recipe lineage round-trip", () => {
  it("preserves a published id through serialize → parse (feed → studio link)", () => {
    const recipe = clampRecipe({
      schema: 1,
      hue: 156,
      mood: "safe",
      seed: 0x1a2b3c,
      id: "row-123",
    });
    const restored = parseRecipe(serializeRecipe(recipe));
    expect(restored?.id).toBe("row-123");
  });

  it("preserves parentId so a remix records its ancestor", () => {
    const recipe = clampRecipe({
      schema: 1,
      hue: 200,
      mood: "bold",
      seed: 42,
      parentId: "row-parent",
    });
    const restored = parseRecipe(serializeRecipe(recipe));
    expect(restored?.parentId).toBe("row-parent");
  });

  it("defaults parentId to null for an original (non-remix) recipe", () => {
    expect(clampRecipe({ schema: 1, hue: 10, mood: "safe", seed: 1 }).parentId).toBeNull();
  });

  it("layers locked overrides over generated colours (pearl lock), surviving round-trip", () => {
    const recipe = clampRecipe({
      schema: 1,
      hue: 156,
      mood: "safe",
      seed: 0x1a2b3c,
      overrides: { background: "#101820", keyword: "#ff5577" },
    });
    const slice = recipeToSlice(recipe);
    expect(slice.ui.background).toBe("#101820");
    expect(slice.tokens.keyword.color).toBe("#ff5577");

    const restored = parseRecipe(serializeRecipe(recipe));
    expect(restored?.overrides).toEqual({ background: "#101820", keyword: "#ff5577" });
  });

  it("sanitizes recipe overrides before preview/export paths consume them", () => {
    const recipe = clampRecipe({
      schema: 1,
      hue: 156,
      mood: "safe",
      seed: 0x1a2b3c,
      name: "  Shared Theme  ",
      id: "x".repeat(140),
      parentId: 42 as unknown as string,
      overrides: {
        background: "red",
        foreground: "#E8FBFF",
        keyword: "#4ee7ff",
        string: "#12345g",
        "editor.background": "#000000",
      } as Record<string, string>,
    });

    expect(recipe.name).toBe("Shared Theme");
    expect(recipe.id).toHaveLength(96);
    expect(recipe.parentId).toBeNull();
    expect(recipe.overrides).toEqual({
      foreground: "#e8fbff",
      keyword: "#4ee7ff",
    });

    const slice = recipeToSlice(recipe);
    expect(slice.ui.foreground).toBe("#e8fbff");
    expect(slice.tokens.keyword.color).toBe("#4ee7ff");
    expect(slice.ui.background).not.toBe("red");
  });

  it("drops non-object or empty override inputs", () => {
    expect(sanitizeRecipeOverrides(null)).toBeUndefined();
    expect(sanitizeRecipeOverrides(["#ffffff"])).toBeUndefined();
    expect(sanitizeRecipeOverrides({ background: "#fff", unknown: "#ffffff" })).toBeUndefined();
  });

  it("preserves light appearance and derives a light VS Code theme", () => {
    const recipe = clampRecipe({
      schema: 1,
      hue: 48,
      mood: "safe",
      seed: 0xabcdef,
      appearance: "light",
    });

    const restored = parseRecipe(serializeRecipe(recipe));
    expect(restored?.appearance).toBe("light");

    const slice = recipeToSlice(recipe);
    const theme = cloneTheme(defaultTheme);
    theme.ui = slice.ui;
    theme.tokens = slice.tokens;
    expect(buildVsCodeThemeJson(theme).type).toBe("light");
  });

  it("ignores inherited prototype keys like __proto__ and toString in raw JSON overrides", () => {
    const raw =
      '{"schema":1,"hue":156,"mood":"safe","seed":1,"overrides":{"__proto__":"#112233","toString":"#445566","constructor":"#778899","keyword":"#AAbbCC"}}';
    const unclamped = JSON.parse(raw) as ThemeRecipe;
    const directSlice = recipeToSlice(unclamped);

    expect(Object.getPrototypeOf(directSlice.tokens)).toBe(Object.prototype);
    expect(Object.hasOwn(directSlice.tokens, "__proto__")).toBe(false);
    expect(Object.hasOwn(directSlice.tokens, "toString")).toBe(false);
    expect(Object.hasOwn(directSlice.tokens, "constructor")).toBe(false);
    expect(typeof directSlice.tokens.toString).toBe("function");
    expect(directSlice.tokens.keyword.color).toBe("#AAbbCC");

    const parsed = parseRecipe(raw);
    expect(parsed?.overrides).toEqual({ keyword: "#aabbcc" });
  });
});
