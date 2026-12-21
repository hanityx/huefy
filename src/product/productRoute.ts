import type { Locale } from "@/shared/model/i18n/types";
import {
  LOCALE_URL_SLUGS,
  localeToUrlSlug,
  parseLocalePrefixFromPathname,
} from "@/shared/model/seoMeta";

export { LOCALE_URL_SLUGS, localeToUrlSlug, parseLocalePrefixFromPathname };

export type ProductRoute =
  | { variant: "studio"; locale?: Locale }
  | { variant: "feed"; locale?: Locale }
  | { variant: "theme"; themeId?: string; locale?: Locale }
  | { variant: "profile"; handle?: string; locale?: Locale };

type LocationLike = Partial<Pick<Location, "pathname" | "search">>;
type ProductNavigationEvent = {
  defaultPrevented: boolean;
  button: number;
  metaKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  preventDefault: () => void;
};

export const PRODUCT_ROUTE_CHANGE_EVENT = "huefy:route-change";

export const PRODUCT_BEFORE_NAVIGATION = "huefy:before-navigation";

const normalizeRouteBasePrefix = (rawBase?: string): string => {
  const trimmed = rawBase?.trim() ?? "";
  if (!trimmed || trimmed === "/" || trimmed === "./" || trimmed === ".") {
    return "";
  }
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withLeading.replace(/\/+$/, "");
};

const getConfiguredBasePrefix = (): string => {
  const metaEnv = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env;
  return normalizeRouteBasePrefix(metaEnv?.BASE_URL);
};

const withBasePrefix = (routePath: string, basePrefix = getConfiguredBasePrefix()): string => {
  const normalizedPath = routePath.startsWith("/") ? routePath : `/${routePath}`;
  return basePrefix ? `${basePrefix}${normalizedPath}` : normalizedPath;
};

const stripBasePrefix = (pathname: string, basePrefix: string): string => {
  if (!basePrefix) return pathname;
  if (pathname === basePrefix) return "/";
  if (pathname.startsWith(`${basePrefix}/`)) {
    return pathname.slice(basePrefix.length) || "/";
  }
  return pathname;
};

const queryVariant = (search = ""): ProductRoute["variant"] | null => {
  const variant = new URLSearchParams(search).get("v");
  if (variant === "themes" || variant === "feed") {
    return "feed";
  }
  if (variant === "studio" || variant === "theme" || variant === "profile") {
    return variant;
  }
  return null;
};

const safeDecodeSegment = (segment: string): string | null => {
  try {
    return decodeURIComponent(segment.trim());
  } catch {
    return null;
  }
};

const cleanPathSegments = (
  pathname = "/",
  basePrefix = getConfiguredBasePrefix(),
): Array<string | null> =>
  stripBasePrefix(pathname, basePrefix)
    .split("/")
    .map((segment) => segment.trim())
    .filter(Boolean)
    .map((segment) => safeDecodeSegment(segment));

const withQueryParam = (path: string, key: string, value?: string | null) => {
  if (!value) return path;
  const params = new URLSearchParams();
  params.set(key, value);
  return `${path}?${params.toString()}`;
};

const getActiveLocalePrefix = (explicitBasePrefix?: string): string => {
  if (explicitBasePrefix !== undefined) return "";
  if (typeof window === "undefined") return "";
  const pathname = window.location?.pathname;
  if (typeof pathname !== "string" || !pathname) return "";
  const locale = parseLocalePrefixFromPathname(pathname, getConfiguredBasePrefix());
  return locale ? `/${localeToUrlSlug(locale)}` : "";
};

const withOptionalLocale = <T extends ProductRoute>(route: T, locale: Locale | null): T =>
  locale ? { ...route, locale } : route;

export const replaceLocaleInPathname = (
  pathname: string,
  nextLocale: Locale,
  basePrefix = getConfiguredBasePrefix(),
): string => {
  const normalizedBase = normalizeRouteBasePrefix(basePrefix);
  const currentLocale = parseLocalePrefixFromPathname(pathname, normalizedBase);
  if (!currentLocale) return pathname;
  const relative = stripBasePrefix(pathname || "/", normalizedBase);
  const rest = relative.replace(/^\/+[^/]+/, "").replace(/\/+$/, "");
  const nextPath = `/${localeToUrlSlug(nextLocale)}${rest}`;
  return withBasePrefix(nextPath, normalizedBase);
};

export const buildStudioHref = (recipeParam?: string | null, basePrefix?: string) => {
  const resolvedBase =
    basePrefix === undefined ? getConfiguredBasePrefix() : normalizeRouteBasePrefix(basePrefix);
  const localePrefix = getActiveLocalePrefix(basePrefix);
  const routePath = localePrefix ? `${localePrefix}/studio` : "/studio";
  return withQueryParam(withBasePrefix(routePath, resolvedBase), "recipe", recipeParam);
};

export const buildHomeHref = (basePrefix?: string) => {
  const resolvedBase =
    basePrefix === undefined ? getConfiguredBasePrefix() : normalizeRouteBasePrefix(basePrefix);
  const localePrefix = getActiveLocalePrefix(basePrefix);
  return withBasePrefix(localePrefix || "/", resolvedBase);
};

