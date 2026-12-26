import { afterEach, describe, expect, it, vi } from "vitest";
import type { ThemeRecipe } from "../../../src/shared/domain/themeRecipe";
import {
  PENDING_PUBLISH_RECIPE_KEY,
  savePendingPublishRecipe,
  takePendingPublishRecipe,
} from "../../../src/features/builder/composer/ColorComposerPublishIntent";

const makeSessionStorage = () => {
  const store = new Map<string, string>();
  return {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store.set(key, String(value));
    }),
    removeItem: vi.fn((key: string) => {
      store.delete(key);
    }),
  };
};

describe("ColorComposer publish auth intent", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps the clicked recipe for one publish after GitHub auth", () => {
    const sessionStorage = makeSessionStorage();
    vi.stubGlobal("window", { sessionStorage });
    const recipe: ThemeRecipe = {
      schema: 1,
      hue: 42,
      mood: "bold",
      appearance: "light",
      seed: 1234,
      name: "Mint Daylight",
      parentId: "parent-theme",
    };

    savePendingPublishRecipe(recipe);
    const restored = takePendingPublishRecipe();

    expect(sessionStorage.setItem).toHaveBeenCalledWith(
      PENDING_PUBLISH_RECIPE_KEY,
      JSON.stringify(recipe),
    );
    expect(restored).toEqual(recipe);
    expect(takePendingPublishRecipe()).toBeNull();
  });

  it("removes malformed publish intent instead of retrying bad data", () => {
    const sessionStorage = makeSessionStorage();
    vi.stubGlobal("window", { sessionStorage });
    sessionStorage.setItem(PENDING_PUBLISH_RECIPE_KEY, "{bad json");

    expect(takePendingPublishRecipe()).toBeNull();
    expect(sessionStorage.removeItem).toHaveBeenCalledWith(PENDING_PUBLISH_RECIPE_KEY);
  });
});
