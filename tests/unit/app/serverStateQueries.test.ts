import { describe, expect, it } from "vitest";
import {
  HUEFY_QUERY_DEFAULTS,
  createServerStateQueryClient,
  feedQueryKey,
  profileQueryKey,
  themeQueryKey,
  reflectDeletedTheme,
} from "../../../src/features/gallery/serverStateQueryClient";

describe("server state query contract", () => {
  it("uses explicit cache defaults instead of TanStack Query refetch defaults", () => {
    const client = createServerStateQueryClient();
    const defaults = client.getDefaultOptions().queries;

    expect(defaults?.staleTime).toBe(HUEFY_QUERY_DEFAULTS.staleTime);
    expect(defaults?.gcTime).toBe(HUEFY_QUERY_DEFAULTS.gcTime);
    expect(defaults?.retry).toBe(HUEFY_QUERY_DEFAULTS.retry);
    expect(defaults?.refetchOnWindowFocus).toBe(false);
  });

  it("builds stable read query keys from normalized inputs", () => {
    expect(
      feedQueryKey({
        sort: "Recent",
        filters: {
          hueMax: 170,
          hueMin: 90,
          hueWrap: false,
          mood: "all",
          query: "  Mint  ",
        },
      }),
    ).toEqual([
      "feed",
      "Recent",
      {
        hueMax: 170,
        hueMin: 90,
        hueWrap: false,
        mood: "all",
        query: "Mint",
      },
    ]);

    expect(themeQueryKey("abc")).toEqual(["theme", "abc"]);
    expect(profileQueryKey("Alice.One")).toEqual(["profile", "alice.one"]);
  });

  it("normalizes @handle queries in feedQueryKey without collapsing bare @ or title text", () => {
    const bareKey = feedQueryKey({
      sort: "Popular",
      filters: { query: "violet.river" },
    });
    expect(
      feedQueryKey({
        sort: "Popular",
        filters: { query: "  @violet.river  " },
      }),
    ).toEqual(bareKey);

    expect(
      feedQueryKey({
        sort: "Popular",
        filters: { query: "@" },
      }),
    ).toEqual([
      "feed",
      "Popular",
      {
        hueMax: null,
        hueMin: null,
        hueWrap: false,
        mood: "all",
        query: "@",
      },
    ]);

    expect(
      feedQueryKey({
        sort: "Popular",
        filters: { query: "  foo @bar  " },
      }),
    ).toEqual([
      "feed",
      "Popular",
      {
        hueMax: null,
        hueMin: null,
        hueWrap: false,
        mood: "all",
        query: "foo @bar",
      },
    ]);
  });
  it("removes a confirmed theme from every cached view without touching unrelated records", () => {
    const client = createServerStateQueryClient();
    const gone = { id: "deleted" },
      kept = { id: "other" };
    const feed = [...feedQueryKey({ sort: "Recent" }), "pages", false];
    const profile = [...profileQueryKey("Example"), 0];
    const otherProfile = [...profileQueryKey("another"), 0];
    const cursor = { rankScore: 3, createdAt: "2026-12-10T00:00:00Z", id: gone.id };
    const detail = [...themeQueryKey(gone.id), 1];
    const otherDetail = [...themeQueryKey(kept.id), 1];
    const untouchedFeed = [...feedQueryKey({ sort: "Popular" }), "pages", false];
    client.setQueryData(feed, {
      pages: [
        { items: [gone, kept], totalCount: 2, hasMore: true, nextCursor: cursor },
        { items: [gone], totalCount: null, hasMore: false, nextCursor: null },
      ],
      pageParams: [null, cursor],
    });
    const other = { pages: [{ items: [kept], totalCount: 1 }], pageParams: [null] };
    client.setQueryData(untouchedFeed, other);
    client.setQueryData(profile, [gone, kept]);
    client.setQueryData(otherProfile, [kept]);
    client.setQueryData(detail, gone);
    client.setQueryData(otherDetail, kept);

    reflectDeletedTheme(client, gone.id, "ExAmPlE");
    expect(client.getQueryData(profile)).toEqual([kept]);
    expect(client.getQueryData(otherProfile)).toEqual([kept]);
    expect(client.getQueryData(detail)).toBeNull();
    expect(client.getQueryData(otherDetail)).toEqual(kept);
    expect(client.getQueryData(feed)).toEqual({
      pages: [
        { items: [kept], totalCount: 1, hasMore: true, nextCursor: cursor },
        { items: [], totalCount: null, hasMore: false, nextCursor: null },
      ],
      pageParams: [null, cursor],
    });
    expect(client.getQueryData(untouchedFeed)).toBe(other);
    expect(client.getQueryState(profile)?.isInvalidated).toBe(true);
    expect(client.getQueryState(otherProfile)?.isInvalidated).toBe(false);
    client.clear();
  });
});
