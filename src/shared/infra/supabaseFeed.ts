import { clampRecipe, type ThemeRecipe } from "@/shared/domain/themeRecipe";
import { normalizeFeedSearchQuery } from "@/shared/domain/feedSearch";
import { fetchAndReadWithTimeout } from "./fetchAndReadWithTimeout";
import { getAccessToken, signOut } from "@/shared/infra/supabaseAuth";
import {
  isGithubAuthEnabled,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  supabaseConfigured,
} from "@/shared/infra/supabaseConfig";
import { getAnonymousClientSessionId } from "@/shared/infra/clientSession";
import {
  getAnonDeleteAccess,
  removeAnonDeleteToken,
  saveAnonDeleteToken,
} from "@/shared/infra/anonDeleteTokens";

import {
  beginPublication,
  finishPublication,
  UUID,
  type PublicationInput,
} from "./pendingPublications";
export { supabaseConfigured } from "@/shared/infra/supabaseConfig";

export interface ThemeRow {
  id: string;
  handle: string;
  name: string;
  recipe: ThemeRecipe;
  parent_id: string | null;
  install_count: number;
  like_count: number;
  created_at: string;
  rank_score?: number;
  total_count?: number;
}

const publicHeaders = () => ({
  apikey: SUPABASE_ANON_KEY ?? "",
  Authorization: `Bearer ${SUPABASE_ANON_KEY ?? ""}`,
  "Content-Type": "application/json",
});

// Use the signed-in user's JWT only for authenticated mutations. Public reads
// stay on the anon key so an expired local token cannot break feed/detail pages.
const authHeaders = (tokenOverride?: string | null) => {
  const token = tokenOverride ?? getAccessToken() ?? SUPABASE_ANON_KEY ?? "";
  return {
    apikey: SUPABASE_ANON_KEY ?? "",
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
};

export class LikeRateLimitError extends Error {
  readonly code = "rate_limited";

  constructor(message = "Like rate limit exceeded") {
    super(message);
    this.name = "LikeRateLimitError";
  }
}

export type PublishErrorCode =
  | "invalid_title"
  | "title_not_allowed"
  | "invalid_handle"
  | "handle_not_allowed"
  | "handle_reserved"
  | "rate_limited"
  | "publication_removed"
  | "publish_disabled"
  | "storage_unavailable"
  | "expired"
  | "unconfirmed"
  | "failed";

export class PublishApiError extends Error {
  readonly code: PublishErrorCode;

  constructor(code: PublishErrorCode, message?: string) {
    super(message ?? `Publish failed: ${code}`);
    this.name = "PublishApiError";
    this.code = code;
  }
}

export type PublishAnonResult = {
  theme: ThemeRow;
  deleteToken: string;
  /** Whether the delete token survived in browser storage (see anonDeleteTokens). */
  deleteTokenStorage: NonNullable<ReturnType<typeof saveAnonDeleteToken>>;
};

export type LikeMutationResult = {
  isLiked: boolean;
  likeCount: number;
};

export type FeedSort = "Trending" | "Recent" | "Popular";
type FeedMoodFilter = "all" | "safe" | "bold";

export type FeedFilters = {
  mood?: FeedMoodFilter;
  hueMin?: number | null;
  hueMax?: number | null;
  hueWrap?: boolean;
  query?: string;
};

export type FeedCursor = {
  rankScore: number;
  createdAt: string;
  id: string;
};

export type ThemeFeedPage = {
  items: ThemeRow[];
  nextCursor: FeedCursor | null;
  hasMore: boolean;
  totalCount: number | null;
};

export type FetchThemePageInput = {
  sort?: FeedSort;
  limit?: number;
  cursor?: FeedCursor | null;
  filters?: FeedFilters;
  signal?: AbortSignal;
};

const clampPageSize = (limit: number | undefined) =>
  Math.max(1, Math.min(Math.floor(limit ?? 30), 60));

const clampProfilePageSize = (limit: number | undefined) =>
  Math.max(1, Math.min(Math.floor(limit ?? 120), 120));

const finiteCount = (value: unknown) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : 0;
};

const cursorFromRow = (row: ThemeRow): FeedCursor => ({
  rankScore: Number(row.rank_score ?? 0),
  createdAt: row.created_at,
  id: row.id,
});

