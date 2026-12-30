import { describe, expect, it } from "vitest";
import {
  buildSampleFeedItems,
  FEED_CATALOG_ITEMS,
  FEED_CATALOG_SIZE,
  isMonoFeedItem,
  matchesFilters,
  SAMPLE,
  sortSampleItems,
  type FeedHueTag,
  type FeedItem,
  type FeedSpecimenKey,
} from "../../../src/features/gallery/feedSamples";
import { HUE_FILTERS } from "../../../src/features/gallery/components/feedHueFilters";
import { getContrastRatio, hexToOklch } from "../../../src/shared/domain/colorMath";
import { recipeToPalette } from "../../../src/shared/domain/themeRecipe";
import { SURFACE_DEFAULTS } from "../../../src/shared/model/surfaceDefaults";

const ALL_SYNTAX_ROLES = [
  "keyword",
  "function",
  "string",
  "number",
  "comment",
  "type",
  "variable",
  "operator",
  "property",
  "error",
] as const;

const ALL_HUE_TAGS: readonly FeedHueTag[] = [
  "ice",
  "blue",
  "mint",
  "violet",
  "amber",
  "ember",
  "mono",
];

const ALL_SPECIMENS: readonly FeedSpecimenKey[] = [
  "ts",
  "rs",
  "py",
  "css",
  "tsx",
  "go",
  "sql",
  "toml",
  "sh",
  "json",
];

