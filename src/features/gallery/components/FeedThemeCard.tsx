import { memo, useMemo } from "react";
import { encodeRecipeParam, recipeToPalette } from "@/shared/domain/themeRecipe";
import { Button, PreviewFrame, ThemeCard as ProductThemeCard } from "@/shared/ui";
import type { FeedItem } from "@/features/gallery/feedSamples";
import type { Locale } from "@/shared/model/i18n";
import {
  buildProfileHref,
  buildStudioHref,
  navigateProductHref,
} from "@/shared/infra/productRoute";
import {
  defaultProductTranslator,
  type ProductTranslator,
} from "@/features/gallery/components/feedProductText";
import { resolveCodeSpecimen } from "@/features/gallery/components/feedCodeSpecimens";
import { FeedLikeButton } from "@/features/gallery/components/FeedLikeButton";
import styles from "./FeedThemeCard.module.css";

export type FeedThemeCardProps = {
  item: FeedItem;
  liked: boolean;
  displayLikes: number;
  interactive: boolean;
  onToggleLike: (id?: string) => void;
  onInstall: (id?: string) => void;
  // In the VS Code webview, cards apply through the bridge instead of
  // navigating (which would break the webview's routing).
  webview?: boolean;
  onApply?: (recipeParam: string, id?: string) => boolean | void;
  onOpenDetail?: (item: FeedItem) => void;
  specimenIndex?: number;
  t?: ProductTranslator;
  locale?: Locale;
};

export const FeedThemeCard = memo(function FeedThemeCard({
  item,
  liked,
  displayLikes,
  interactive,
  onToggleLike,
  onInstall,
  webview = false,
  onApply,
  onOpenDetail,
  specimenIndex,
  t = defaultProductTranslator,
  locale = "en",
}: FeedThemeCardProps) {
  const p = useMemo(() => recipeToPalette(item.recipe), [item.recipe]);
  const paletteDots = useMemo(
    () => [p.keyword, p.function, p.string, p.number, p.error],
    [p.error, p.function, p.keyword, p.number, p.string],
  );
  const specimen = resolveCodeSpecimen(item, specimenIndex);
  const recipeParam = useMemo(() => encodeRecipeParam(item.recipe), [item.recipe]);
  const studioHref = buildStudioHref(recipeParam);
  const authorHref = buildProfileHref(item.handle);
  const themeName = item.recipe.name ?? t("feed.untitled");
  const isLightTheme = item.recipe.appearance === "light";
  const appearanceTag = t(isLightTheme ? "composer.appearanceLight" : "composer.appearanceDark");
  const previewLabel = t("feed.detail");
  const openStudioLabel = t("feed.openStudio");

  const hoverCapsule = (
    <div className={styles.hoverCapsule}>
      {!webview && onOpenDetail ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={styles.capsulePreviewBtn}
          aria-label={`${previewLabel}: ${themeName}`}
          onClick={(event) => {
            // WebKit doesn't focus a clicked button. Give the modal a real
            // return target even if the user had just typed in Search.
            event.currentTarget.focus({ preventScroll: true });
            onOpenDetail(item);
          }}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M1.75 8s2.25-4 6.25-4 6.25 4 6.25 4-2.25 4-6.25 4-6.25-4-6.25-4Z"
              stroke="currentColor"
              strokeWidth="1.35"
              strokeLinejoin="round"
            />
            <circle cx="8" cy="8" r="1.8" stroke="currentColor" strokeWidth="1.35" />
          </svg>
          <span>{previewLabel}</span>
        </Button>
      ) : null}
      {webview ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={styles.capsuleStudioBtn}
          aria-label={t("feed.applyAria", { theme: themeName })}
          onClick={() => {
            onApply?.(recipeParam, item.recipe.id);
            onInstall(item.recipe.id);
          }}
        >
          {t("feed.apply")}
        </Button>
      ) : (
        <Button
          href={studioHref}
          variant="ghost"
          size="sm"
          className={styles.capsuleStudioBtn}
          aria-label={`${openStudioLabel}: ${themeName}`}
          onClick={(event) => {
            if (navigateProductHref(event, studioHref)) onInstall(item.recipe.id);
          }}
        >
          <span>{openStudioLabel}</span>
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M5 11 11 5M6 5h5v5"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </Button>
      )}
    </div>
  );

  const preview = (
    <PreviewFrame
      palette={p}
      paletteDots={paletteDots}
      isLightTheme={isLightTheme}
      fileName={specimen.fileName}
      size="sm"
      overlay={hoverCapsule}
      aria-label={t("feed.codePreview", { theme: themeName })}
    >
      {specimen.render(p)}
    </PreviewFrame>
  );

  const likeControl = (
    <FeedLikeButton
      liked={liked}
      count={displayLikes}
      locale={locale}
      disabled={!interactive}
      onClick={() => onToggleLike(item.recipe.id)}
      likeLabel={t("feed.like")}
      unlikeLabel={t("feed.unlike")}
    />
  );

  return (
    <ProductThemeCard
      themeId={item.id ?? item.recipe.id}
      className={styles.themeCard}
      title={themeName}
      author={
        <div className={styles.authorMeta}>
          {item.handle === "community" ? (
            <span className={styles.cardAuthor}>{t("feed.communityAuthor")}</span>
          ) : webview ? (
            <span className={styles.cardAuthor}>@{item.handle}</span>
          ) : (
            <a
              className={styles.cardAuthor}
              href={authorHref}
              onClick={(event) => navigateProductHref(event, authorHref)}
            >
              @{item.handle}
            </a>
          )}
          <span className={styles.metaSep} aria-hidden="true">
            ·
          </span>
          <span className={styles.appearanceTag}>{appearanceTag}</span>
        </div>
      }
      preview={preview}
      likeControl={likeControl}
    />
  );
});
