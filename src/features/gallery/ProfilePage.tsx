import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchThemesByHandle, supabaseConfigured } from "@/shared/infra/supabaseFeed";
import { ThemeDetailModal } from "@/features/gallery/FeedLanding";
import { FeedThemeCard } from "@/features/gallery/components";
import { findCatalogThemesByHandle, type FeedItem } from "@/features/gallery/feedSamples";
import { useFeedLikes } from "@/features/gallery/useFeedLikes";
import { applyPageMeta } from "@/features/gallery/pageMeta";
import { profileQueryKey, reflectDeletedTheme } from "@/features/gallery/serverStateQueryClient";
import { EnsureServerStateProvider } from "@/features/gallery/serverStateQueries";
import { ProductStatePanel } from "@/features/gallery/ProductStatePanel";
import { loadLocale } from "@/shared/infra/storage";
import { translate, type Locale, type MessageKey } from "@/shared/model/i18n";
import { DEFAULT_SITE_URL, getSeoLocaleMeta } from "@/shared/model/seoMeta";
import {
  buildFeedHref,
  navigateProductHref,
  PRODUCT_ROUTE_CHANGE_EVENT,
  readProductRoute,
} from "@/shared/infra/productRoute";
import pageStyles from "./ProductPage.module.css";

type ProfileLoadState = "loading" | "ready" | "empty" | "error";

export function ProfilePage() {
  return (
    <EnsureServerStateProvider>
      <ProfilePageContent />
    </EnsureServerStateProvider>
  );
}