const normalizeThemeRow = (row: ThemeRow): ThemeRow => {
  const rawRecipe = row.recipe && typeof row.recipe === "object" ? row.recipe : {};
  return {
    ...row,
    install_count: finiteCount(row.install_count),
    like_count: finiteCount(row.like_count),
    recipe: clampRecipe({
      ...(rawRecipe as Partial<ThemeRecipe>),
      id: row.id,
      parentId: row.parent_id,
      name: row.name || (rawRecipe as Partial<ThemeRecipe>).name,
    }),
    rank_score: row.rank_score === undefined ? undefined : Number(row.rank_score),
    total_count: row.total_count === undefined ? undefined : Number(row.total_count),
  };
};

async function parseJsonArray<T>(res: Response, context: string): Promise<T[]> {
  const data: unknown = await res.json();
  if (!Array.isArray(data)) {
    throw new Error(`Supabase ${context} returned invalid payload`);
  }
  return data as T[];
}

export async function fetchThemePage({
  sort = "Recent",
  limit,
  cursor = null,
  filters = {},
  signal,
}: FetchThemePageInput = {}): Promise<ThemeFeedPage> {
  if (!supabaseConfigured) return { items: [], nextCursor: null, hasMore: false, totalCount: null };
  const pageSize = clampPageSize(limit);
  const normalizedQuery = normalizeFeedSearchQuery(filters.query);
  const hasActiveFilters = Boolean(
    (filters.mood && filters.mood !== "all") ||
    (filters.hueMin !== null && filters.hueMin !== undefined) ||
    (filters.hueMax !== null && filters.hueMax !== undefined) ||
    normalizedQuery,
  );
  return fetchAndReadWithTimeout(
    `${SUPABASE_URL}/rest/v1/rpc/feed_ranked`,
    {
      method: "POST",
      signal,
      headers: publicHeaders(),
      body: JSON.stringify({
        feed_sort: sort,
        result_limit: pageSize + 1,
        cursor_score: cursor?.rankScore ?? null,
        cursor_created_at: cursor?.createdAt ?? null,
        cursor_id: cursor?.id ?? null,
        mood_filter: filters.mood && filters.mood !== "all" ? filters.mood : null,
        hue_min: filters.hueMin ?? null,
        hue_max: filters.hueMax ?? null,
        hue_wrap: filters.hueWrap ?? false,
        search_query: normalizedQuery || null,
      }),
    },
    async (rankedRes) => {
      if (rankedRes.ok) {
        const rows = (await parseJsonArray<ThemeRow>(rankedRes, "feed_ranked")).map(
          normalizeThemeRow,
        );
        const items = rows.slice(0, pageSize);
        const totalCount = rows[0]?.total_count;
        return {
          items,
          nextCursor:
            rows.length > pageSize && items.length > 0
              ? cursorFromRow(items[items.length - 1])
              : null,
          hasMore: rows.length > pageSize,
          totalCount: Number.isFinite(totalCount) ? Number(totalCount) : null,
        };
      }

      const scope = cursor
        ? "cursor page"
        : hasActiveFilters
          ? "filtered first page"
          : "first page";
      throw new Error(`Supabase feed_ranked ${scope} failed: ${rankedRes.status}`);
    },
  );
}

/** Read shared themes. Returns [] when not configured so callers can fall back. */
export async function fetchThemes(sort: FeedSort = "Recent"): Promise<ThemeRow[]> {
  return (await fetchThemePage({ sort, limit: 60 })).items;
}

/** Fetch a single published theme by id (theme detail page). */
export async function fetchThemeById(id: string): Promise<ThemeRow | null> {
  if (!supabaseConfigured) return null;
  return fetchAndReadWithTimeout(
    `${SUPABASE_URL}/rest/v1/rpc/theme_detail`,
    {
      method: "POST",
      headers: publicHeaders(),
      body: JSON.stringify({ theme: id }),
    },
    async (res) => {
      if (!res.ok) throw new Error(`Supabase theme_detail failed: ${res.status}`);
      const rows = (await parseJsonArray<ThemeRow>(res, "theme_detail")).map(normalizeThemeRow);
      return rows[0] ?? null;
    },
  );
}

