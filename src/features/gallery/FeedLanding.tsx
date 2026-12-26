import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useThemeFeed } from "@/features/gallery/useThemeFeed";
import { reflectDeletedTheme } from "@/features/gallery/serverStateQueryClient";
import { encodeRecipeParam, recipeToPalette } from "@/shared/domain/themeRecipe";
import {
  deleteThemeAnon,
  supabaseConfigured,
  type FeedFilters,
  type FeedSort,
} from "@/shared/infra/supabaseFeed";
import { isGithubAuthEnabled } from "@/shared/infra/supabaseConfig";
import { getAnonDeleteToken, hasAnonDeleteToken } from "@/shared/infra/anonDeleteTokens";
import { fetchHandle, isSignedIn, signOut } from "@/shared/infra/supabaseAuth";
import { useFeedLikes } from "@/features/gallery/useFeedLikes";
import { applyEncodedRecipeToVsCodeHost } from "@/shared/infra/vscodeLiveApplyHost";
import { loadLocale } from "@/shared/infra/storage";
import type { Locale } from "@/shared/model/i18n";
import { DEFAULT_SITE_URL, getSeoLocaleMeta } from "@/shared/model/seoMeta";
import { applyPageMeta } from "@/features/gallery/pageMeta";
import { Button, PreviewFrame } from "@/shared/ui";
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
  buildProfileHref,
  buildStudioHref,
  navigateProductHref,
  PRODUCT_BEFORE_NAVIGATION,
  PRODUCT_ROUTE_CHANGE_EVENT,
  readProductRoute,
} from "@/shared/infra/productRoute";
import {
  createProductTranslator,
  defaultProductTranslator,
  FeedControls,
  FeedFilterBar,
  FeedSkeletonGrid,
  FeedThemeGrid,
  HeartIcon,
  HUE_FILTERS,
  moodLabel,
  RemixIcon,
  resolveCodeSpecimen,
  type ProductTranslator,
  type HueFilterKey,
} from "@/features/gallery/components";
import styles from "./FeedLanding.module.css";

const LOCAL_PAGE_SIZE = 18;
const LOCAL_VISIBLE_STEP = 18;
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
    localVisibleCount:
      typeof c.localVisibleCount === "number" &&
      Number.isFinite(c.localVisibleCount) &&
      c.localVisibleCount >= LOCAL_PAGE_SIZE
        ? c.localVisibleCount
        : LOCAL_PAGE_SIZE,
    appearance: c.appearance === "light" ? "light" : "dark",
    scrollTop:
      typeof c.scrollTop === "number" && Number.isFinite(c.scrollTop) && c.scrollTop > 0
        ? c.scrollTop
        : 0,
  };
};

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

