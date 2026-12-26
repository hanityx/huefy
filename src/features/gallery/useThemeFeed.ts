import { useMemo, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  fetchThemePage,
  supabaseConfigured,
  type FeedCursor,
  type FeedFilters,
  type FeedSort,
  type ThemeFeedPage,
  type ThemeRow,
} from "@/shared/infra/supabaseFeed";
import { matchesFilters, type FeedItem, type SampleFilters } from "@/features/gallery/feedSamples";
import { feedQueryKey } from "@/features/gallery/serverStateQueryClient";
import { normalizeFeedSearchQuery } from "@/features/gallery/feedSearch";

const FEED_PAGE_SIZE = 24;
const MAX_MONO_SCAN_PAGES = 10;

const rowToFeedItem = (row: ThemeRow): FeedItem => ({
  recipe: { ...row.recipe, id: row.id },
  handle: row.handle,
  likes: row.like_count,
  installs: row.install_count,
});

const fetchFilteredThemePage = async ({
  sort,
  cursor,
  signal,
  filters,
  monoOnly,
}: {
  sort: FeedSort;
  signal: AbortSignal;
  cursor?: FeedCursor | null;
  filters: FeedFilters;
  monoOnly: boolean;
}): Promise<ThemeFeedPage> => {
  const hasChromaticHueFilter = filters.hueMin != null && filters.hueMax != null;
  if (!monoOnly && !hasChromaticHueFilter) {
    return fetchThemePage({ sort, limit: FEED_PAGE_SIZE, cursor, filters, signal });
  }

  const clientHueFilter: SampleFilters = monoOnly
    ? { monoOnly: true }
    : {
        hueMin: filters.hueMin,
        hueMax: filters.hueMax,
        hueWrap: filters.hueWrap,
      };

  const matched: ThemeFeedPage["items"] = [];
  let currentCursor = cursor ?? null;
  let hasMore = false;

  for (let pageIndex = 0; pageIndex < MAX_MONO_SCAN_PAGES; pageIndex += 1) {
    const page = await fetchThemePage({
      sort,
      limit: FEED_PAGE_SIZE,
      cursor: currentCursor,
      signal,
      filters,
    });
    for (const row of page.items) {
      if (matchesFilters(rowToFeedItem(row), clientHueFilter)) {
        matched.push(row);
      }
    }
    currentCursor = page.nextCursor;
    hasMore = page.hasMore && Boolean(page.nextCursor);
    if (!hasMore || matched.length >= FEED_PAGE_SIZE) {
      break;
    }
  }

  return {
    items: matched,
    nextCursor: hasMore ? currentCursor : null,
    hasMore,
    totalCount: hasMore || cursor ? null : matched.length,
  };
};

// Ranking can shift between cursor requests. Keep the first occurrence in
// server order and the last known count, even when a sparse page has no count.
const mergeFeedPages = (pages: readonly ThemeFeedPage[]) => {
  const seen = new Set<string>();
  const items: FeedItem[] = [];
  let totalCount: number | null = null;
  for (const page of pages) {
    totalCount = page.totalCount ?? totalCount;
    for (const row of page.items) {
      if (row.id && seen.has(row.id)) continue;
      seen.add(row.id);
      items.push(rowToFeedItem(row));
    }
  }
  return { items, totalCount };
};

export const useThemeFeed = (sort: FeedSort, filters: FeedFilters, monoOnly: boolean) => {
  // The input keeps "@handle" as typed; the RPC matches bare stored handles.
  const requestFilters = useMemo<FeedFilters>(
    () => ({ ...filters, query: normalizeFeedSearchQuery(filters.query) }),
    [filters],
  );
  const feed = useInfiniteQuery({
    queryKey: [...feedQueryKey({ sort, filters: requestFilters }), "pages", monoOnly] as const,
    initialPageParam: null as FeedCursor | null,
    queryFn: ({ pageParam, signal }) =>
      fetchFilteredThemePage({
        sort,
        cursor: pageParam,
        filters: requestFilters,
        monoOnly,
        signal,
      }),
    getNextPageParam: (last) => (last.hasMore ? last.nextCursor : null),
    enabled: supabaseConfigured,
    staleTime: requestFilters.query ? 15_000 : sort === "Popular" ? 60_000 : 30_000,
  });

  // Keep the last confirmed result (including an empty list) visible through
  // both loading and errors. Query placeholderData alone disappears on error.
  const pages = feed.data?.pages;
  const [previous, setPrevious] = useState(pages);
  if (pages && pages !== previous) setPrevious(pages);
  const confirmed = pages ?? previous;
  const snapshot = useMemo(() => confirmed && mergeFeedPages(confirmed), [confirmed]);

  const loadState = !supabaseConfigured
    ? "local"
    : feed.isRefetchError || (!pages && (feed.isError || feed.fetchStatus === "paused"))
      ? "error"
      : pages
        ? "ready"
        : "loading";
  return {
    loadState,
    dbItems: snapshot?.items ?? null,
    liveTotalCount: snapshot?.totalCount ?? null,
    liveHasMore: loadState === "ready" && feed.hasNextPage,
    isLoadingMore: feed.isFetchingNextPage,
    loadMoreFailed: feed.isFetchNextPageError,
    loadNext: feed.fetchNextPage,
    reload: feed.refetch,
  };
};
