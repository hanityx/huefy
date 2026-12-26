import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { encodeRecipeParam, recipeToPalette, type ThemeRecipe } from "@/shared/domain/themeRecipe";
import {
  deleteThemeAnon,
  fetchThemeById,
  supabaseConfigured,
  type ThemeRow,
} from "@/shared/infra/supabaseFeed";
import {
  getAnonDeleteAccess,
  getAnonDeleteToken,
  saveAnonDeleteToken,
  parseDeleteBackup,
} from "@/shared/infra/anonDeleteTokens";
import { finishPublication, type PublicationRef } from "@/shared/infra/pendingPublications";
import { downloadContent } from "@/shared/infra/downloadContent";
import { findCatalogThemeById } from "@/features/gallery/feedSamples";
import { useFeedLikes } from "@/features/gallery/useFeedLikes";
import { applyPageMeta } from "@/features/gallery/pageMeta";
import { reflectDeletedTheme, themeQueryKey } from "@/features/gallery/serverStateQueryClient";
import { EnsureServerStateProvider } from "@/features/gallery/serverStateQueries";
import { Button, FileField, PreviewFrame, PreviewToken } from "@/shared/ui";
import { HeartIcon, RemixIcon } from "@/features/gallery/components/FeedActionIcons";
import { ProductStatePanel } from "@/features/gallery/ProductStatePanel";
import { buildCatalogThemeShareUrl, buildThemeDetailUrl } from "@/features/gallery/themeShareUrl";
import { loadLocale } from "@/shared/infra/storage";
import { translate, type Locale, type MessageKey } from "@/shared/model/i18n";
import { DEFAULT_SITE_URL, getSeoLocaleMeta } from "@/shared/model/seoMeta";
import {
  buildFeedHref,
  buildProfileHref,
  buildStudioHref,
  buildThemeHref,
  navigateProductHref,
  PRODUCT_ROUTE_CHANGE_EVENT,
  readProductRoute,
} from "@/shared/infra/productRoute";
import pageStyles from "./ProductPage.module.css";

const Tk = ({ c, b, children }: { c: string; b?: boolean; children: ReactNode }) => (
  <PreviewToken color={c} weight={b ? 600 : 400}>
    {children}
  </PreviewToken>
);

function Preview({ recipe, label }: { recipe: ThemeRecipe; label: string }) {
  const p = useMemo(() => recipeToPalette(recipe), [recipe]);
  return (
    <PreviewFrame
      palette={p}
      paletteDots={[p.keyword, p.function, p.string, p.number, p.error]}
      isLightTheme={recipe.appearance === "light"}
      fileName={`${recipe.name ?? "theme"}.ts`}
      size="lg"
      aria-label={label}
    >
      <Tk c={p.comment}>{`// ${recipe.name ?? "theme"} — hue ${recipe.hue}, ${recipe.mood}`}</Tk>
      {"\n"}
      <Tk c={p.keyword}>export</Tk> <Tk c={p.keyword}>const</Tk> <Tk c={p.variable}>palette</Tk>{" "}
      <Tk c={p.operator}>=</Tk> {"{"}
      {"\n"}
      {"  "}
      <Tk c={p.property}>hue</Tk>
      <Tk c={p.operator}>:</Tk> <Tk c={p.number}>{recipe.hue}</Tk>
      <Tk c={p.foreground}>,</Tk>
      {"\n"}
      {"  "}
      <Tk c={p.property}>mood</Tk>
      <Tk c={p.operator}>:</Tk> <Tk c={p.string}>"{recipe.mood}"</Tk>
      <Tk c={p.foreground}>,</Tk>
      {"\n"}
      {"  "}
      <Tk c={p.property}>seed</Tk>
      <Tk c={p.operator}>:</Tk> <Tk c={p.number}>{recipe.seed}</Tk>
      <Tk c={p.foreground}>,</Tk>
      {"\n"}
      {"}"}
      <Tk c={p.foreground}>;</Tk>
      {"\n"}
      <Tk c={p.function}>render</Tk>
      <Tk c={p.foreground}>(</Tk>
      <Tk c={p.variable}>palette</Tk>
      <Tk c={p.foreground}>)</Tk>
      <Tk c={p.foreground}>;</Tk>
    </PreviewFrame>
  );
}

