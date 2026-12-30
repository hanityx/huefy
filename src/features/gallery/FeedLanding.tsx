// Community theme gallery: browse, filter, preview, like, and remix themes.
// Entry point for the feed; holds route/history state and wires data hooks to UI.
// - Pages: FeedLanding.tsx (feed), ProfilePage.tsx (author profile), ThemeDetail.tsx (share page)
// - State: useThemeFeed.ts (paging/query), useFeedLikes.ts (optimistic likes), feedSamples.ts (catalog)
// - UI parts: components/ (FeedThemeGrid, FeedThemeCard, ThemeDetailModal, FeedFilterBar, FeedControls)
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useThemeFeed } from "@/features/gallery/useThemeFeed";
import { reflectDeletedTheme } from "@/features/gallery/serverStateQueryClient";
import { supabaseConfigured, type FeedFilters, type FeedSort } from "@/shared/infra/supabaseFeed";
import { isGithubAuthEnabled } from "@/shared/infra/supabaseConfig";
import { fetchHandle, isSignedIn, signOut } from "@/shared/infra/supabaseAuth";
import { useFeedLikes } from "@/features/gallery/useFeedLikes";
import { applyEncodedRecipeToVsCodeHost } from "@/shared/infra/vscodeLiveApplyHost";
import { loadLocale } from "@/shared/infra/storage";
import type { Locale } from "@/shared/model/i18n";
import { DEFAULT_SITE_URL, getSeoLocaleMeta } from "@/shared/model/seoMeta";
import { applyPageMeta } from "@/features/gallery/pageMeta";
import { Button } from "@/shared/ui";
import {
  matchesFilters,
  SAMPLE,
  sortSampleItems,
  type FeedItem,
  type SampleFilters,
} from "@/features/gallery/feedSamples";
import { ProductStatePanel } from "@/features/gallery/ProductStatePanel";
import { EnsureServerStateProvider } from "@/features/gallery/serverStateQueries";
import {
  buildFeedHref,
  buildStudioHref,
  navigateProductHref,
  PRODUCT_BEFORE_NAVIGATION,
  PRODUCT_ROUTE_CHANGE_EVENT,
  readProductRoute,
} from "@/shared/infra/productRoute";
import {
  createProductTranslator,
  FeedControls,
  FeedFilterBar,
  FeedSkeletonGrid,
  FeedThemeGrid,
  HUE_FILTERS,
  ThemeDetailModal,
  type HueFilterKey,
} from "@/features/gallery/components";
import styles from "./FeedLanding.module.css";

const LOCAL_PAGE_SIZE = 18;
const FEED_HISTORY_STATE_KEY = "huefyFeedState";
// Read once: Safari recalculates timeOrigin, so later reads can differ on the same page.
const DOCUMENT_START = performance.timeOrigin;

type FeedHistorySnapshot = {
  documentStart: number;
  sort: FeedSort;
  hueFilter: HueFilterKey;
  queryInput: string;
  query: string;
  localVisibleCount: number;
  liveVisibleCount: number;
  appearance: "dark" | "light";
  scrollTop: number;
};

const VALID_FEED_SORTS: ReadonlySet<string> = new Set(["Trending", "Recent", "Popular"]);
const VALID_HUE_FILTERS: ReadonlySet<string> = new Set(HUE_FILTERS.map((filter) => filter.key));

const readFiniteMin = (value: unknown, min: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) && value >= min ? value : fallback;

const readFeedHistorySnapshot = (webview: boolean): FeedHistorySnapshot | null => {
  if (webview || typeof window === "undefined") return null;
  const raw = (window.history?.state as Record<string, unknown> | null)?.[FEED_HISTORY_STATE_KEY];
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  // A normal visit/reload can reuse the history entry, but should start a fresh feed.
  if (
    c.documentStart !== DOCUMENT_START &&
    (performance.getEntriesByType?.("navigation")?.[0] as PerformanceNavigationTiming | undefined)
      ?.type !== "back_forward"
  )
    return null;
  return {
    documentStart: DOCUMENT_START,
    sort: VALID_FEED_SORTS.has(String(c.sort)) ? (c.sort as FeedSort) : "Popular",
    hueFilter: VALID_HUE_FILTERS.has(String(c.hueFilter)) ? (c.hueFilter as HueFilterKey) : "all",
    queryInput: typeof c.queryInput === "string" ? c.queryInput : "",
    query: typeof c.query === "string" ? c.query : "",
    liveVisibleCount: typeof c.liveVisibleCount === "number" ? c.liveVisibleCount : 0,
    localVisibleCount: readFiniteMin(c.localVisibleCount, LOCAL_PAGE_SIZE, LOCAL_PAGE_SIZE),
    appearance: c.appearance === "light" ? "light" : "dark",
    scrollTop: readFiniteMin(c.scrollTop, 0, 0),
  };
};