export const buildFeedHref = (basePrefix?: string) => {
  const resolvedBase =
    basePrefix === undefined ? getConfiguredBasePrefix() : normalizeRouteBasePrefix(basePrefix);
  const localePrefix = getActiveLocalePrefix(basePrefix);
  return withBasePrefix(localePrefix ? `${localePrefix}/themes` : "/themes", resolvedBase);
};

export const buildThemesHref = buildFeedHref;

export const buildThemeHref = (themeId: string, basePrefix?: string) => {
  const resolvedBase =
    basePrefix === undefined ? getConfiguredBasePrefix() : normalizeRouteBasePrefix(basePrefix);
  const localePrefix = getActiveLocalePrefix(basePrefix);
  return withBasePrefix(`${localePrefix}/theme/${encodeURIComponent(themeId)}`, resolvedBase);
};

export const buildProfileHref = (handle: string, basePrefix?: string) => {
  const resolvedBase =
    basePrefix === undefined ? getConfiguredBasePrefix() : normalizeRouteBasePrefix(basePrefix);
  const localePrefix = getActiveLocalePrefix(basePrefix);
  return withBasePrefix(`${localePrefix}/profile/${encodeURIComponent(handle)}`, resolvedBase);
};

export const parseProductRoute = (
  { pathname = "/", search = "" }: LocationLike = {},
  basePrefix = getConfiguredBasePrefix(),
): ProductRoute => {
  const normalizedBase = normalizeRouteBasePrefix(basePrefix);
  const locale = parseLocalePrefixFromPathname(pathname, normalizedBase);
  const params = new URLSearchParams(search);
  const variant = queryVariant(search);
  if (variant === "theme") {
    return withOptionalLocale({ variant, themeId: params.get("id") ?? undefined }, locale);
  }
  if (variant === "profile") {
    return withOptionalLocale({ variant, handle: params.get("handle") ?? undefined }, locale);
  }
  if (variant) return withOptionalLocale({ variant }, locale);

  const rawSegments = cleanPathSegments(pathname, normalizedBase);
  const [surface, rawValue] = locale ? rawSegments.slice(1) : rawSegments;
  const value = rawValue ?? undefined;
  if (surface === "studio") return withOptionalLocale({ variant: "studio" }, locale);
  if (!surface) return withOptionalLocale({ variant: "feed" }, locale);
  if (surface === "themes" || surface === "feed") {
    return withOptionalLocale({ variant: "feed" }, locale);
  }
  if (surface === "theme") {
    return withOptionalLocale({ variant: "theme", themeId: value }, locale);
  }
  if (surface === "profile") {
    return withOptionalLocale({ variant: "profile", handle: value }, locale);
  }
  return withOptionalLocale({ variant: "studio" }, locale);
};

export const resolveLegacyFeedCanonicalHref = (
  { pathname = "/", search = "", hash = "" }: LocationLike & { hash?: string } = {},
  basePrefix = getConfiguredBasePrefix(),
): string | null => {
  const normalizedBase = normalizeRouteBasePrefix(basePrefix);
  const params = new URLSearchParams(search);
  const queryV = params.get("v");
  const relative = stripBasePrefix(pathname, normalizedBase);
  const locale = parseLocalePrefixFromPathname(pathname, normalizedBase);
  const restPath = locale ? relative.replace(/^\/+[^/]+/, "") || "/" : relative;
  const isLegacyPath = /^\/feed\/?$/.test(restPath);
  const isLegacyQuery = queryV === "feed";

  if (!isLegacyPath && !isLegacyQuery) return null;

  if (isLegacyQuery) {
    params.delete("v");
  }
  const targetPath = locale ? `/${localeToUrlSlug(locale)}/themes` : "/themes";
  const nextPath = withBasePrefix(targetPath, normalizedBase);
  const nextSearch = params.toString();
  return `${nextPath}${nextSearch ? `?${nextSearch}` : ""}${hash || ""}`;
};

export const readProductRoute = () => {
  if (typeof window === "undefined") return parseProductRoute({});
  return parseProductRoute(window.location ?? {});
};

export const navigateProductHref = (event: ProductNavigationEvent, href: string) => {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.altKey ||
    event.ctrlKey ||
    event.shiftKey ||
    typeof window === "undefined"
  ) {
    return false;
  }

  const next = new URL(href, window.location.href);
  if (next.origin !== window.location.origin) return false;

  event.preventDefault();
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const target = `${next.pathname}${next.search}${next.hash}`;
  if (current !== target) {
    window.dispatchEvent(new Event(PRODUCT_BEFORE_NAVIGATION));
    window.history.pushState(null, "", target);
    window.dispatchEvent(new Event(PRODUCT_ROUTE_CHANGE_EVENT));
  }
  if (typeof document !== "undefined") {
    if (document.body) document.body.scrollTop = 0;
    if (document.documentElement) document.documentElement.scrollTop = 0;
  }
  window.scrollTo({ top: 0, behavior: "auto" });
  return true;
};
