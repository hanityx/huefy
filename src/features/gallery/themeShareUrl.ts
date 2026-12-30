import { buildThemeHref, LOCALE_URL_SLUGS } from "@/shared/infra/productRoute";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATALOG_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const LOCALE_SLUG_GROUP = Object.values(LOCALE_URL_SLUGS)
  .map((slug) => slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("|");
const APP_SURFACE_GROUP = "themes|feed|studio|theme\\/[^/]+|profile\\/[^/]+";
const APP_ROUTE_SUFFIX_RE = new RegExp(
  `(?:^|\\/)(?:(?:${LOCALE_SLUG_GROUP})(?:\\/(?:${APP_SURFACE_GROUP}))?|(?:${APP_SURFACE_GROUP}))\\/?$`,
  "i",
);

const appBaseUrl = (currentHref: string) => {
  const url = new URL(currentHref);
  url.search = "";
  url.hash = "";
  if (APP_ROUTE_SUFFIX_RE.test(url.pathname)) {
    url.pathname = url.pathname.replace(APP_ROUTE_SUFFIX_RE, "/");
  } else if (!url.pathname.endsWith("/")) {
    const lastSegment = url.pathname.split("/").pop() ?? "";
    url.pathname = /\.[a-z0-9]+$/i.test(lastSegment)
      ? url.pathname.replace(/[^/]*$/, "")
      : `${url.pathname}/`;
  }
  if (!url.pathname.endsWith("/")) {
    url.pathname = `${url.pathname}/`;
  }
  return url;
};

export const buildThemeDetailUrl = (currentHref: string, themeId: string) => {
  if (!UUID_RE.test(themeId)) throw new Error(`invalid theme id: ${themeId}`);
  return new URL(buildThemeHref(themeId, "").slice(1), appBaseUrl(currentHref)).toString();
};

export const buildCatalogThemeShareUrl = (currentHref: string, slug: string) => {
  if (!CATALOG_SLUG_RE.test(slug)) throw new Error(`invalid catalog theme slug: ${slug}`);
  return new URL(buildThemeHref(slug, "").slice(1), appBaseUrl(currentHref)).toString();
};