function ProfilePageContent() {
  const queryClient = useQueryClient();
  const [locale, setLocale] = useState<Locale>(() => loadLocale());
  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncLocale = () => setLocale(loadLocale());
    window.addEventListener("popstate", syncLocale);
    window.addEventListener(PRODUCT_ROUTE_CHANGE_EVENT, syncLocale);
    return () => {
      window.removeEventListener("popstate", syncLocale);
      window.removeEventListener(PRODUCT_ROUTE_CHANGE_EVENT, syncLocale);
    };
  }, []);
  const t = useMemo(
    () => (key: MessageKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale],
  );
  const route = readProductRoute();
  const handle = route.variant === "profile" ? (route.handle ?? "") : "";
  const canFetch = supabaseConfigured && Boolean(handle);
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedItem, setSelectedItem] = useState<FeedItem | null>(null);
  const { toggleLike, onInstall, likedOf, countOf, likeError } = useFeedLikes();
  const formatCount = (count: number) => count.toLocaleString(locale);
  const feedHref = buildFeedHref();
  const profileQuery = useQuery({
    queryKey: [...profileQueryKey(handle), reloadKey] as const,
    queryFn: () => fetchThemesByHandle(handle),
    enabled: canFetch,
    staleTime: 180_000,
  });
  const localCatalogItems = useMemo<FeedItem[]>(
    () => (handle ? findCatalogThemesByHandle(handle) : []),
    [handle],
  );
  const liveItems = useMemo<FeedItem[] | null>(() => {
    if (!supabaseConfigured || !profileQuery.data) return null;
    return profileQuery.data.map((r) => ({
      recipe: { ...r.recipe, id: r.id },
      handle: r.handle,
      likes: r.like_count,
      installs: r.install_count,
    }));
  }, [profileQuery.data]);
  const isPausedOffline =
    canFetch && profileQuery.isPending && profileQuery.fetchStatus === "paused";
  const hasLiveError = supabaseConfigured && (profileQuery.isError || isPausedOffline);
  const items = useMemo<FeedItem[] | null>(() => {
    if (!handle) return [];
    if (!supabaseConfigured) return localCatalogItems;
    if (liveItems && liveItems.length > 0) return liveItems;
    if (localCatalogItems.length > 0) return localCatalogItems;
    return liveItems;
  }, [handle, liveItems, localCatalogItems]);
  const isShowingLocalFallback = Boolean(
    supabaseConfigured && (!liveItems || liveItems.length === 0) && localCatalogItems.length > 0,
  );
  const status: ProfileLoadState = !handle
    ? "empty"
    : !supabaseConfigured
      ? localCatalogItems.length > 0
        ? "ready"
        : "empty"
      : liveItems && liveItems.length > 0
        ? "ready"
        : localCatalogItems.length > 0
          ? "ready"
          : hasLiveError
            ? "error"
            : profileQuery.isPending
              ? "loading"
              : "empty";

  useEffect(() => {
    if (handle) {
      const seo = getSeoLocaleMeta(locale);
      applyPageMeta({
        title: `@${handle} — Huefy`,
        description: t("profile.metaDescription", { handle }),
        canonicalUrl: `${DEFAULT_SITE_URL}/profile/${encodeURIComponent(handle)}`,
        ogImage: `${DEFAULT_SITE_URL}${seo.ogImage}`,
        ogLocale: seo.ogLocale,
      });
    }
  }, [handle, locale, t]);

  const itemCount = items?.length ?? 0;

  return (
    <div className={pageStyles.page}>
      <div className={pageStyles.shell}>
        <a
          href={feedHref}
          className={pageStyles.backLink}
          onClick={(event) => navigateProductHref(event, feedHref)}
        >
          ← {t("profile.backToFeed")}
        </a>
        <header className={pageStyles.profileHeader}>
          <h1 className={pageStyles.profileTitle}>@{handle || "?"}</h1>
          {status !== "loading" && (
            <p className={pageStyles.profileSummary}>
              {status === "error"
                ? t("profile.errorInline")
                : t("profile.publishedCount", { count: formatCount(itemCount) })}
            </p>
          )}
        </header>

        {hasLiveError && isShowingLocalFallback && (
          <div className={pageStyles.stateBlock}>
            <ProductStatePanel
              tone="error"
              eyebrow={t("profile.errorEyebrow")}
              title={t("profile.errorTitle")}
              description={t("profile.errorDescription")}
              action={{
                label: t("feed.reload"),
                onClick: () => {
                  setReloadKey((v) => v + 1);
                },
              }}
            />
          </div>
        )}

        {status === "loading" ? (
          <ProductStatePanel
            tone="loading"
            eyebrow={t("profile.loadingEyebrow")}
            title={t("profile.loadingTitle")}
            description={t("profile.loadingDescription", { handle: handle || "?" })}
          />
        ) : status === "error" ? (
          <ProductStatePanel
            tone="error"
            eyebrow={t("profile.errorEyebrow")}
            title={t("profile.errorTitle")}
            description={t("profile.errorDescription")}
            action={{
              label: t("feed.reload"),
              onClick: () => {
                setReloadKey((v) => v + 1);
              },
            }}
          />
        ) : items && items.length > 0 ? (
          <section className={pageStyles.profileGrid}>
            {items.map((item, index) => {
              const id = item.recipe.id;
              const interactive = Boolean(supabaseConfigured && !isShowingLocalFallback && id);
              return (
                <FeedThemeCard
                  locale={locale}
                  key={item.id ?? id ?? item.recipe.name}
                  item={item}
                  specimenIndex={index}
                  interactive={interactive}
                  liked={likedOf(id)}
                  displayLikes={interactive ? countOf(id, item.likes) : item.likes}
                  onToggleLike={toggleLike}
                  onInstall={onInstall}
                  onOpenDetail={setSelectedItem}
                  t={t}
                />
              );
            })}
          </section>
        ) : (
          <ProductStatePanel
            tone="empty"
            eyebrow={t("profile.emptyEyebrow")}
            title={handle ? t("profile.emptyTitle") : t("profile.missingTitle")}
            description={handle ? t("profile.emptyDescription") : t("profile.missingDescription")}
            action={{ label: t("profile.backAction"), href: buildFeedHref() }}
          />
        )}
        {selectedItem && (
          <ThemeDetailModal
            locale={locale}
            item={selectedItem}
            interactive={Boolean(
              supabaseConfigured && !isShowingLocalFallback && selectedItem.recipe.id,
            )}
            liked={likedOf(selectedItem.recipe.id)}
            displayLikes={
              supabaseConfigured && !isShowingLocalFallback
                ? countOf(selectedItem.recipe.id, selectedItem.likes)
                : selectedItem.likes
            }
            webview={false}
            onClose={() => setSelectedItem(null)}
            onToggleLike={toggleLike}
            onInstall={onInstall}
            onApply={() => false}
            onDeleted={(id) => reflectDeletedTheme(queryClient, id, selectedItem.handle)}
            t={t}
          />
        )}
        {likeError && (
          <div
            className={pageStyles.likeToast}
            role="status"
            aria-live="polite"
            data-testid="feed-like-error"
          >
            {t(likeError === "rate_limited" ? "feed.likeRateLimited" : "feed.likeFailed")}
          </div>
        )}
      </div>
    </div>
  );
}
