import type { FeedSort } from "@/shared/infra/supabaseFeed";
import type { MessageKey } from "@/shared/model/i18n";

export const FEED_SORTS: FeedSort[] = ["Popular", "Recent"];

export const sortLabelKey = (sort: FeedSort): MessageKey =>
  sort === "Trending"
    ? "feed.sort.trending"
    : sort === "Recent"
      ? "feed.sort.recent"
      : "feed.sort.popular";