/** Fetch every theme published under a handle (profile page). */
export async function fetchThemesByHandle(handle: string, limit = 120): Promise<ThemeRow[]> {
  if (!supabaseConfigured) return [];
  const pageSize = clampProfilePageSize(limit);
  return fetchAndReadWithTimeout(
    `${SUPABASE_URL}/rest/v1/rpc/themes_by_handle`,
    {
      method: "POST",
      headers: publicHeaders(),
      body: JSON.stringify({ profile_handle: handle, result_limit: pageSize }),
    },
    async (res) => {
      if (!res.ok) throw new Error(`Supabase themes_by_handle failed: ${res.status}`);
      return (await parseJsonArray<ThemeRow>(res, "themes_by_handle")).map(normalizeThemeRow);
    },
  );
}

async function authenticatedRows<T>(path: string, context: string, body?: object): Promise<T[]> {
  return fetchAndReadWithTimeout(
    `${SUPABASE_URL}/rest/v1/${path}`,
    { headers: authHeaders(), method: body ? "POST" : "GET", body: JSON.stringify(body) },
    async (res) => {
      if (!res.ok) {
        if (res.status === 401 && getAccessToken()) signOut();
        throw new Error(`Supabase ${context} failed: ${res.status}`);
      }
      return parseJsonArray<T>(res, context);
    },
  );
}

/** Publish a recipe. Returns the inserted row. */
export async function publishTheme(input: {
  handle: string;
  name: string;
  recipe: ThemeRecipe;
  parentId?: string | null;
}): Promise<ThemeRow> {
  if (!supabaseConfigured) {
    throw new Error("Supabase is not configured");
  }
  const rows = await authenticatedRows<ThemeRow>("rpc/publish_theme", "publish", {
    theme_name: input.name,
    theme_recipe: clampRecipe(input.recipe),
    parent: input.parentId ?? null,
  });
  if (!rows[0]) {
    throw new Error("Supabase publish returned no row");
  }
  return normalizeThemeRow(rows[0]);
}

const asRecord = (data: unknown) =>
  data && typeof data === "object" && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : null;

// Decode only. Never finish an intent, discard a key or start a fallback
// request from a response that arrives after its deadline.
function postAction(
  url: string,
  body: object,
  headers: Record<string, string> = { "Content-Type": "application/json" },
) {
  return fetchAndReadWithTimeout(
    url,
    { method: "POST", headers, body: JSON.stringify(body) },
    async (res) => {
      const data: unknown = res.status === 204 ? null : await res.json?.().catch(() => null);
      return { res, data };
    },
  );
}

/** Publish a recipe anonymously via /api/publish (v1 zero-account flow). */
export async function publishThemeAnon(input: PublicationInput): Promise<PublishAnonResult> {
  if (!supabaseConfigured) {
    throw new PublishApiError("failed", "Supabase is not configured");
  }
  const intent = await beginPublication(input).catch(() => {
    throw new PublishApiError("storage_unavailable");
  });
  if (!intent) throw new PublishApiError("expired");
  const { res, data } = await postAction("/api/publish", {
    ...intent.data,
    requestId: intent.requestId,
  }).catch(() => {
    throw new PublishApiError("unconfirmed", "Network error during publish");
  });
  const payload = asRecord(data);

  if (!res.ok) {
    const errCode = typeof payload?.error === "string" ? payload.error : "";
    // A validation rejection ends the attempt. A transient failure must keep the
    // shared recovery ID; a deleted publication still belongs to the old form.
    if (res.status === 410) await finishPublication(intent);
    else if (res.status === 409 || res.status === 422 || errCode === "invalid_payload") {
      await finishPublication(intent);
      input.intent?.delete(intent.key);
    }
    if (errCode === "publication_removed") throw new PublishApiError("publication_removed");
    if (errCode === "title_not_allowed") throw new PublishApiError("title_not_allowed");
    if (errCode === "invalid_title") throw new PublishApiError("invalid_title");
    if (errCode === "invalid_handle") throw new PublishApiError("invalid_handle");
    if (errCode === "handle_not_allowed") throw new PublishApiError("handle_not_allowed");
    if (res.status === 409 || errCode === "handle_reserved") {
      throw new PublishApiError("handle_reserved");
    }
    if (res.status === 429 || errCode === "rate_limited") {
      throw new PublishApiError("rate_limited");
    }
    if (errCode === "publish_disabled") throw new PublishApiError("publish_disabled");
    throw new PublishApiError(
      res.status >= 500 ? "unconfirmed" : "failed",
      `Publish failed: ${res.status}`,
    );
  }

  const rawTheme = payload?.theme as ThemeRow | undefined;
  const deleteToken = typeof payload?.deleteToken === "string" ? payload.deleteToken : "";
  if (!rawTheme || typeof rawTheme.id !== "string" || !UUID.test(rawTheme.id)) {
    throw new PublishApiError("unconfirmed", "Invalid publish response");
  }

  const theme = normalizeThemeRow(rawTheme);
  const deleteTokenStorage = saveAnonDeleteToken(theme.id, deleteToken, intent);
  if (!deleteTokenStorage) throw new PublishApiError("unconfirmed", "Invalid publish response");
  if (deleteTokenStorage === "local") await finishPublication(intent);
  return { theme, deleteToken, deleteTokenStorage };
}

