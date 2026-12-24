import { findCatalogThemeById, FEED_CATALOG_ITEMS } from "../../src/shared/domain/feedCatalog.js";
import type { ComposerPalette } from "../../src/shared/domain/composerPalette.js";
import {
  clampRecipe,
  recipeToPalette,
  type ThemeRecipe,
} from "../../src/shared/domain/themeRecipe.js";

export type PublicApiHeaders = Record<string, string | string[] | undefined>;

export type PublicApiRequest = {
  method?: string;
  url?: string;
  query?: Record<string, string | string[] | undefined>;
  headers?: PublicApiHeaders;
};

export type PublicApiResponse = {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: (chunk?: string | Uint8Array | Buffer) => void;
};

export type ThemePalette = ComposerPalette;

export type PublicThemeRecord = {
  id: string;
  source: "live" | "catalog";
  name: string;
  handle: string;
  recipe: ThemeRecipe;
  appearance: "dark" | "light";
  mood: "safe" | "bold";
  hue: number;
  createdAt: string | null;
  likeCount: number;
  installCount: number;
  palette: ThemePalette;
};

export type ThemeLookupResult =
  | { status: "found"; theme: PublicThemeRecord }
  | { status: "invalid" }
  | { status: "not_found" }
  | { status: "upstream_error"; reason: string };

export type ThemeLookupDeps = {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

export type PublicSupabaseConfig = {
  url: string;
  anonKey: string;
};

export const DEFAULT_SITE_URL = "https://huefy.tech";
export const DEFAULT_UPSTREAM_TIMEOUT_MS = 4_000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATALOG_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export const isUuidThemeId = (value: unknown): value is string =>
  typeof value === "string" && UUID_RE.test(value);

export const isCatalogSlugThemeId = (value: unknown): value is string =>
  typeof value === "string" && CATALOG_SLUG_RE.test(value);

export const isPublicThemeId = (value: unknown): value is string =>
  isUuidThemeId(value) || isCatalogSlugThemeId(value);

export const stripUnsafeControlChars = (value: string): string => {
  let out = "";
  for (const ch of value) {
    const code = ch.codePointAt(0);
    if (code === undefined) continue;
    // Strip zero-width and bidi control characters outright.
    if (
      (code >= 0x200b && code <= 0x200d) ||
      code === 0x2060 ||
      code === 0xfeff ||
      code === 0x200e ||
      code === 0x200f ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      continue;
    }
    // Replace C0/DEL/C1 control characters with a single space.
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      out += " ";
      continue;
    }
    out += ch;
  }
  return out;
};

export const sanitizeDisplayText = (value: unknown, fallback: string, maxLength = 72): string => {
  if (typeof value !== "string") return fallback;
  const cleaned = stripUnsafeControlChars(value).replace(/\s+/g, " ").trim();
  return (cleaned || fallback).slice(0, maxLength);
};

export const sanitizeHandle = (value: unknown, fallback = "community", maxLength = 48): string => {
  if (typeof value !== "string") return fallback;
  const cleaned = stripUnsafeControlChars(value)
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^@+/, "")
    .trim();
  return (cleaned || fallback).slice(0, maxLength);
};

export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export const escapeXml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

export const serializeJsonLd = (payload: unknown): string =>
  JSON.stringify(payload)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

export const normalizeIsoTimestamp = (value: unknown): string | null => {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
};

export const resolveSiteUrl = (env: Record<string, string | undefined> = process.env): string => {
  const raw = (env.HUEFY_SITE_URL || "").trim();
  if (!raw) return DEFAULT_SITE_URL;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return DEFAULT_SITE_URL;
    }
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return DEFAULT_SITE_URL;
  }
};

export const resolvePublicSupabaseConfig = (
  env: Record<string, string | undefined> = process.env,
): PublicSupabaseConfig | null => {
  const rawUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const anonKey = (
    env.SUPABASE_ANON_KEY ||
    env.VITE_SUPABASE_ANON_KEY ||
    env.SUPABASE_PUBLISHABLE_KEY ||
    ""
  ).trim();
  if (!rawUrl || !anonKey) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return { url: rawUrl, anonKey };
  } catch {
    return null;
  }
};

export const extractQueryParam = (req: PublicApiRequest, name: string): string | null => {
  if (req.query && name in req.query) {
    const raw = req.query[name];
    if (typeof raw === "string") return raw;
    if (Array.isArray(raw)) {
      return raw.length === 1 && typeof raw[0] === "string" ? raw[0] : null;
    }
    return null;
  }
  if (typeof req.url === "string" && req.url.length > 0) {
    try {
      const parsed = new URL(req.url, DEFAULT_SITE_URL);
      const all = parsed.searchParams.getAll(name);
      return all.length === 1 ? all[0] : null;
    } catch {
      return null;
    }
  }
  return null;
};

export const fetchJsonWithTimeout = async (
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
  timeoutMs = DEFAULT_UPSTREAM_TIMEOUT_MS,
): Promise<
  { ok: true; status: number; data: unknown } | { ok: false; reason: string; status?: number }
