import { clampRecipe, type ThemeRecipe } from "@/shared/domain/themeRecipe";
import { normalizeFeedSearchQuery } from "@/shared/domain/feedSearch";
import { getAccessToken, signOut } from "@/shared/infra/supabaseAuth";
import {
  isGithubAuthEnabled,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  supabaseConfigured,
} from "@/shared/infra/supabaseConfig";
import { getAnonymousClientSessionId } from "@/shared/infra/clientSession";
import {
  probeAnonDeleteTokenStorage,
  removeAnonDeleteToken,
  saveAnonDeleteToken,
  type SaveAnonDeleteTokenResult,
} from "@/shared/infra/anonDeleteTokens";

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
  deleteTokenStorage: SaveAnonDeleteTokenResult;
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

const LIVE_FETCH_TIMEOUT_MS = 10_000;

/**
 * Bound the ENTIRE HTTP read lifecycle — both connection/headers AND response body
 * consumption/parsing — under a single AbortController deadline so stalled bodies
 * cannot hang detail/profile/feed reads indefinitely.
 */
const fetchAndReadWithTimeout = async <T>(
  input: string,
  init: RequestInit,
  consumeResponse: (res: Response) => Promise<T>,
  timeoutMs = LIVE_FETCH_TIMEOUT_MS,
): Promise<T> => {
  if (typeof AbortController === "undefined") {
    const res = await fetch(input, init);
    return consumeResponse(res);
  }
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (init.signal?.aborted) cancel();
  else init.signal?.addEventListener("abort", cancel, { once: true });
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new Error(`Supabase request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    const work = (async () => {
      const res = await fetch(input, { ...init, signal: controller.signal });
      return consumeResponse(res);
    })();
    return await Promise.race([work, timeoutPromise]);
  } catch (error) {
    if (timedOut) {
      throw new Error(`Supabase request timed out after ${timeoutMs}ms`);
    }
    throw error;
  } finally {
    init.signal?.removeEventListener("abort", cancel);
    if (timer !== null) clearTimeout(timer);
  }
};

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
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/publish_theme`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      theme_name: input.name,
      theme_recipe: clampRecipe(input.recipe),
      parent: input.parentId ?? null,
    }),
  });
  if (!res.ok) {
    if (res.status === 401 && getAccessToken()) {
      signOut();
    }
    throw new Error(`Supabase publish failed: ${res.status}`);
  }
  const rows = (await parseJsonArray<ThemeRow>(res, "publish")).map(normalizeThemeRow);
  if (!rows[0]) {
    throw new Error("Supabase publish returned no row");
  }
  return rows[0];
}

// Keep one intent per payload until the reply and deletion right arrive.
// Lock only the read/create step, never the network round trip.
async function pendingPublication(body: string, form?: Map<string, string>) {
  const area = probeAnonDeleteTokenStorage();
  if (area === "none") throw new PublishApiError("storage_unavailable");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  const key = "huefy:publish:v1:" + btoa(String.fromCharCode(...new Uint8Array(digest)));
  const begin = () => {
    const storage = area === "local" ? window.localStorage : window.sessionStorage;
    // A different tab may already have recovered or deleted this publication.
    // Keep the open form's ID without overwriting a newer form's pending request.
    const retry = form?.get(key);
    const requestId = retry ?? storage.getItem(key) ?? crypto.randomUUID();
    if (!retry) {
      storage.setItem(key, requestId);
      form?.set(key, requestId);
    }
    return {
      requestId,
      finish(rejected = false) {
        if (rejected) form?.delete(key);
        try {
          if (storage.getItem(key) === requestId) storage.removeItem(key);
        } catch {
          // A confirmed publish must not look failed if storage becomes unavailable.
        }
      },
    };
  };
  try {
    return await (globalThis.navigator?.locks?.request(key, begin) ?? begin());
  } catch {
    throw new PublishApiError("storage_unavailable");
  }
}

/** Publish a recipe anonymously via /api/publish (v1 zero-account flow). */
export async function publishThemeAnon(input: {
  name: string;
  handle?: string;
  recipe: ThemeRecipe;
  parentId?: string | null;
  intent?: Map<string, string>;
}): Promise<PublishAnonResult> {
  if (!supabaseConfigured) {
    throw new PublishApiError("failed", "Supabase is not configured");
  }
  const data = {
    name: input.name,
    handle: input.handle?.trim() || undefined,
    recipe: clampRecipe({ ...input.recipe, name: input.name }),
    parentId: input.parentId ?? null,
  };
  const intent = await pendingPublication(JSON.stringify(data), input.intent);
  let res: Response;
  try {
    res = await fetch("/api/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...data, requestId: intent.requestId }),
    });
  } catch {
    throw new PublishApiError("unconfirmed", "Network error during publish");
  }

  let payload: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = await res.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      payload = parsed as Record<string, unknown>;
    }
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const errCode = typeof payload?.error === "string" ? payload.error : "";
    // A validation rejection ends the attempt. A transient failure must keep the
    // shared recovery ID; a deleted publication still belongs to the old form.
    if (res.status === 410) intent.finish();
    else if (res.status === 409 || res.status === 422 || errCode === "invalid_payload")
      intent.finish(true);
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
  if (!rawTheme || typeof rawTheme.id !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(deleteToken)) {
    throw new PublishApiError("unconfirmed", "Invalid publish response");
  }

  const theme = normalizeThemeRow(rawTheme);
  const deleteTokenStorage = saveAnonDeleteToken(theme.id, deleteToken);
  intent.finish();
  return { theme, deleteToken, deleteTokenStorage };
}

