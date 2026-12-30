import { readFileSync } from "node:fs";
import path from "node:path";
import {
  escapeHtml,
  extractQueryParam,
  lookupPublicTheme,
  resolveSiteUrl,
  serializeJsonLd,
  type PublicApiRequest,
  type PublicApiResponse,
  type PublicThemeRecord,
  type ThemeLookupDeps,
} from "./_lib/themeLookup.js";

export type ThemePageHandlerDeps = ThemeLookupDeps & {
  readShellHtml?: () => string;
};

const MINIMAL_SPA_SHELL = `<!doctype html>
<html lang="en" translate="no" class="notranslate">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="google" content="notranslate" />
    <meta name="robots" content="index,follow" />
    <title>Huefy — color workbench for editor themes</title>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

let cachedDefaultShellHtml: string | null = null;

export const readDefaultSpaShellHtml = (): string => {
  if (cachedDefaultShellHtml !== null) {
    return cachedDefaultShellHtml;
  }

  const candidates = [
    path.join(process.cwd(), "dist", "index.html"),
    path.join(process.cwd(), "index.html"),
  ];

  for (const filePath of candidates) {
    try {
      const content = readFileSync(filePath, "utf8");
      if (content.includes("<head")) {
        cachedDefaultShellHtml = content;
        return content;
      }
    } catch {
      // Try next candidate path.
    }
  }

  return MINIMAL_SPA_SHELL;
};

const HEAD_OPEN_RE = /<head\b[^>]*>/i;
const HEAD_CLOSE_RE = /<\/head>/i;
const VIEWPORT_META_RE = /<meta\b[^>]*\bname\s*=\s*["']viewport["'][^>]*>/i;

const STRIP_HEAD_PATTERNS: readonly RegExp[] = [
  /<title\b[^>]*>[\s\S]*?<\/title>\s*/gi,
  /<meta\b[^>]*\bname\s*=\s*["']robots["'][^>]*>\s*/gi,
  /<meta\b[^>]*\bname\s*=\s*["']description["'][^>]*>\s*/gi,
  /<meta\b[^>]*\bproperty\s*=\s*["']og:[^"']*["'][^>]*>\s*/gi,
  /<meta\b[^>]*\bname\s*=\s*["']twitter:[^"']*["'][^>]*>\s*/gi,
  /<link\b[^>]*\brel\s*=\s*["']canonical["'][^>]*>\s*/gi,
  /<link\b[^>]*\brel\s*=\s*["']alternate["'][^>]*\bhreflang\s*=[^>]*>\s*/gi,
  /<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>\s*/gi,
];

const rewriteHtmlHead = (shellHtml: string, injectedBlock: string): string => {
  const openMatch = HEAD_OPEN_RE.exec(shellHtml);
  const closeMatch = HEAD_CLOSE_RE.exec(shellHtml);
  if (!openMatch || !closeMatch || closeMatch.index <= openMatch.index) {
    return shellHtml;
  }

  const headContentStart = openMatch.index + openMatch[0].length;
  const headContentEnd = closeMatch.index;
  let headInner = shellHtml.slice(headContentStart, headContentEnd);

  for (const pattern of STRIP_HEAD_PATTERNS) {
    headInner = headInner.replace(pattern, "");
  }

  const viewportMatch = VIEWPORT_META_RE.exec(headInner);
  let nextHeadInner: string;
  if (viewportMatch) {
    const insertAt = viewportMatch.index + viewportMatch[0].length;
    nextHeadInner = `${headInner.slice(0, insertAt)}\n${injectedBlock}\n${headInner.slice(insertAt).replace(/^\s+/, "    ")}`;
  } else {
    nextHeadInner = `\n${injectedBlock}\n${headInner}`;
  }

  return `${shellHtml.slice(0, headContentStart)}${nextHeadInner}${shellHtml.slice(headContentEnd)}`;
};

export const renderFoundThemePageHtml = (
  shellHtml: string,
  theme: PublicThemeRecord,
  siteUrl: string,
): string => {
  const encodedId = encodeURIComponent(theme.id);
  const canonicalUrl = `${siteUrl}/theme/${encodedId}`;
  const ogImageUrl = `${siteUrl}/api/theme-og?id=${encodedId}`;
  const pageTitle = `${theme.name} by @${theme.handle} — Huefy`;
  const description = `${theme.name} — OKLCH ${theme.appearance} editor theme by @${theme.handle} for VS Code, JetBrains, and terminals.`;

  const escapedTitle = escapeHtml(pageTitle);
  const escapedDesc = escapeHtml(description);
  const escapedCanonical = escapeHtml(canonicalUrl);
  const escapedOgImage = escapeHtml(ogImageUrl);
  const escapedAlt = escapeHtml(`${theme.name} editor theme preview`);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CreativeWork",
    name: theme.name,
    description,
    url: canonicalUrl,
    image: ogImageUrl,
    author: {
      "@type": "Person",
      name: `@${theme.handle}`,
    },
    isPartOf: {
      "@type": "WebSite",
      name: "Huefy",
      url: siteUrl,
    },
    ...(theme.createdAt ? { datePublished: theme.createdAt } : {}),
  };

  const headBlock = [
    `    <meta name="robots" content="index,follow" />`,
    `    <title>${escapedTitle}</title>`,
    `    <meta name="description" content="${escapedDesc}" />`,
    `    <link rel="canonical" href="${escapedCanonical}" />`,
    `    <meta property="og:type" content="website" />`,
    `    <meta property="og:site_name" content="Huefy" />`,
    `    <meta property="og:title" content="${escapedTitle}" />`,
    `    <meta property="og:description" content="${escapedDesc}" />`,
    `    <meta property="og:url" content="${escapedCanonical}" />`,
    `    <meta property="og:image" content="${escapedOgImage}" />`,
    `    <meta property="og:image:width" content="1200" />`,
    `    <meta property="og:image:height" content="630" />`,
    `    <meta property="og:image:type" content="image/png" />`,
    `    <meta property="og:image:alt" content="${escapedAlt}" />`,
    `    <meta name="twitter:card" content="summary_large_image" />`,
    `    <meta name="twitter:title" content="${escapedTitle}" />`,
    `    <meta name="twitter:description" content="${escapedDesc}" />`,
    `    <meta name="twitter:image" content="${escapedOgImage}" />`,
    `    <script type="application/ld+json">${serializeJsonLd(jsonLd)}</script>`,
  ].join("\n");

  return rewriteHtmlHead(shellHtml, headBlock);
};

export const renderNotFoundThemePageHtml = (shellHtml: string): string => {
  const headBlock = [
    `    <meta name="robots" content="noindex,nofollow" />`,
    `    <title>Theme not found — Huefy</title>`,
    `    <meta name="description" content="This Huefy editor theme could not be found." />`,
  ].join("\n");

  return rewriteHtmlHead(shellHtml, headBlock);
};

const sendHtml = (
  res: PublicApiResponse,
  status: number,
  html: string,
  cacheControl: string,
  headOnly: boolean,
): void => {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", cacheControl);
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (headOnly) {
    res.end();
    return;
  }
  res.end(html);
};

export const createThemePageHandler = ({
  env = process.env,
  fetchImpl = fetch,
  timeoutMs,
  readShellHtml = readDefaultSpaShellHtml,
}: ThemePageHandlerDeps = {}) => {
  return async function handleThemePage(
    req: PublicApiRequest,
    res: PublicApiResponse,
  ): Promise<void> {
    const method = (req.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      res.setHeader("Allow", "GET, HEAD");
      res.statusCode = 405;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify({ error: "method_not_allowed" }));
      return;
    }

    const headOnly = method === "HEAD";
    const shellHtml = readShellHtml();
    const id = extractQueryParam(req, "id");
    const lookup = await lookupPublicTheme(id, { env, fetchImpl, timeoutMs });

    if (lookup.status === "found") {
      const siteUrl = resolveSiteUrl(env);
      const html = renderFoundThemePageHtml(shellHtml, lookup.theme, siteUrl);
      sendHtml(
        res,
        200,
        html,
        "public, max-age=0, s-maxage=60, stale-while-revalidate=300",
        headOnly,
      );
      return;
    }

    if (lookup.status === "invalid" || lookup.status === "not_found") {
      const html = renderNotFoundThemePageHtml(shellHtml);
      sendHtml(res, 404, html, "no-store", headOnly);
      return;
    }

    // Transient upstream failure: serve neutral SPA shell without noindex so visitors can still mount.
    sendHtml(res, 200, shellHtml, "no-store", headOnly);
  };
};

const defaultHandler = createThemePageHandler();

export default defaultHandler;