export function FeedLanding({ webview = false }: { webview?: boolean } = {}) {
  return (
    <EnsureServerStateProvider>
      <FeedLandingContent webview={webview} />
    </EnsureServerStateProvider>
  );
}

function FeedLandingContent({ webview = false }: { webview?: boolean } = {}) {
  const queryClient = useQueryClient();
  const [locale, setLocale] = useState<Locale>(() => loadLocale());
  const t = useMemo(() => createProductTranslator(locale), [locale]);

  useEffect(() => {
    if (webview || typeof window === "undefined") return;
    const syncLocale = () => setLocale(loadLocale());
    window.addEventListener("popstate", syncLocale);
    window.addEventListener(PRODUCT_ROUTE_CHANGE_EVENT, syncLocale);
    return () => {
      window.removeEventListener("popstate", syncLocale);
      window.removeEventListener(PRODUCT_ROUTE_CHANGE_EVENT, syncLocale);
    };
  }, [webview]);

  useEffect(() => {
    if (webview) return;
    const seo = getSeoLocaleMeta(locale);
    const route = readProductRoute();
    const isThemesSubpath = /\/themes\/?$/i.test(
      typeof window !== "undefined" ? (window.location?.pathname ?? "/") : "/",
    );
    const canonicalPath =
      `${route.locale ? `/${seo.slug}` : ""}${isThemesSubpath ? "/themes" : ""}` || "/";
    applyPageMeta({
      title: seo.landing.title,
      description: seo.landing.description,
      canonicalUrl: `${DEFAULT_SITE_URL}${canonicalPath}`,
      ogImage: `${DEFAULT_SITE_URL}${seo.ogImage}`,
      ogLocale: seo.ogLocale,
    });
  }, [locale, webview]);

  const [initialSnapshot] = useState<FeedHistorySnapshot | null>(() =>
    readFeedHistorySnapshot(webview),
  );
  const [sort, setSort] = useState<FeedSort>(initialSnapshot?.sort ?? "Popular");
  const [hueFilter, setHueFilter] = useState<HueFilterKey>(initialSnapshot?.hueFilter ?? "all");
  const [queryInput, setQueryInput] = useState(initialSnapshot?.queryInput ?? "");
  const [query, setQuery] = useState(initialSnapshot?.query ?? "");
  const [localVisibleCount, setLocalVisibleCount] = useState(
    initialSnapshot?.localVisibleCount ?? LOCAL_PAGE_SIZE,
  );
  const [selectedItem, setSelectedItem] = useState<FeedItem | null>(null);
  const [handle, setHandle] = useState<string | null>(null);
  const [appearance, setAppearance] = useState<"dark" | "light">(
    initialSnapshot?.appearance ?? "dark",
  );
  const pendingScrollTopRef = useRef<number | null>(
    initialSnapshot && initialSnapshot.scrollTop > 0 ? initialSnapshot.scrollTop : null,
  );
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const { toggleLike, onInstall, likedOf, deltaOf, countOf, likeError } = useFeedLikes();

  const {
    hueMin,
    hueMax,
    hueWrap,
    monoOnly = false,
  } = HUE_FILTERS.find((filter) => filter.key === hueFilter) ?? HUE_FILTERS[0];
  const feedFilters = useMemo<FeedFilters>(
    () => ({ hueMin, hueMax, hueWrap, query }),
    [hueMax, hueMin, hueWrap, query],
  );
  const localFilters = useMemo<SampleFilters>(
    () => ({ ...feedFilters, monoOnly }),
    [feedFilters, monoOnly],
  );

  const {
    loadState,
    dbItems,
    liveTotalCount,
    liveHasMore,
    isLoadingMore,
    loadMoreFailed,
    loadNext,
    reload,
  } = useThemeFeed(sort, feedFilters, monoOnly);
  const live = loadState === "ready";
  const loadMoreError = loadMoreFailed ? t("feed.loadMoreError") : null;

  useEffect(() => {
    if (!isGithubAuthEnabled() || !isSignedIn()) return;
    let active = true;
    void fetchHandle().then((resolved) => {
      if (active) setHandle(resolved);
    });
    return () => {
      active = false;
    };
  }, []);

  const localItems = useMemo(
    () =>
      sortSampleItems(
        SAMPLE.filter((item) => matchesFilters(item, localFilters)),
        sort,
      ),
    [localFilters, sort],
  );
  const filteredDbItems = useMemo(() => {
    if (!dbItems) return null;
    if (!monoOnly && hueMin == null && hueMax == null) return dbItems;
    return dbItems.filter((item) => matchesFilters(item, localFilters));
  }, [dbItems, hueMax, hueMin, localFilters, monoOnly]);

  const showingStaleLive = supabaseConfigured && loadState === "loading" && dbItems !== null;
  const showingStaleAfterError = supabaseConfigured && loadState === "error" && dbItems !== null;
  const items = filteredDbItems ?? localItems;
  const visibleItems = useMemo(
    () => (filteredDbItems ? items : items.slice(0, localVisibleCount)),
    [filteredDbItems, items, localVisibleCount],
  );

  // Keep filters and paging on this history entry only, not on a fresh Feed visit.
  useEffect(() => {
    if (webview) return;
    const save = () => {
      const snapshot: FeedHistorySnapshot = {
        documentStart: DOCUMENT_START,
        sort,
        hueFilter,
        queryInput,
        query,
        localVisibleCount,
        appearance,
        liveVisibleCount: dbItems?.length ?? 0,
        scrollTop: Math.max(
          window.scrollY,
          document.documentElement.scrollTop,
          document.body.scrollTop,
        ),
      };
      window.history.replaceState(
        { ...window.history.state, [FEED_HISTORY_STATE_KEY]: snapshot },
        "",
      );
    };
    window.addEventListener(PRODUCT_BEFORE_NAVIGATION, save);
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener(PRODUCT_BEFORE_NAVIGATION, save);
      window.removeEventListener("pagehide", save);
    };
  }, [appearance, dbItems?.length, hueFilter, localVisibleCount, query, queryInput, sort, webview]);

  useEffect(() => {
    const top = pendingScrollTopRef.current;
    if (top === null || loadState === "loading") return;
    if (
      dbItems &&
      dbItems.length < (initialSnapshot?.liveVisibleCount ?? 0) &&
      liveHasMore &&
      !loadMoreFailed
    ) {
      if (!isLoadingMore) void loadNext({ cancelRefetch: false });
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      document.body.scrollTop = top;
      window.scrollTo({ top, behavior: "auto" });
      pendingScrollTopRef.current = null;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [dbItems, initialSnapshot, isLoadingMore, liveHasMore, loadMoreFailed, loadNext, loadState]);

  const likesById = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of visibleItems) {
      if (item.recipe.id) map.set(item.recipe.id, item.likes);
    }
    return map;
  }, [visibleItems]);
  const feedDeltaOf = useCallback(
    (id?: string) => {
      if (!id) return 0;
      const base = likesById.get(id);
      return base === undefined ? deltaOf(id) : countOf(id, base) - base;
    },
    [countOf, deltaOf, likesById],
  );
  const totalItems = filteredDbItems ? (liveTotalCount ?? items.length) : items.length;
  const hasMore = filteredDbItems ? liveHasMore : visibleItems.length < items.length;
  const hasActiveFilters = query.length > 0 || hueFilter !== "all";
  const emptyTitle = query
    ? t("feed.noResultsTitleWithQuery", { query })
    : t(hueFilter !== "all" ? "feed.noResultsTitleWithFilter" : "feed.noThemesTitle");
  const emptyDescription = t(
    query
      ? "feed.noResultsDescriptionWithQuery"
      : hueFilter !== "all"
        ? "feed.noResultsDescriptionWithFilter"
        : "feed.noThemesDescription",
  );

  const loadMore = useCallback(() => {
    if (dbItems) {
      if (liveHasMore) void loadNext({ cancelRefetch: false });
    } else {
      setLocalVisibleCount((count) => Math.min(count + LOCAL_PAGE_SIZE, items.length));
    }
  }, [dbItems, items.length, liveHasMore, loadNext]);

  useEffect(() => {
    // Only auto-paginate live network feeds; local catalog uses explicit instant Load more chunks.
    if (!dbItems || !hasMore || isLoadingMore || loadMoreError) return;
    const node = loadMoreRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore();
      },
      { rootMargin: "720px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [dbItems, hasMore, isLoadingMore, loadMore, loadMoreError]);

  const localCount = { count: localItems.length.toLocaleString(locale) };
  const feedLabel =
    loadState === "loading"
      ? showingStaleLive
        ? t("feed.status.loadingStale")
        : t("feed.status.loadingLocal", localCount)
      : loadState === "error"
        ? showingStaleAfterError
          ? t("feed.status.errorStale")
          : t("feed.status.errorLocal", localCount)
        : live
          ? t("feed.status.live")
          : t("feed.status.local", localCount);

  const studioHomeHref = buildStudioHref();
  const feedHref = buildFeedHref();
  const isDark = appearance === "dark";
  const updateFilter = <T,>(cur: T, next: T, set: (value: T) => void) => {
    if (next !== cur) setLocalVisibleCount(LOCAL_PAGE_SIZE);
    set(next);
  };
  const renderLoadMore = (idleLabel: string) =>
    hasMore && (
      <div className={styles.loadMoreBlock}>
        {loadMoreError && <span className={styles.loadMoreError}>{loadMoreError}</span>}
        <Button
          type="button"
          variant="secondary"
          tone="neutral"
          className={styles.loadMoreBtn}
          data-testid="feed-load-more"
          onClick={() => void loadMore()}
          disabled={isLoadingMore}
        >
          {isLoadingMore ? t("feed.loadingMore") : loadMoreError ? t("feed.retry") : idleLabel}
        </Button>
      </div>
    );

  return (
    <div
      className={`${styles.feedPage} ${webview ? styles.feedPageWebview : ""}`}
      data-theme={webview ? undefined : appearance}
    >
      <div className={styles.feedContainer}>
        {!webview && (
          <header className={styles.feedHeader}>
            <div className={styles.headerLeft}>
              <a
                href={studioHomeHref}
                className={styles.brandLink}
                onClick={(event) => navigateProductHref(event, studioHomeHref)}
              >
                <span>Huefy</span>
              </a>
              <nav className={styles.headerNav} aria-label={t("toolbar.navAria")}>
                <a
                  href={feedHref}
                  className={`${styles.navLink} ${styles.navLinkActive}`}
                  aria-current="page"
                  onClick={(event) => navigateProductHref(event, feedHref)}
                >
                  {t("toolbar.feed")}
                </a>
              </nav>
            </div>

            <div className={styles.headerRight}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className={styles.themeToggleBtn}
                data-testid="feed-theme-toggle"
                aria-label={t(isDark ? "feed.switchToLightMode" : "feed.switchToDarkMode")}
                aria-pressed={!isDark}
                title={t(isDark ? "feed.lightMode" : "feed.darkMode")}
                onClick={() => setAppearance((cur) => (cur === "dark" ? "light" : "dark"))}
              >
                {isDark ? (
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <circle cx="8" cy="8" r="3.1" stroke="currentColor" strokeWidth="1.35" />
                    <path
                      d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.58 3.58l1.06 1.06M11.36 11.36l1.06 1.06M12.42 3.58l-1.06 1.06M4.64 11.36l-1.06 1.06"
                      stroke="currentColor"
                      strokeWidth="1.35"
                      strokeLinecap="round"
                    />
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M12.9 10.1A5.25 5.25 0 0 1 5.9 3.1a5.3 5.3 0 1 0 7 7Z"
                      stroke="currentColor"
                      strokeWidth="1.35"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
              </Button>
            </div>
          </header>
        )}

        <main className={styles.feedContent}>
          <h1 className={styles.srOnly}>{t("feed.communityHeading")}</h1>
          <section className={styles.filterStrip} aria-label={t("feed.hueFilterAria")}>
            <FeedControls
              feedLabel={feedLabel}
              handle={supabaseConfigured && isGithubAuthEnabled() ? handle : null}
              sort={sort}
              webview={webview}
              t={t}
              onSortChange={(nextSort) => updateFilter(sort, nextSort, setSort)}
              onLogout={() => {
                signOut();
                setHandle(null);
              }}
            />
            <FeedFilterBar
              hueFilter={hueFilter}
              query={query}
              queryInput={queryInput}
              instantSearch={!live}
              shortcutDisabled={Boolean(selectedItem)}
              webview={webview}
              t={t}
              onHueFilterChange={(hue) => updateFilter(hueFilter, hue, setHueFilter)}
              onQueryInputChange={setQueryInput}
              onQuerySubmit={(value) => updateFilter(query, value, setQuery)}
              onQueryClear={() => {
                setQueryInput("");
                updateFilter(query, "", setQuery);
              }}
            />
          </section>

          {loadState === "error" && (
            <div className={styles.feedStateBlock}>
              <ProductStatePanel
                tone="error"
                eyebrow={t("feed.liveErrorEyebrow")}
                title={t(showingStaleAfterError ? "feed.errorStaleTitle" : "feed.errorLocalTitle")}
                description={t(
                  showingStaleAfterError
                    ? "feed.errorStaleDescription"
                    : "feed.errorLocalDescription",
                )}
                action={{ label: t("feed.reload"), onClick: () => void reload() }}
              />
            </div>
          )}

          {loadState === "loading" && items.length === 0 ? (
            <FeedSkeletonGrid t={t} />
          ) : items.length > 0 ? (
            <>
              <FeedThemeGrid
                locale={locale}
                visibleItems={visibleItems}
                totalItems={totalItems}
                webview={webview}
                canInteract={(id) => Boolean(live && dbItems && id && !webview)}
                likedOf={likedOf}
                deltaOf={feedDeltaOf}
                onToggleLike={toggleLike}
                onInstall={onInstall}
                onOpenDetail={setSelectedItem}
                t={t}
              />
              {dbItems && hasMore && (
                <div ref={loadMoreRef} className={styles.loadMoreSentinel} aria-hidden="true" />
              )}
              {renderLoadMore(
                t("feed.loadMoreCount", {
                  shown: visibleItems.length.toLocaleString(locale),
                  total: totalItems.toLocaleString(locale),
                }),
              )}
            </>
          ) : loadState === "error" ? null : (
            <div role="status" aria-live="polite" aria-atomic="true">
              <ProductStatePanel
                tone="empty"
                eyebrow={t(hasActiveFilters ? "feed.noResultsEyebrow" : "feed.noThemesEyebrow")}
                title={emptyTitle}
                description={emptyDescription}
                action={
                  hasMore || webview
                    ? undefined
                    : { label: t("feed.openStudio"), href: studioHomeHref }
                }
              />
              {renderLoadMore(t("feed.more"))}
            </div>
          )}
          {selectedItem && (
            <ThemeDetailModal
              locale={locale}
              item={selectedItem}
              interactive={Boolean(live && dbItems && selectedItem.recipe.id && !webview)}
              liked={likedOf(selectedItem.recipe.id)}
              displayLikes={countOf(selectedItem.recipe.id, selectedItem.likes)}
              webview={webview}
              onClose={() => setSelectedItem(null)}
              onToggleLike={toggleLike}
              onInstall={onInstall}
              onApply={(recipeParam) => applyEncodedRecipeToVsCodeHost(recipeParam)}
              onDeleted={(id) => reflectDeletedTheme(queryClient, id, selectedItem.handle)}
              t={t}
            />
          )}
          {likeError && (
            <div
              className={styles.likeToast}
              role="status"
              aria-live="polite"
              data-testid="feed-like-error"
            >
              {t(likeError === "rate_limited" ? "feed.likeRateLimited" : "feed.likeFailed")}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