> => {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const timeoutPromise = new Promise<never>((_, reject) => {
    controller.signal.addEventListener(
      "abort",
      () => {
        reject(new Error("upstream_timeout"));
      },
      { once: true },
    );
  });

  try {
    const work = (async () => {
      const response = await fetchImpl(url, { ...init, signal: controller.signal });
      if (!response.ok) {
        return {
          ok: false as const,
          reason: `upstream_http_${response.status}`,
          status: response.status,
        };
      }
      const data: unknown = await response.json();
      return { ok: true as const, status: response.status, data };
    })();
    // Prevent late AbortError rejections after timeout wins Promise.race.
    work.catch(() => undefined);
    return await Promise.race([work, timeoutPromise]);
  } catch {
    return { ok: false, reason: timedOut ? "upstream_timeout" : "upstream_fetch_failed" };
  } finally {
    clearTimeout(timer);
  }
};

const toNonNegativeInt = (value: unknown): number => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? Math.trunc(numeric) : 0;
};

const normalizeLiveThemeRow = (raw: unknown): PublicThemeRecord | null => {
  if (!isPlainObject(raw)) return null;
  const rowId = typeof raw.id === "string" ? raw.id.trim() : "";
  if (!isUuidThemeId(rowId)) return null;

  const rawRecipe = isPlainObject(raw.recipe) ? (raw.recipe as Partial<ThemeRecipe>) : {};
  const rowName = sanitizeDisplayText(raw.name, "", 72);
  const name = rowName || sanitizeDisplayText(rawRecipe.name, "Untitled Theme", 72);
  const handle = sanitizeHandle(raw.handle, "community", 48);
  const parentId = typeof raw.parent_id === "string" ? raw.parent_id.trim() : null;

  const recipe = clampRecipe({
    ...rawRecipe,
    id: rowId,
    parentId,
    name,
  });

  const appearance = recipe.appearance === "light" ? "light" : "dark";
  const mood = recipe.mood === "bold" ? "bold" : "safe";

  return {
    id: rowId,
    source: "live",
    name,
    handle,
    recipe,
    appearance,
    mood,
    hue: recipe.hue,
    createdAt: normalizeIsoTimestamp(raw.created_at),
    likeCount: toNonNegativeInt(raw.like_count),
    installCount: toNonNegativeInt(raw.install_count),
    palette: recipeToPalette(recipe),
  };
};

export const listCuratedCatalogIds = (): readonly string[] =>
  FEED_CATALOG_ITEMS.map((item) => item.id);

export const lookupPublicTheme = async (
  rawId: unknown,
  {
    env = process.env,
    fetchImpl = fetch,
    timeoutMs = DEFAULT_UPSTREAM_TIMEOUT_MS,
  }: ThemeLookupDeps = {},
): Promise<ThemeLookupResult> => {
  if (typeof rawId !== "string" || rawId.length === 0) {
    return { status: "invalid" };
  }

  // UUIDs also match lowercase slug syntax, so always classify UUIDs first.
  if (isUuidThemeId(rawId)) {
    const supabase = resolvePublicSupabaseConfig(env);
    if (!supabase) {
      return { status: "upstream_error", reason: "supabase_not_configured" };
    }

    const result = await fetchJsonWithTimeout(
      `${supabase.url}/rest/v1/rpc/theme_detail`,
      {
        method: "POST",
        headers: {
          apikey: supabase.anonKey,
          Authorization: `Bearer ${supabase.anonKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ theme: rawId }),
      },
      fetchImpl,
      timeoutMs,
    );

    if (!result.ok) {
      return { status: "upstream_error", reason: result.reason };
    }

    if (!Array.isArray(result.data)) {
      return { status: "upstream_error", reason: "invalid_upstream_response" };
    }

    if (result.data.length === 0) {
      return { status: "not_found" };
    }

    const normalized = normalizeLiveThemeRow(result.data[0]);
    if (!normalized) {
      return { status: "upstream_error", reason: "invalid_upstream_row" };
    }

    return { status: "found", theme: normalized };
  }

  if (isCatalogSlugThemeId(rawId)) {
    const catalogItem = findCatalogThemeById(rawId);
    if (!catalogItem) {
      return { status: "not_found" };
    }

    const recipe = clampRecipe({
      ...catalogItem.recipe,
      id: catalogItem.id,
      name: catalogItem.recipe.name,
    });
    const appearance = recipe.appearance === "light" ? "light" : "dark";
    const mood = recipe.mood === "bold" ? "bold" : "safe";

    return {
      status: "found",
      theme: {
        id: catalogItem.id,
        source: "catalog",
        name: sanitizeDisplayText(catalogItem.recipe.name, catalogItem.id, 72),
        handle: sanitizeHandle(catalogItem.handle, "huefy", 48),
        recipe,
        appearance,
        mood,
        hue: recipe.hue,
        createdAt: null,
        likeCount: catalogItem.likes,
        installCount: catalogItem.installs,
        palette: recipeToPalette(recipe),
      },
    };
  }

  return { status: "invalid" };
};
