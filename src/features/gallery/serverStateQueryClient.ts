import { QueryClient, type InfiniteData } from "@tanstack/react-query";
import type { FeedFilters, FeedSort, ThemeFeedPage, ThemeRow } from "@/shared/infra/supabaseFeed";
import { normalizeFeedSearchQuery } from "@/features/gallery/feedSearch";

export const HUEFY_QUERY_DEFAULTS = {
  staleTime: 60_000,
  gcTime: 10 * 60_000,
  retry: 1,
  refetchOnWindowFocus: false,
} as const;

export const createServerStateQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: HUEFY_QUERY_DEFAULTS,
    },
  });

const normalizeFeedFilters = (filters: FeedFilters = {}) => ({
  hueMax: filters.hueMax ?? null,
  hueMin: filters.hueMin ?? null,
  hueWrap: filters.hueWrap ?? false,
  mood: filters.mood ?? "all",
  query: normalizeFeedSearchQuery(filters.query),
});

export const feedQueryKey = ({ sort, filters }: { sort: FeedSort; filters?: FeedFilters }) =>
  ["feed", sort, normalizeFeedFilters(filters)] as const;

export const themeQueryKey = (themeId: string) => ["theme", themeId] as const;

export const profileQueryKey = (handle: string) =>
  ["profile", handle.trim().toLowerCase()] as const;

/** Reflect a confirmed owner deletion before background refetch, including cached profile pages. */
export const reflectDeletedTheme = (client: QueryClient, themeId: string, handle: string) => {
  const profile = profileQueryKey(handle);
  const detail = themeQueryKey(themeId);

  client.setQueriesData<ThemeRow[]>({ queryKey: profile }, (rows) =>
    rows?.some((row) => row.id === themeId) ? rows.filter((row) => row.id !== themeId) : rows,
  );
  client.setQueriesData<ThemeRow | null>({ queryKey: detail }, (row) => (row ? null : row));
  client.setQueriesData<InfiniteData<ThemeFeedPage>>({ queryKey: ["feed"] }, (data) => {
    if (!data?.pages.some((page) => page.items.some((row) => row.id === themeId))) return data;
    return {
      ...data,
      pages: data.pages.map((page) => ({
        ...page,
        items: page.items.filter((row) => row.id !== themeId),
        totalCount: page.totalCount === null ? null : Math.max(0, page.totalCount - 1),
      })),
    };
  });

  for (const queryKey of [["feed"], profile, detail]) {
    void client.invalidateQueries({ queryKey });
  }
};