describe("108-theme curated editorial feed catalog", () => {
  it("ships 108 unique curated themes with ~65% dark / ~35% light balance and zero forbidden strings", () => {
    expect(FEED_CATALOG_SIZE).toBe(108);
    expect(FEED_CATALOG_ITEMS).toHaveLength(108);
    expect(SAMPLE).toHaveLength(108);

    const ids = new Set(FEED_CATALOG_ITEMS.map((item) => item.id));
    const names = new Set(FEED_CATALOG_ITEMS.map((item) => item.recipe.name));
    expect(ids.size).toBe(108);
    expect(names.size).toBe(108);

    for (const item of FEED_CATALOG_ITEMS) {
      expect(item.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(item.handle).toBe("huefy");
    }

    const darkCount = SAMPLE.filter((item) => item.recipe.appearance === "dark").length;
    const lightCount = SAMPLE.filter((item) => item.recipe.appearance === "light").length;
    expect(darkCount).toBe(70);
    expect(lightCount).toBe(38);

    const moods = new Set(SAMPLE.map((item) => item.recipe.mood));
    expect(moods).toEqual(new Set(["safe", "bold"]));

    // Honest zeroed local counters (no fabricated vanity counts).
    expect(SAMPLE.every((item) => item.likes === 0)).toBe(true);
    expect(SAMPLE.every((item) => item.installs === 0 && Number.isInteger(item.installs))).toBe(
      true,
    );

    // Zero placeholder strings across every ID, name, and handle.
    const forbiddenTokens = ["sample", "demo", "test", "placeholder", "lorem"];
    const forbidden = new RegExp(forbiddenTokens.join("|"), "i");
    for (const item of FEED_CATALOG_ITEMS) {
      expect(forbidden.test(`${item.id} ${item.recipe.name ?? ""} ${item.handle}`)).toBe(false);
    }

    // Flagship surface defaults remain anchored to default dark and pure white light surfaces.
    const darkRef = SAMPLE.find((item) => item.recipe.name === "Slate Studio");
    const lightRef = SAMPLE.find((item) => item.recipe.name === "Azure Mark");
    expect(darkRef?.recipe.overrides).toMatchObject(SURFACE_DEFAULTS.dark);
    expect(lightRef?.recipe.overrides).toMatchObject(SURFACE_DEFAULTS.light);
  });

  it("covers all 7 hue filters (>= 12 themes each including Mono) and all 10 language specimens", () => {
    for (const tag of ALL_HUE_TAGS) {
      const count = FEED_CATALOG_ITEMS.filter((item) => item.hueTag === tag).length;
      expect(count, `hueTag ${tag} must have >= 12 themes`).toBeGreaterThanOrEqual(12);
    }

    for (const filter of HUE_FILTERS) {
      if (filter.key === "all") {
        expect(SAMPLE.filter((item) => matchesFilters(item, {})).length).toBe(108);
        continue;
      }
      const matched = SAMPLE.filter((item) =>
        matchesFilters(item, {
          hueMin: filter.hueMin,
          hueMax: filter.hueMax,
          hueWrap: filter.hueWrap,
          monoOnly: filter.monoOnly,
        }),
      );
      expect(matched.length, `filter ${filter.key} must match >= 12 themes`).toBeGreaterThanOrEqual(
        12,
      );
      if (filter.monoOnly) {
        expect(matched.every((item) => item.hueTag === "mono")).toBe(true);
      } else {
        expect(matched.every((item) => item.hueTag !== "mono")).toBe(true);
      }
    }

    const specimenSet = new Set(FEED_CATALOG_ITEMS.map((item) => item.specimen));
    for (const key of ALL_SPECIMENS) {
      expect(specimenSet.has(key), `missing specimen ${key}`).toBe(true);
    }
  });

  it("guarantees 100% WCAG AA contrast (>= 4.5:1) across ALL 108 themes on background, activeLine, AND selection (3,564 pairs) with diverse light and dark surfaces", () => {
    const surfaces = ["background", "activeLine", "selection"] as const;
    const darkBackgrounds = new Set<string>();
    const lightBackgrounds = new Set<string>();
    let checkedPairs = 0;

    for (const item of FEED_CATALOG_ITEMS) {
      const palette = recipeToPalette(item.recipe);
      for (const surfaceKey of surfaces) {
        const surfaceHex = palette[surfaceKey];
        const fgRatio = getContrastRatio(palette.foreground, surfaceHex);
        expect(
          fgRatio,
          `${item.id} foreground (${palette.foreground}) on ${surfaceKey} (${surfaceHex})`,
        ).toBeGreaterThanOrEqual(4.5);
        checkedPairs += 1;

        for (const role of ALL_SYNTAX_ROLES) {
          const ratio = getContrastRatio(palette[role], surfaceHex);
          expect(
            ratio,
            `${item.id}.${role} (${palette[role]}) on ${surfaceKey} (${surfaceHex})`,
          ).toBeGreaterThanOrEqual(4.5);
          checkedPairs += 1;
        }
      }

      if (item.recipe.appearance === "light") {
        lightBackgrounds.add(palette.background);
        expect(
          hexToOklch(palette.background).l,
          `${item.id} light background ${palette.background} must have high luminance (L >= 0.90)`,
        ).toBeGreaterThanOrEqual(0.9);
        expect(
          hexToOklch(palette.activeLine).l,
          `${item.id} light activeLine ${palette.activeLine} must have high luminance (L >= 0.84)`,
        ).toBeGreaterThanOrEqual(0.84);
        expect(
          hexToOklch(palette.selection).l,
          `${item.id} light selection ${palette.selection} must have high luminance (L >= 0.84)`,
        ).toBeGreaterThanOrEqual(0.84);
      } else {
        darkBackgrounds.add(palette.background);
        expect(
          hexToOklch(palette.background).l,
          `${item.id} dark background ${palette.background} must have dark luminance (L <= 0.30)`,
        ).toBeLessThanOrEqual(0.3);
      }
    }

    expect(checkedPairs).toBe(108 * 11 * 3);
    expect(darkBackgrounds.size).toBeGreaterThanOrEqual(12);
    expect(lightBackgrounds.size).toBeGreaterThanOrEqual(8);
  });

  it("classifies untagged recipes for Mono consistently across ALL syntax roles (not just keyword+function)", () => {
    const monoBase = FEED_CATALOG_ITEMS.find((item) => item.hueTag === "mono")!;
    const untaggedMono: FeedItem = {
      recipe: { ...monoBase.recipe },
      handle: "mono.fixture",
      likes: 0,
      installs: 0,
    };
    expect(isMonoFeedItem(untaggedMono)).toBe(true);
    expect(matchesFilters(untaggedMono, { monoOnly: true })).toBe(true);
    expect(matchesFilters(untaggedMono, { hueMin: 211, hueMax: 255 })).toBe(false);

    // Vivid string role breaks Mono even when keyword and function are neutral gray.
    const untaggedWithChromaticString: FeedItem = {
      recipe: {
        ...monoBase.recipe,
        hue: 220,
        overrides: {
          ...monoBase.recipe.overrides,
          string: "#4ad66d",
        },
      },
      handle: "hybrid.fixture",
      likes: 0,
      installs: 0,
    };
    expect(isMonoFeedItem(untaggedWithChromaticString)).toBe(false);
    expect(matchesFilters(untaggedWithChromaticString, { monoOnly: true })).toBe(false);
    expect(matchesFilters(untaggedWithChromaticString, { hueMin: 211, hueMax: 255 })).toBe(true);

    // Every catalog item keeps exact untagged Mono vs chromatic separation.
    for (const item of FEED_CATALOG_ITEMS) {
      const untagged: FeedItem = {
        recipe: { ...item.recipe },
        handle: item.handle,
        likes: 0,
        installs: 0,
      };
      expect(isMonoFeedItem(untagged), `untagged mono classification for ${item.id}`).toBe(
        item.hueTag === "mono",
      );
    }
  });

  it("supports wrap-around red hue filtering, search across all 108 items, and distinct sort orders", () => {
    const warm = SAMPLE.filter((item) =>
      matchesFilters(item, { hueMin: 316, hueMax: 25, hueWrap: true }),
    );
    expect(warm.some((item) => item.recipe.hue <= 25)).toBe(true);
    expect(warm.some((item) => item.recipe.hue >= 316)).toBe(true);
    expect(warm.some((item) => item.recipe.hue > 25 && item.recipe.hue < 316)).toBe(false);

    expect(
      SAMPLE.filter((item) => matchesFilters(item, { query: "Titanium Ice" })).length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      SAMPLE.filter((item) => matchesFilters(item, { query: "mono" })).length,
    ).toBeGreaterThanOrEqual(14);
    expect(SAMPLE.filter((item) => matchesFilters(item, { query: "huefy" })).length).toBe(108);

    const trendingIds = sortSampleItems(SAMPLE, "Trending")
      .slice(0, 12)
      .map((i) => i.id);
    const popularIds = sortSampleItems(SAMPLE, "Popular")
      .slice(0, 12)
      .map((i) => i.id);
    const recentIds = sortSampleItems(SAMPLE, "Recent")
      .slice(0, 12)
      .map((i) => i.id);
    expect(trendingIds).not.toEqual(popularIds);
    expect(trendingIds).not.toEqual(recentIds);
    expect(popularIds).not.toEqual(recentIds);
  });

  it("generates deterministic sample slices for custom counts", () => {
    const first = buildSampleFeedItems(12);
    const second = buildSampleFeedItems(12);

    expect(first).toEqual(second);
    expect(first).toHaveLength(12);
    expect(first.every((item) => item.likes === 0 && item.installs === 0)).toBe(true);

    const extended = buildSampleFeedItems(120);
    expect(extended).toHaveLength(120);
    expect(new Set(extended.map((item) => item.id)).size).toBe(120);
  });
});