export function ThemeDetail() {
  return (
    <EnsureServerStateProvider>
      <ThemeDetailContent />
    </EnsureServerStateProvider>
  );
}

function ThemeDetailContent() {
  const queryClient = useQueryClient();
  const [locale] = useState<Locale>(() => loadLocale());
  const t = useMemo(
    () => (key: MessageKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale],
  );
  const route = readProductRoute();
  const id = route.variant === "theme" ? (route.themeId ?? "") : "";
  const localCatalogRow = useMemo<ThemeRow | null>(() => {
    if (!id) return null;
    const item = findCatalogThemeById(id);
    if (!item) return null;
    return {
      id: item.id,
      handle: item.handle,
      name: item.recipe.name ?? item.id,
      recipe: item.recipe,
      parent_id: null,
      install_count: item.installs,
      like_count: item.likes,
      created_at: "",
    };
  }, [id]);
  const canFetch = supabaseConfigured && Boolean(id) && !localCatalogRow;
  const [reloadKey, setReloadKey] = useState(0);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [keyStatus, setKeyStatus] = useState<MessageKey | null>(null);
  const { toggleLike, onInstall, likedOf, countOf, likeError } = useFeedLikes();
  const formatCount = (count: number) => count.toLocaleString(locale);
  const feedHref = buildFeedHref();
  const themeQuery = useQuery<ThemeRow | null>({
    queryKey: [...themeQueryKey(id), reloadKey] as const,
    queryFn: () => fetchThemeById(id),
    enabled: canFetch,
    staleTime: 120_000,
  });
  const row = themeQuery.data ?? localCatalogRow;
  const isLiveRow = Boolean(supabaseConfigured && themeQuery.data);
  const isPausedOffline = canFetch && themeQuery.isPending && themeQuery.fetchStatus === "paused";
  const status: "loading" | "ready" | "missing" | "error" = !id
    ? "missing"
    : localCatalogRow
      ? "ready"
      : !supabaseConfigured
        ? "missing"
        : isPausedOffline || themeQuery.isError
          ? "error"
          : themeQuery.isPending
            ? "loading"
            : row
              ? "ready"
              : "missing";

  useEffect(() => {
    if (!row) return;
    const seo = getSeoLocaleMeta(locale);
    const themeName = row.recipe.name ?? t("themeDetail.defaultThemeName");
    applyPageMeta({
      title: `${themeName} · @${row.handle} — Huefy`,
      description: t("themeDetail.metaDescription", {
        handle: row.handle,
        name: themeName,
        hue: row.recipe.hue,
        mood: row.recipe.mood,
      }),
      canonicalUrl: `${DEFAULT_SITE_URL}/theme/${encodeURIComponent(row.id)}`,
      ogImage: `${DEFAULT_SITE_URL}${seo.ogImage}`,
      ogLocale: seo.ogLocale,
    });
  }, [locale, row, t]);

  if (status !== "ready" || !row) {
    const state =
      status === "loading"
        ? {
            tone: "loading" as const,
            eyebrow: t("themeDetail.loadingEyebrow"),
            title: t("themeDetail.loadingTitle"),
            description: t("themeDetail.loadingDescription"),
          }
        : status === "error"
          ? {
              tone: "error" as const,
              eyebrow: t("themeDetail.errorEyebrow"),
              title: t("themeDetail.errorTitle"),
              description: t("themeDetail.errorDescription"),
            }
          : {
              tone: "empty" as const,
              eyebrow: t("themeDetail.missingEyebrow"),
              title: t("themeDetail.missingTitle"),
              description: t("themeDetail.missingDescription"),
            };

    return (
      <div className={pageStyles.page}>
        <div className={pageStyles.shellNarrow}>
          <a
            href={feedHref}
            className={pageStyles.backLink}
            onClick={(event) => navigateProductHref(event, feedHref)}
          >
            ← {t("themeDetail.backToFeed")}
          </a>
          <div className={pageStyles.stateBlock}>
            <ProductStatePanel
              tone={state.tone}
              eyebrow={state.eyebrow}
              title={state.title}
              description={state.description}
              action={
                status === "error"
                  ? {
                      label: t("feed.reload"),
                      onClick: () => {
                        setReloadKey((v) => v + 1);
                      },
                    }
                  : status === "missing"
                    ? { label: t("themeDetail.backAction"), href: buildFeedHref() }
                    : undefined
              }
            />
          </div>
        </div>
      </div>
    );
  }

  const access = isLiveRow ? getAnonDeleteAccess(row.id) : null;
  const saveKey = async (token: string, pending?: PublicationRef) => {
    const saved = saveAnonDeleteToken(row.id, token, pending);
    if (saved === "local") await finishPublication(pending);
    setKeyStatus(saved === "local" ? "publish.keySaved" : "publish.saveFailed");
  };
  const restoreKey = async (file: File) => {
    const text = file.size <= 2048 ? await file.text().catch(() => "") : "";
    const backup = parseDeleteBackup(text, row.id, window.location.origin);
    if (!backup || getAnonDeleteToken(row.id)) {
      setKeyStatus("publish.invalidBackup");
      return;
    }
    await saveKey(backup.token, backup.pending);
  };
  const recipe: ThemeRecipe = isLiveRow ? { ...row.recipe, id: row.id } : row.recipe;
  const title = recipe.name ?? t("feed.untitled");
  const recipeParam = encodeRecipeParam(recipe);
  const studioHref = buildStudioHref(recipeParam);
  const authorHref = buildProfileHref(row.handle);
  const parentHref = row.parent_id ? buildThemeHref(row.parent_id) : null;
  const liked = isLiveRow ? likedOf(row.id) : false;
  const likes = isLiveRow ? countOf(row.id, row.like_count) : row.like_count;
  const shareUrl = isLiveRow
    ? buildThemeDetailUrl(window.location.href, row.id)
    : buildCatalogThemeShareUrl(window.location.href, row.id);
  const copyShareUrl = () => {
    const write = navigator.clipboard?.writeText?.(shareUrl);
    if (!write) {
      setShareStatus(t("themeDetail.copyFailed"));
      return;
    }
    write
      .then(() => {
        setShareStatus(t("themeDetail.copySuccess"));
      })
      .catch(() => setShareStatus(t("themeDetail.copyFailed")));
  };

  return (
    <div className={pageStyles.page}>
      <div className={pageStyles.shell}>
        <a
          href={feedHref}
          className={pageStyles.backLink}
          onClick={(event) => navigateProductHref(event, feedHref)}
        >
          ← {t("themeDetail.backToFeed")}
        </a>
        <div className={pageStyles.detailGrid}>
          <Preview recipe={recipe} label={t("feed.codePreview", { theme: title })} />
          <div className={pageStyles.detailAside}>
            <h1 className={pageStyles.title}>{title}</h1>
            {row.handle === "community" ? (
              <span className={pageStyles.authorLink}>{t("feed.communityAuthor")}</span>
            ) : (
              <a
                href={authorHref}
                className={pageStyles.authorLink}
                onClick={(event) => navigateProductHref(event, authorHref)}
              >
                @{row.handle}
              </a>
            )}
            <div className={pageStyles.metaRow}>
              <Button
                variant="ghost"
                size="sm"
                disabled={!isLiveRow}
                onClick={() => isLiveRow && toggleLike(row.id)}
                aria-pressed={liked}
                className={pageStyles.likeButton}
                data-liked={liked ? "true" : undefined}
              >
                <HeartIcon filled={liked} />
                <span>{t("feed.like")}</span>
                <span>{formatCount(likes)}</span>
              </Button>
              <span>
                {t("themeDetail.installCount", { count: `↓ ${formatCount(row.install_count)}` })}
              </span>
            </div>
            {row.parent_id && (
              <a
                href={parentHref ?? undefined}
                className={pageStyles.lineageLink}
                onClick={(event) => parentHref && navigateProductHref(event, parentHref)}
              >
                ⑂ {t("themeDetail.remixedFrom")}
              </a>
            )}
            <div className={pageStyles.actionRow}>
              <Button
                href={studioHref}
                variant="primary"
                onClick={(event) => {
                  if (navigateProductHref(event, studioHref) && isLiveRow) onInstall(row.id);
                }}
              >
                <RemixIcon />
                <span>{t("feed.remix")}</span>
              </Button>
              <Button type="button" variant="secondary" tone="accent" onClick={copyShareUrl}>
                {t("themeDetail.shareLink")}
              </Button>
              {access && (
                <Button
                  type="button"
                  variant="ghost"
                  tone="danger"
                  disabled={deleting}
                  onClick={() => {
                    if (deleting) return;
                    if (!confirmDelete) {
                      setConfirmDelete(true);
                      setDeleteError(null);
                      return;
                    }
                    const token = getAnonDeleteToken(row.id);
                    if (!token) {
                      setConfirmDelete(false);
                      return;
                    }
                    setDeleting(true);
                    setDeleteError(null);
                    void deleteThemeAnon(row.id, token)
                      .then(() => {
                        reflectDeletedTheme(queryClient, row.id, row.handle);
                        if (typeof window !== "undefined") {
                          window.history.pushState(null, "", feedHref);
                          window.dispatchEvent(new Event(PRODUCT_ROUTE_CHANGE_EVENT));
                        }
                      })
                      .catch(() => {
                        setDeleteError(t("themeDetail.deleteFailed"));
                        setConfirmDelete(false);
                      })
                      .finally(() => {
                        setDeleting(false);
                      });
                  }}
                >
                  {deleting
                    ? t("themeDetail.deleting")
                    : confirmDelete
                      ? t("themeDetail.deleteConfirm")
                      : t("themeDetail.delete")}
                </Button>
              )}
            </div>
            {deleteError && (
              <p role="alert" className={pageStyles.statusNote}>
                {deleteError}
              </p>
            )}
            {access && access.storage !== "local" && (
              <p role="alert" className={pageStyles.statusNote} data-testid="publish-notice">
                {t(
                  access.storage === "session"
                    ? "publish.deleteTokenNotSaved"
                    : "publish.memoryOnly",
                )}
              </p>
            )}
            {isLiveRow && (
              <div className={pageStyles.actionRow}>
                {access ? (
                  <>
                    {access.storage !== "local" && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void saveKey(access.token, access.pending)}
                      >
                        {t("publish.saveKey")}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        const backup = {
                          version: 1,
                          origin: window.location.origin,
                          id: row.id,
                          token: access.token,
                          requestId: access.pending?.requestId,
                        };
                        downloadContent(
                          "huefy-delete-" + row.id + ".json",
                          JSON.stringify(backup),
                          "application/json",
                        );
                      }}
                    >
                      {t("publish.backupKey")}
                    </Button>
                  </>
                ) : (
                  <details className={pageStyles.statusNote}>
                    <summary>{t("publish.restoreKey")}</summary>
                    <FileField
                      label={t("publish.restoreKey")}
                      hideLabel
                      accept=".json"
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = "";
                        if (file) void restoreKey(file);
                      }}
                    />
                  </details>
                )}
              </div>
            )}
            {keyStatus && (
              <p role="status" className={pageStyles.statusNote}>
                {t(keyStatus)}
              </p>
            )}
            {shareStatus && (
              <p role="status" className={pageStyles.statusNote}>
                {shareStatus}
              </p>
            )}
            {likeError && (
              <p
                role="status"
                aria-live="polite"
                className={pageStyles.statusNote}
                data-testid="feed-like-error"
              >
                {t(likeError === "rate_limited" ? "feed.likeRateLimited" : "feed.likeFailed")}
              </p>
            )}
            <p className={pageStyles.recipeNote}>
              {t("themeDetail.recipeNote", {
                recipe: `{ hue: ${recipe.hue}, mood: "${recipe.mood}", seed: ${recipe.seed} }`,
              })}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