export function ThemeDetailModal({
  item,
  liked,
  displayLikes,
  interactive,
  webview,
  onClose,
  onToggleLike,
  onInstall,
  onApply,
  onDeleted,
  t = defaultProductTranslator,
  locale = "en",
}: {
  item: FeedItem;
  liked: boolean;
  displayLikes: number;
  interactive: boolean;
  webview: boolean;
  onClose: () => void;
  onToggleLike: (id?: string) => void;
  onInstall: (id?: string) => void;
  onApply: (recipeParam: string, id?: string) => boolean | void;
  onDeleted?: (themeId: string) => void;
  t?: ProductTranslator;
  locale?: Locale;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const canDelete = Boolean(
    !webview && interactive && item.recipe.id && hasAnonDeleteToken(item.recipe.id),
  );

  const handleDelete = async () => {
    const themeId = item.recipe.id;
    if (!themeId || deleting) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      setDeleteError(null);
      return;
    }
    const token = getAnonDeleteToken(themeId);
    if (!token) {
      setConfirmDelete(false);
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteThemeAnon(themeId, token);
      onDeleted?.(themeId);
      onClose();
    } catch {
      setDeleteError(t("themeDetail.deleteFailed"));
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };
  const p = useMemo(() => recipeToPalette(item.recipe), [item.recipe]);
  const paletteDots = useMemo(
    () => [p.keyword, p.function, p.string, p.number, p.error],
    [p.error, p.function, p.keyword, p.number, p.string],
  );
  const specimen = resolveCodeSpecimen(item);
  const recipeParam = encodeRecipeParam(item.recipe);
  const studioHref = buildStudioHref(recipeParam);
  const authorHref = buildProfileHref(item.handle);
  const seedLabel = item.recipe.seed.toString(16).padStart(6, "0").slice(-6).toUpperCase();
  const itemMoodLabel = moodLabel(item.recipe.mood, t);
  const themeName = item.recipe.name ?? t("feed.untitled");
  const isLightTheme = item.recipe.appearance === "light";
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previousActiveElement =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = dialogRef.current;
    const tabbable = (root: HTMLElement) =>
      Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) =>
          el.tabIndex >= 0 &&
          el.getClientRects().length > 0 &&
          getComputedStyle(el).visibility !== "hidden",
      );
    if (panel) (tabbable(panel)[0] ?? panel).focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const focusables = tabbable(root);
      event.preventDefault();
      if (focusables.length === 0) {
        root.focus();
        return;
      }
      const current = document.activeElement;
      const currentIndex = current instanceof HTMLElement ? focusables.indexOf(current) : -1;
      if (currentIndex === -1) {
        (event.shiftKey ? focusables[focusables.length - 1] : focusables[0]).focus();
        return;
      }
      const nextIndex = event.shiftKey
        ? (currentIndex - 1 + focusables.length) % focusables.length
        : (currentIndex + 1) % focusables.length;
      focusables[nextIndex].focus();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown, true);
      if (previousActiveElement && document.contains(previousActiveElement)) {
        previousActiveElement.focus();
      }
    };
  }, []);

  return (
    <div
      className={styles.modalBackdrop}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={styles.modalPanel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="feed-theme-detail-title"
        tabIndex={-1}
      >
        <header className={styles.modalHeader}>
          <div>
            <h2 id="feed-theme-detail-title" className={styles.modalTitle}>
              {themeName}
            </h2>
            <div className={styles.modalMeta}>
              {item.handle === "community" ? (
                <span>{t("feed.communityAuthor")}</span>
              ) : (
                <a
                  href={authorHref}
                  className={styles.modalAuthorLink}
                  onClick={(event) => navigateProductHref(event, authorHref)}
                >
                  @{item.handle}
                </a>
              )}
              <span>
                {t(isLightTheme ? "composer.appearanceLight" : "composer.appearanceDark")}
              </span>
              <span>{itemMoodLabel}</span>
              <span>H{item.recipe.hue}</span>
              <span>#{seedLabel}</span>
              <span>
                {t("feed.installsCount", { count: item.installs.toLocaleString(locale) })}
              </span>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className={styles.modalClose}
            aria-label={t("feed.closeDetail")}
            onClick={onClose}
          >
            ×
          </Button>
        </header>
        <div className={styles.modalBody}>
          <PreviewFrame
            palette={p}
            paletteDots={paletteDots}
            isLightTheme={isLightTheme}
            fileName={specimen.fileName}
            size="lg"
            surface="flush"
            className={styles.modalPreview}
            aria-label={t("feed.codePreview", { theme: themeName })}
          >
            {specimen.render(p)}
          </PreviewFrame>
        </div>
        <footer className={styles.modalFooter}>
          {canDelete && (
            <Button
              type="button"
              variant="ghost"
              tone="danger"
              className={styles.modalActionBtn}
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              {deleting
                ? t("themeDetail.deleting")
                : confirmDelete
                  ? t("themeDetail.deleteConfirm")
                  : t("themeDetail.delete")}
            </Button>
          )}
          {deleteError && (
            <span role="alert" className={styles.loadMoreError}>
              {deleteError}
            </span>
          )}
          <Button
            type="button"
            variant="secondary"
            tone={liked ? "danger" : "neutral"}
            className={styles.modalActionBtn}
            onClick={() => interactive && onToggleLike(item.recipe.id)}
            disabled={!interactive}
            aria-pressed={liked}
          >
            <HeartIcon filled={liked} className={styles.actionIcon} />
            <span>{t("feed.like")}</span>
            <span className={styles.actionCount}>{displayLikes.toLocaleString(locale)}</span>
          </Button>
          {webview ? (
            <Button
              type="button"
              variant="primary"
              className={styles.modalActionBtn}
              aria-label={t("feed.applyAria", { theme: themeName })}
              onClick={() => {
                onApply(recipeParam, item.recipe.id);
                onInstall(item.recipe.id);
              }}
            >
              {t("feed.apply")}
            </Button>
          ) : (
            <Button
              href={studioHref}
              variant="primary"
              className={styles.modalActionBtn}
              aria-label={`${t("feed.remix")}: ${themeName}`}
              onClick={(event) => {
                if (navigateProductHref(event, studioHref)) onInstall(item.recipe.id);
              }}
            >
              <RemixIcon className={styles.actionIcon} />
              <span>{t("feed.remix")}</span>
            </Button>
          )}
        </footer>
      </div>
    </div>
  );
}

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
    const syncLocale = () => {
      setLocale(loadLocale());
    };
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
    const pathname = typeof window !== "undefined" ? (window.location?.pathname ?? "/") : "/";
    const isThemesSubpath = /\/themes\/?$/i.test(pathname);
    const canonicalPath = route.locale
      ? `/${seo.slug}${isThemesSubpath ? "/themes" : ""}`
      : isThemesSubpath
        ? "/themes"
        : "/";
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
  const [sort, setSort] = useState<FeedSort>(() => initialSnapshot?.sort ?? "Popular");
  const [hueFilter, setHueFilter] = useState<HueFilterKey>(
    () => initialSnapshot?.hueFilter ?? "all",
  );
  const [queryInput, setQueryInput] = useState(() => initialSnapshot?.queryInput ?? "");
  const [query, setQuery] = useState(() => initialSnapshot?.query ?? "");
  const [localVisibleCount, setLocalVisibleCount] = useState(
    () => initialSnapshot?.localVisibleCount ?? LOCAL_PAGE_SIZE,
  );
  const [selectedItem, setSelectedItem] = useState<FeedItem | null>(null);
  const [handle, setHandle] = useState<string | null>(null);
  const [appearance, setAppearance] = useState<"dark" | "light">(
    () => initialSnapshot?.appearance ?? "dark",
  );
  const pendingScrollTopRef = useRef<number | null>(
    initialSnapshot && initialSnapshot.scrollTop > 0 ? initialSnapshot.scrollTop : null,
  );
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const { toggleLike, onInstall, likedOf, deltaOf, countOf, likeError } = useFeedLikes();

  const activeHueFilter = HUE_FILTERS.find((filter) => filter.key === hueFilter) ?? HUE_FILTERS[0];

  const feedFilters = useMemo<FeedFilters>(
    () => ({
      hueMin: activeHueFilter.hueMin,
      hueMax: activeHueFilter.hueMax,
      hueWrap: activeHueFilter.hueWrap,
      query,
    }),
    [activeHueFilter.hueMax, activeHueFilter.hueMin, activeHueFilter.hueWrap, query],
  );

  const monoOnly = Boolean(activeHueFilter.monoOnly);

  const localFilters = useMemo<SampleFilters>(
    () => ({
      ...feedFilters,
      monoOnly,
    }),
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
    let active = true;
    if (isGithubAuthEnabled() && isSignedIn()) {
      void fetchHandle().then((resolved) => {
        if (active) setHandle(resolved);
      });
    }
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
    if (!monoOnly && feedFilters.hueMin == null && feedFilters.hueMax == null) {
      return dbItems;
    }
    return dbItems.filter((item) => matchesFilters(item, localFilters));
  }, [dbItems, feedFilters.hueMax, feedFilters.hueMin, localFilters, monoOnly]);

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
      if (base === undefined) return deltaOf(id);
      return countOf(id, base) - base;
    },
    [countOf, deltaOf, likesById],
  );
  const totalItems = filteredDbItems ? (liveTotalCount ?? items.length) : items.length;
  const hasMore = filteredDbItems ? liveHasMore : visibleItems.length < items.length;
  const hasActiveFilters = query.length > 0 || hueFilter !== "all";
  const noResultsTitle = query
    ? t("feed.noResultsTitleWithQuery", { query })
    : hueFilter !== "all"
      ? t("feed.noResultsTitleWithFilter")
      : t("feed.noResultsTitle");
  const noResultsDescription = query
    ? t("feed.noResultsDescriptionWithQuery")
    : hueFilter !== "all"
      ? t("feed.noResultsDescriptionWithFilter")
      : t("feed.noResultsDescription");

  const loadMore = useCallback(() => {
    if (dbItems) {
      if (liveHasMore) void loadNext({ cancelRefetch: false });
    } else {
      setLocalVisibleCount((count) => Math.min(count + LOCAL_VISIBLE_STEP, items.length));
    }
  }, [dbItems, items.length, liveHasMore, loadNext]);

  useEffect(() => {
    // Only auto-paginate live network feeds; local catalog uses explicit instant Load more chunks.
    if (!dbItems || !hasMore || isLoadingMore || loadMoreError) return;
    const node = loadMoreRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadMore();
        }
      },
      { rootMargin: "720px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [dbItems, hasMore, isLoadingMore, loadMore, loadMoreError]);

  const feedLabel =
    loadState === "loading"
      ? showingStaleLive
        ? t("feed.status.loadingStale")
        : t("feed.status.loadingLocal", { count: localItems.length.toLocaleString(locale) })
      : loadState === "error"
        ? showingStaleAfterError
          ? t("feed.status.errorStale")
          : t("feed.status.errorLocal", { count: localItems.length.toLocaleString(locale) })
        : live
          ? t("feed.status.live")
          : t("feed.status.local", { count: localItems.length.toLocaleString(locale) });

  const studioHomeHref = buildStudioHref();
  const feedHref = buildFeedHref();
  const loadMoreLabel = isLoadingMore
    ? t("feed.loadingMore")
    : loadMoreError
      ? t("feed.retry")
      : t("feed.loadMoreCount", {
          shown: visibleItems.length.toLocaleString(locale),
          total: totalItems.toLocaleString(locale),
        });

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
                aria-label={
                  appearance === "dark" ? t("feed.switchToLightMode") : t("feed.switchToDarkMode")
                }
                aria-pressed={appearance === "light"}
                title={appearance === "dark" ? t("feed.lightMode") : t("feed.darkMode")}
                onClick={() => setAppearance((cur) => (cur === "dark" ? "light" : "dark"))}
              >
                {appearance === "dark" ? (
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
              onSortChange={(nextSort) => {
                if (nextSort !== sort) setLocalVisibleCount(LOCAL_PAGE_SIZE);
                setSort(nextSort);
              }}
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
              onHueFilterChange={(hue) => {
                if (hue !== hueFilter) setLocalVisibleCount(LOCAL_PAGE_SIZE);
                setHueFilter(hue);
              }}
              onQueryInputChange={setQueryInput}
              onQuerySubmit={(value) => {
                if (value !== query) setLocalVisibleCount(LOCAL_PAGE_SIZE);
                setQuery(value);
              }}
              onQueryClear={() => {
                if (query) setLocalVisibleCount(LOCAL_PAGE_SIZE);
                setQueryInput("");
                setQuery("");
              }}
            />
          </section>

          {loadState === "error" && (
            <div className={styles.feedStateBlock}>
              <ProductStatePanel
                tone="error"
                eyebrow={t("feed.liveErrorEyebrow")}
                title={
                  showingStaleAfterError ? t("feed.errorStaleTitle") : t("feed.errorLocalTitle")
                }
                description={
                  showingStaleAfterError
                    ? t("feed.errorStaleDescription")
                    : t("feed.errorLocalDescription")
                }
                action={{
                  label: t("feed.reload"),
                  onClick: () => void reload(),
                }}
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
              {hasMore && (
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
                    {loadMoreLabel}
                  </Button>
                </div>
              )}
            </>
          ) : loadState === "error" ? null : (
            <div role="status" aria-live="polite" aria-atomic="true">
              <ProductStatePanel
                tone="empty"
                eyebrow={t(hasActiveFilters ? "feed.noResultsEyebrow" : "feed.noThemesEyebrow")}
                title={hasActiveFilters ? noResultsTitle : t("feed.noThemesTitle")}
                description={
                  hasActiveFilters ? noResultsDescription : t("feed.noThemesDescription")
                }
                action={
                  hasMore
                    ? undefined
                    : webview
                      ? undefined
                      : { label: t("feed.openStudio"), href: buildStudioHref() }
                }
              />
              {hasMore && (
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
                    {isLoadingMore
                      ? t("feed.loadingMore")
                      : loadMoreError
                        ? t("feed.retry")
                        : t("feed.more")}
                  </Button>
                </div>
              )}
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
