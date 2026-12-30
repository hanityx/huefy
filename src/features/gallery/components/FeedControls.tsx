import type { FeedSort } from "@/shared/infra/supabaseFeed";
import { Button } from "@/shared/ui";
import type { ProductTranslator } from "@/features/gallery/components/feedProductText";
import { FEED_SORTS, sortLabelKey } from "@/features/gallery/components/feedSorts";
import styles from "./FeedControls.module.css";

export type FeedControlsProps = {
  feedLabel: string;
  handle: string | null;
  sort: FeedSort;
  webview?: boolean;
  t: ProductTranslator;
  onSortChange: (sort: FeedSort) => void;
  onLogout: () => void;
};

export function FeedControls({
  feedLabel,
  handle,
  sort,
  webview = false,
  t,
  onSortChange,
  onLogout,
}: FeedControlsProps) {
  return (
    <div className={`${styles.controls} ${webview ? styles.controlsWebview : ""}`}>
      <span className={styles.srOnly} role="status">
        {feedLabel}
      </span>
      <div className={styles.sortGroup} role="group" aria-label={t("feed.sortAria")}>
        {FEED_SORTS.map((nextSort) => {
          const displayLabel = t(sortLabelKey(nextSort));
          const active = sort === nextSort;
          return (
            <Button
              type="button"
              key={nextSort}
              variant="ghost"
              size="sm"
              aria-pressed={active}
              className={`${styles.sortBtn} ${active ? styles.sortBtnActive : ""}`}
              onClick={() => onSortChange(nextSort)}
            >
              {displayLabel}
            </Button>
          );
        })}
      </div>
      {handle ? (
        <div className={styles.accountStatus} aria-label={t("feed.accountStatus")}>
          <span>{t("feed.signedInAs", { handle })}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={styles.logoutBtn}
            onClick={onLogout}
          >
            {t("feed.logout")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
