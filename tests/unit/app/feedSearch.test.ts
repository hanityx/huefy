import { describe, expect, it } from "vitest";
import { normalizeFeedSearchQuery } from "../../../src/features/gallery/feedSearch";
import { matchesFilters, SAMPLE, type FeedItem } from "../../../src/features/gallery/feedSamples";

const VIOLET_RIVER_ITEM: FeedItem = {
  id: "violet-dusk",
  hueTag: "violet",
  specimen: "ts",
  recipe: {
    schema: 1,
    name: "Violet Dusk",
    hue: 274,
    mood: "safe",
    appearance: "dark",
    seed: 109,
  },
  handle: "violet.river",
  likes: 7,
  installs: 2,
};

describe("normalizeFeedSearchQuery", () => {
  it("strips a single leading @ from handle-shaped queries while trimming whitespace", () => {
    expect(normalizeFeedSearchQuery("@violet.river")).toBe("violet.river");
    expect(normalizeFeedSearchQuery("  @Violet.River  ")).toBe("Violet.River");
    expect(normalizeFeedSearchQuery("@qa-theme-author")).toBe("qa-theme-author");
    expect(normalizeFeedSearchQuery("@user_01")).toBe("user_01");
    expect(normalizeFeedSearchQuery("@vio")).toBe("vio");
    expect(normalizeFeedSearchQuery("@a")).toBe("a");
  });

  it("preserves bare handles, title queries, multi-word queries, and non-handle @ edge cases", () => {
    expect(normalizeFeedSearchQuery("violet.river")).toBe("violet.river");
    expect(normalizeFeedSearchQuery("Nord")).toBe("Nord");
    expect(normalizeFeedSearchQuery("  Midnight Pine  ")).toBe("Midnight Pine");
    expect(normalizeFeedSearchQuery("foo @bar")).toBe("foo @bar");
    expect(normalizeFeedSearchQuery("@")).toBe("@");
    expect(normalizeFeedSearchQuery("   @   ")).toBe("@");
    expect(normalizeFeedSearchQuery("a@b")).toBe("a@b");
    expect(normalizeFeedSearchQuery("@@foo")).toBe("@@foo");
    expect(normalizeFeedSearchQuery("@ foo")).toBe("@ foo");
    expect(normalizeFeedSearchQuery("@.foo")).toBe("@.foo");
    expect(normalizeFeedSearchQuery("")).toBe("");
    expect(normalizeFeedSearchQuery("   ")).toBe("");
    expect(normalizeFeedSearchQuery(undefined)).toBe("");
    expect(normalizeFeedSearchQuery(null)).toBe("");
  });
});

describe("matchesFilters with @handle search", () => {
  it("matches @handle identically to bare handle in the local curated catalog", () => {
    const bare = SAMPLE.filter((item) => matchesFilters(item, { query: "huefy" }));
    const withAt = SAMPLE.filter((item) => matchesFilters(item, { query: "@huefy" }));
    const paddedMixedCase = SAMPLE.filter((item) => matchesFilters(item, { query: "  @HUEFY  " }));

    expect(bare.length).toBe(SAMPLE.length);
    expect(withAt.map((item) => item.id)).toEqual(bare.map((item) => item.id));
    expect(paddedMixedCase.map((item) => item.id)).toEqual(bare.map((item) => item.id));
  });

  it("matches a @violet.river item and preserves ordinary title searches", () => {
    const items = [VIOLET_RIVER_ITEM, ...SAMPLE];

    expect(items.filter((item) => matchesFilters(item, { query: "@violet.river" }))).toEqual([
      VIOLET_RIVER_ITEM,
    ]);
    expect(items.filter((item) => matchesFilters(item, { query: "  @Violet.River  " }))).toEqual([
      VIOLET_RIVER_ITEM,
    ]);
    expect(items.filter((item) => matchesFilters(item, { query: "Violet Dusk" }))).toEqual([
      VIOLET_RIVER_ITEM,
    ]);
    expect(
      SAMPLE.filter((item) => matchesFilters(item, { query: "Slate Studio" })).map(
        (item) => item.id,
      ),
    ).toContain("slate-studio");
  });

  it("does not turn bare @ or double @@ into an unfiltered query", () => {
    expect(SAMPLE.filter((item) => matchesFilters(item, { query: "@" }))).toEqual([]);
    expect(SAMPLE.filter((item) => matchesFilters(item, { query: "   @   " }))).toEqual([]);
    expect(SAMPLE.filter((item) => matchesFilters(item, { query: "@@huefy" }))).toEqual([]);
  });
});
