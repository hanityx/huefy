// Progressive-enhancement meta updater for client-rendered pages. Refines the
// document title, canonical link, and OG/Twitter metadata for client-side route
// transitions. Build-time localized HTML pages handle non-JS crawlers directly.
export type PageMetaInput = {
  title: string;
  description: string;
  canonicalUrl?: string;
  ogUrl?: string;
  ogImage?: string;
  ogLocale?: string;
};

const upsertMeta = (attr: "name" | "property", key: string, content: string) => {
  const head = document.head;
  if (!head) return;
  let el = head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    head.appendChild(el);
  }
  el.setAttribute("content", content);
};

const upsertCanonical = (href: string) => {
  const head = document.head;
  if (!head) return;
  let link = head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement("link");
    link.setAttribute("rel", "canonical");
    head.appendChild(link);
  }
  link.setAttribute("href", href);
};

export const applyPageMeta = ({
  title,
  description,
  canonicalUrl,
  ogUrl,
  ogImage,
  ogLocale,
}: PageMetaInput) => {
  if (typeof document === "undefined") return;
  document.title = title;
  upsertMeta("property", "og:title", title);
  upsertMeta("name", "twitter:title", title);
  upsertMeta("property", "og:description", description);
  upsertMeta("name", "twitter:description", description);
  upsertMeta("name", "description", description);

  const resolvedOgUrl = ogUrl ?? canonicalUrl;
  if (canonicalUrl) {
    upsertCanonical(canonicalUrl);
  }
  if (resolvedOgUrl) {
    upsertMeta("property", "og:url", resolvedOgUrl);
  }
  if (ogImage) {
    upsertMeta("property", "og:image", ogImage);
    upsertMeta("name", "twitter:image", ogImage);
  }
  if (ogLocale) {
    upsertMeta("property", "og:locale", ogLocale);
  }
};
