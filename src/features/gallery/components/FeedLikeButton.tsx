import { Button } from "@/shared/ui";
import type { Locale } from "@/shared/model/i18n";
import { HeartIcon } from "@/features/gallery/components/FeedActionIcons";
import styles from "./FeedLikeButton.module.css";

export type FeedLikeButtonProps = {
  liked: boolean;
  count: number;
  locale: Locale;
  disabled?: boolean;
  onClick: () => void;
  likeLabel: string;
  unlikeLabel: string;
};

export function FeedLikeButton({
  liked,
  count,
  locale,
  disabled = false,
  onClick,
  likeLabel,
  unlikeLabel,
}: FeedLikeButtonProps) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className={styles.button}
      data-liked={liked ? "true" : undefined}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={liked}
      aria-label={liked ? unlikeLabel : likeLabel}
    >
      <HeartIcon filled={liked} className={styles.heartIcon} />
      {count > 0 ? <span className={styles.count}>{count.toLocaleString(locale)}</span> : null}
    </Button>
  );
}