/** Delete an anonymously published theme using the browser-stored delete token. */
export async function deleteThemeAnon(
  themeId: string,
  deleteToken: string,
): Promise<"deleted" | "not_found"> {
  const { res, data } = await postAction("/api/theme-delete", { themeId, deleteToken });
  // An HTML/proxy reply is not confirmation, even with a 200 status.
  if (res.ok || res.status === 404) {
    const payload = asRecord(data);
    if (res.ok ? payload?.deleted === true : payload?.error === "not_found") {
      await finishPublication(getAnonDeleteAccess(themeId)?.pending);
      removeAnonDeleteToken(themeId);
      return res.ok ? "deleted" : "not_found";
    }
  }
  if (res.status === 429) {
    throw new PublishApiError("rate_limited", "Delete rate limit exceeded");
  }
  throw new Error(`Theme delete failed: ${res.status}`);
}

/** Theme ids the signed-in user has liked (RLS returns only their own rows). */
export async function fetchMyLikedThemeIds(): Promise<string[]> {
  if (!supabaseConfigured || !isGithubAuthEnabled() || !getAccessToken()) return [];
  const rows = await authenticatedRows<{ theme_id?: unknown }>(
    "theme_likes?select=theme_id",
    "likes fetch",
  );
  return rows.map((r) => (typeof r?.theme_id === "string" ? r.theme_id : "")).filter(Boolean);
}

/** Retry anonymously only after an explicit 401, never on an uncertain result. */
async function toggleThemeLike(
  themeId: string,
  liked: boolean,
): Promise<LikeMutationResult | undefined> {
  if (!supabaseConfigured) return undefined;
  const token = isGithubAuthEnabled() ? getAccessToken() : null;
  let signedIn = token
    ? await postAction(
        `${SUPABASE_URL}/rest/v1/rpc/toggle_theme_like`,
        { target_theme_id: themeId, liked },
        authHeaders(token),
      )
    : null;
  if (signedIn?.res.status === 401) {
    signOut();
    signedIn = null;
  }
  const { res, data } = signedIn ?? (await postAction("/api/like", { themeId, liked }));
  const row = asRecord(Array.isArray(data) ? data[0] : data);
  if (!res.ok) {
    if (
      res.status === 429 ||
      row?.code === "42901" ||
      row?.error === "rate_limited" ||
      (typeof row?.message === "string" && /rate limit exceeded/i.test(row.message))
    ) {
      throw new LikeRateLimitError();
    }
    throw new Error(
      `${signedIn ? "Supabase" : "Anonymous"} ${liked ? "like" : "unlike"} failed: ${res.status}`,
    );
  }

  if (!row) return undefined;
  const count = row.likeCount ?? row.like_count;
  if (typeof count !== "number" && typeof count !== "string") return undefined;
  const likeCount = Number(count);
  if (!Number.isFinite(likeCount) || likeCount < 0) return undefined;
  const isLiked =
    [row.isLiked, row.is_liked, row.liked].find((value) => typeof value === "boolean") ?? liked;
  return { isLiked, likeCount };
}

export async function likeTheme(themeId: string): Promise<LikeMutationResult | undefined> {
  return toggleThemeLike(themeId, true);
}

/** Remove the current actor's like through the bounded RPC. */
export async function unlikeTheme(themeId: string): Promise<LikeMutationResult | undefined> {
  return toggleThemeLike(themeId, false);
}

/** Atomically bump install_count (anonymous, fire-and-forget). */
export async function incrementInstall(themeId: string): Promise<void> {
  if (!supabaseConfigured) return;
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/rpc/increment_install`, {
      method: "POST",
      headers: publicHeaders(),
      body: JSON.stringify({ theme: themeId, session_id: getAnonymousClientSessionId() }),
    });
  } catch {
    /* fire-and-forget: never surface install telemetry failures to UI */
  }
}
