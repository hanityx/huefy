import { applyEncodedRecipeToVsCodeHost } from "@/shared/infra/vscodeLiveApplyHost";
import type { FeedItem } from "@/features/gallery/feedSamples";
import type { Locale } from "@/shared/model/i18n";
import { FeedThemeCard } from "@/features/gallery/components/FeedThemeCard";
import type { ProductTranslator } from "@/features/gallery/components/feedProductText";
import styles from "./FeedThemeGrid.module.css";

export function FeedSkeletonGrid({ t }: { t: ProductTranslator }) {
  return (
    <section aria-label={t("feed.loadingAria")} className={styles.grid}>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className={styles.skeletonCard} />
      ))}
    </section>
  );
}

export type FeedThemeGridProps = {
  visibleItems: FeedItem[];
  totalItems: number;
  webview?: boolean;
  canInteract: (id?: string) => boolean;
  likedOf: (id?: string) => boolean;
  deltaOf: (id?: string) => number;
  onToggleLike: (id?: string) => void;
  onInstall: (id?: string) => void;
  onOpenDetail: (item: FeedItem) => void;
  t: ProductTranslator;
  locale: Locale;
};

export function FeedThemeGrid({
  visibleItems,
  totalItems,
  webview = false,
  canInteract,
  likedOf,
  deltaOf,
  onToggleLike,
  onInstall,
  onOpenDetail,
  t,
  locale,
}: FeedThemeGridProps) {
  return (
    <>
      <div aria-live="polite" className={styles.srOnly}>
        <span>{t("feed.themesCount", { count: totalItems.toLocaleString(locale) })}</span>{" "}
        <span>{t("feed.shownCount", { count: visibleItems.length.toLocaleString(locale) })}</span>
      </div>
      <section className={`${styles.grid} ${webview ? styles.gridWebview : ""}`}>
        {visibleItems.map((item, index) => {
          const id = item.recipe.id;
          return (
            <FeedThemeCard
              key={item.id ?? id ?? item.recipe.name}
              item={item}
              specimenIndex={index}
              interactive={canInteract(id)}
              liked={likedOf(id)}
              displayLikes={item.likes + deltaOf(id)}
              onToggleLike={onToggleLike}
              onInstall={onInstall}
              webview={webview}
              onApply={(recipeParam) => applyEncodedRecipeToVsCodeHost(recipeParam)}
              onOpenDetail={onOpenDetail}
              t={t}
              locale={locale}
            />
          );
        })}
      </section>
    </>
  );
}