/** Delete an anonymously published theme using the browser-stored delete token. */
export async function deleteThemeAnon(
  themeId: string,
  deleteToken: string,
): Promise<"deleted" | "not_found"> {
  const res = await fetch("/api/theme-delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ themeId, deleteToken }),
  });
  // An HTML/proxy reply is not confirmation, even with a 200 status.
  if (res.ok || res.status === 404) {
    const payload = await res.json().catch(() => null);
    if (res.ok ? payload?.deleted === true : payload?.error === "not_found") {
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
  const res = await fetch(`${SUPABASE_URL}/rest/v1/theme_likes?select=theme_id`, {
    headers: authHeaders(),
  });
  if (!res.ok) {
    if (res.status === 401 && getAccessToken()) {
      signOut();
    }
    throw new Error(`Supabase likes fetch failed: ${res.status}`);
  }
  const rows = await parseJsonArray<{ theme_id?: unknown }>(res, "likes fetch");
  return rows.map((r) => (typeof r?.theme_id === "string" ? r.theme_id : "")).filter(Boolean);
}

async function isRateLimitResponse(res: Response): Promise<boolean> {
  if (res.status === 429) return true;
  try {
    const payload = (await res.json()) as {
      code?: unknown;
      message?: unknown;
      error?: unknown;
    };
    if (payload?.code === "42901" || payload?.error === "rate_limited") {
      return true;
    }
    if (typeof payload?.message === "string" && /rate limit exceeded/i.test(payload.message)) {
      return true;
    }
  } catch {
    /* ignore non-JSON error body */
  }
  return false;
}

async function parseLikeMutationResponse(
  res: Response,
  fallbackLiked: boolean,
): Promise<LikeMutationResult | undefined> {
  if (res.status === 204 || typeof res.json !== "function") return undefined;
  try {
    const payload: unknown = await res.json();
    const row = Array.isArray(payload) ? payload[0] : payload;
    if (!row || typeof row !== "object") return undefined;
    const record = row as Record<string, unknown>;
    const rawCount = record.likeCount ?? record.like_count;
    const numericCount =
      typeof rawCount === "number" || typeof rawCount === "string" ? Number(rawCount) : Number.NaN;
    if (!Number.isFinite(numericCount) || numericCount < 0) return undefined;
    const isLiked =
      typeof record.isLiked === "boolean"
        ? record.isLiked
        : typeof record.is_liked === "boolean"
          ? record.is_liked
          : typeof record.liked === "boolean"
            ? record.liked
            : fallbackLiked;
    return { isLiked, likeCount: numericCount };
  } catch {
    return undefined;
  }
}

async function toggleAnonymousLike(
  themeId: string,
  liked: boolean,
): Promise<LikeMutationResult | undefined> {
  const res = await fetch("/api/like", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ themeId, liked }),
  });
  if (res.ok) return parseLikeMutationResponse(res, liked);
  if (await isRateLimitResponse(res)) {
    throw new LikeRateLimitError();
  }
  throw new Error(`Anonymous ${liked ? "like" : "unlike"} failed: ${res.status}`);
}

/** Like a theme via authenticated Supabase RPC or the server-guarded /api/like endpoint. */
async function toggleThemeLike(
  themeId: string,
  liked: boolean,
): Promise<LikeMutationResult | undefined> {
  if (!supabaseConfigured) return undefined;
  const token = isGithubAuthEnabled() ? getAccessToken() : null;
  if (!token) {
    return toggleAnonymousLike(themeId, liked);
  }

  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/toggle_theme_like`, {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify({ target_theme_id: themeId, liked }),
  });
  if (res.ok) return parseLikeMutationResponse(res, liked);
  if (res.status === 401) {
    signOut();
    return toggleAnonymousLike(themeId, liked);
  }
  if (await isRateLimitResponse(res)) {
    throw new LikeRateLimitError();
  }
  throw new Error(`Supabase ${liked ? "like" : "unlike"} failed: ${res.status}`);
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
