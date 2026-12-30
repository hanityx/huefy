#!/usr/bin/env node

import { realpathSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  DEFAULT_SITE_URL,
  SEO_LOCALES,
  buildHreflangAlternates,
  buildLocalizedCanonicalUrl,
  buildSoftwareApplicationJsonLd,
  getSeoLocaleMeta,
  normalizeSiteUrl,
} from "../src/shared/model/seoMeta.ts";

export const isDirectEntry = (metaUrl, argv1 = process.argv[1]) => {
  if (!argv1) return false;
  try {
    const metaPath = fileURLToPath(metaUrl);
    try {
      return realpathSync(metaPath) === realpathSync(argv1);
    } catch {
      return (
        path.resolve(metaPath) === path.resolve(argv1) ||
        metaUrl === pathToFileURL(path.resolve(argv1)).href
      );
    }
  } catch {
    return false;
  }
};

export const parseArgs = (argv) => {
  const options = {
    outDir: "dist",
    siteUrl: process.env.HUEFY_SITE_URL || DEFAULT_SITE_URL,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out-dir" && argv[i + 1]) options.outDir = argv[++i];
    if (arg === "--site-url" && argv[i + 1]) options.siteUrl = argv[++i];
  }

  return options;
};

const escapeHtml = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const serializeJsonLd = (payload) =>
  JSON.stringify(payload, null, 2).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");

const SEO_HEAD_TAG_PATTERNS = [
  /\s*<title>[\s\S]*?<\/title>/gi,
  /\s*<meta\b[^>]*\bname="description"[^>]*\/?>/gi,
  /\s*<link\b[^>]*\brel="canonical"[^>]*\/?>/gi,
  /\s*<link\b[^>]*\brel="alternate"[^>]*\bhreflang="[^"]*"[^>]*\/?>/gi,
  /\s*<!--\s*Site-level Open Graph[\s\S]*?-->/gi,
  /\s*<meta\b[^>]*\bproperty="og:(?:type|url|site_name|title|description|locale|locale:alternate|image|image:width|image:height|image:type)"[^>]*\/?>/gi,
  /\s*<meta\b[^>]*\bname="twitter:(?:card|title|description|image)"[^>]*\/?>/gi,
  /\s*<script\b[^>]*\btype="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/gi,
];

const setHtmlLang = (html, lang) => {
  const escaped = escapeHtml(lang);
  if (/<html\b[^>]*\blang="[^"]*"/i.test(html)) {
    return html.replace(/(<html\b[^>]*\blang=")[^"]*(")/i, `$1${escaped}$2`);
  }
  return html.replace(/<html\b/i, `<html lang="${escaped}"`);
};

const buildSeoHeadBlock = ({
  title,
  description,
  canonicalUrl,
  alternates,
  ogLocale,
  ogLocaleAlternates,
  ogImageUrl,
  jsonLd,
}) => {
  const escapedTitle = escapeHtml(title);
  const escapedDescription = escapeHtml(description);
  const escapedCanonical = escapeHtml(canonicalUrl);
  const escapedOgImage = escapeHtml(ogImageUrl);

  const lines = [
    `    <title>${escapedTitle}</title>`,
    `    <meta name="description" content="${escapedDescription}" />`,
    `    <link rel="canonical" href="${escapedCanonical}" />`,
    ...alternates.map(
      ({ hreflang, href }) =>
        `    <link rel="alternate" hreflang="${escapeHtml(hreflang)}" href="${escapeHtml(href)}" />`,
    ),
    `    <meta property="og:type" content="website" />`,
    `    <meta property="og:url" content="${escapedCanonical}" />`,
    `    <meta property="og:site_name" content="Huefy" />`,
    `    <meta property="og:locale" content="${escapeHtml(ogLocale)}" />`,
    ...ogLocaleAlternates.map(
      (alt) => `    <meta property="og:locale:alternate" content="${escapeHtml(alt)}" />`,
    ),
    `    <meta property="og:title" content="${escapedTitle}" />`,
    `    <meta property="og:description" content="${escapedDescription}" />`,
    `    <meta property="og:image" content="${escapedOgImage}" />`,
    `    <meta property="og:image:width" content="1200" />`,
    `    <meta property="og:image:height" content="630" />`,
    `    <meta property="og:image:type" content="image/png" />`,
    `    <meta name="twitter:card" content="summary_large_image" />`,
    `    <meta name="twitter:title" content="${escapedTitle}" />`,
    `    <meta name="twitter:description" content="${escapedDescription}" />`,
    `    <meta name="twitter:image" content="${escapedOgImage}" />`,
    `    <script type="application/ld+json">`,
    ...serializeJsonLd(jsonLd)
      .split("\n")
      .map((line) => `      ${line}`),
    `    </script>`,
  ];

  return lines.join("\n");
};

const buildNoscriptBlock = ({ lang, title, description, themesLinkLabel, studioLinkLabel }) =>
  [
    `    <noscript data-huefy-seo>`,
    `      <section lang="${escapeHtml(lang)}" style="max-width:720px;margin:48px auto;padding:0 24px;font-family:system-ui,sans-serif">`,
    `        <h1>${escapeHtml(title)}</h1>`,
    `        <p>${escapeHtml(description)}</p>`,
    `        <nav aria-label="Huefy">`,
    `          <a href="/themes">${escapeHtml(themesLinkLabel)}</a>`,
    `          <span> · </span>`,
    `          <a href="/studio">${escapeHtml(studioLinkLabel)}</a>`,
    `        </nav>`,
    `      </section>`,
    `    </noscript>`,
  ].join("\n");

export const renderLocalizedHtml = (
  baseHtml,
  {
    locale,
    surface = "landing",
    siteUrl = DEFAULT_SITE_URL,
    canonicalUrl: canonicalUrlOverride,
    includeAlternates = true,
  },
) => {
  const base = normalizeSiteUrl(siteUrl);
  const meta = getSeoLocaleMeta(locale);
  const copy = surface === "studio" ? meta.studio : meta.landing;
  const canonicalUrl =
    canonicalUrlOverride ?? buildLocalizedCanonicalUrl(base, meta.locale, surface);
  const alternates = includeAlternates ? buildHreflangAlternates(base, surface) : [];
  const ogImageUrl = `${base}${meta.ogImage}`;
  const ogLocaleAlternates = SEO_LOCALES.filter((entry) => entry.locale !== meta.locale).map(
    (entry) => entry.ogLocale,
  );
  const jsonLd = buildSoftwareApplicationJsonLd(base, meta.locale, { surface, canonicalUrl });

  let html = setHtmlLang(baseHtml, meta.hreflang);
  for (const pattern of SEO_HEAD_TAG_PATTERNS) {
    html = html.replace(pattern, "");
  }

  const headBlock = buildSeoHeadBlock({
    title: copy.title,
    description: copy.description,
    canonicalUrl,
    alternates,
    ogLocale: meta.ogLocale,
    ogLocaleAlternates,
    ogImageUrl,
    jsonLd,
  });

  const robotsRe = /(<meta\b[^>]*\bname="robots"[^>]*\/?>)/i;
  if (robotsRe.test(html)) {
    html = html.replace(robotsRe, `$1\n${headBlock}`);
  } else {
    html = html.replace(/<\/head>/i, `${headBlock}\n  </head>`);
  }

  html = html.replace(/\s*<noscript\b[^>]*\bdata-huefy-seo\b[^>]*>[\s\S]*?<\/noscript>/gi, "");
  const noscriptBlock = buildNoscriptBlock({
    lang: meta.hreflang,
    title: copy.title,
    description: copy.description,
    themesLinkLabel: meta.noscript.themesLinkLabel,
    studioLinkLabel: meta.noscript.studioLinkLabel,
  });
  html = html.replace(/\s*<\/body>/i, `\n${noscriptBlock}\n  </body>`);

  return html;
};

const renderUrlEntry = ({ loc, changefreq, priority, alternates = [] }) => {
  const lines = [
    `  <url>`,
    `    <loc>${escapeHtml(loc)}</loc>`,
    ...alternates.map(
      ({ hreflang, href }) =>
        `    <xhtml:link rel="alternate" hreflang="${escapeHtml(hreflang)}" href="${escapeHtml(href)}" />`,
    ),
    `    <changefreq>${escapeHtml(changefreq)}</changefreq>`,
    `    <priority>${escapeHtml(priority)}</priority>`,
    `  </url>`,
  ];
  return lines.join("\n");
};

export const buildSitemapXml = (siteUrl = DEFAULT_SITE_URL) => {
  const base = normalizeSiteUrl(siteUrl);
  const landingAlternates = buildHreflangAlternates(base, "landing");
  const studioAlternates = buildHreflangAlternates(base, "studio");

  const entries = [
    renderUrlEntry({
      loc: `${base}/`,
      changefreq: "weekly",
      priority: "1.0",
      alternates: landingAlternates,
    }),
    ...SEO_LOCALES.map((entry) =>
      renderUrlEntry({
        loc: `${base}/${entry.slug}`,
        changefreq: "weekly",
        priority: "0.9",
        alternates: landingAlternates,
      }),
    ),
    renderUrlEntry({
      loc: `${base}/themes`,
      changefreq: "daily",
      priority: "0.9",
    }),
    renderUrlEntry({
      loc: `${base}/studio`,
      changefreq: "weekly",
      priority: "0.9",
      alternates: studioAlternates,
    }),
    ...SEO_LOCALES.map((entry) =>
      renderUrlEntry({
        loc: `${base}/${entry.slug}/studio`,
        changefreq: "weekly",
        priority: "0.8",
        alternates: studioAlternates,
      }),
    ),
  ];

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">`,
    ...entries,
    `</urlset>`,
    "",
  ].join("\n");
};

export const buildSeoPages = async ({ outDir = "dist", siteUrl = DEFAULT_SITE_URL } = {}) => {
  const base = normalizeSiteUrl(siteUrl);
  const resolvedOutDir = path.resolve(outDir);
  const baseHtmlPath = path.join(resolvedOutDir, "index.html");
  const baseHtml = await readFile(baseHtmlPath, "utf8");

  const pages = [];

  for (const entry of SEO_LOCALES) {
    const landingDir = path.join(resolvedOutDir, entry.slug);
    const landingPath = path.join(landingDir, "index.html");
    await mkdir(landingDir, { recursive: true });
    await writeFile(
      landingPath,
      renderLocalizedHtml(baseHtml, {
        locale: entry.locale,
        surface: "landing",
        siteUrl: base,
      }),
      "utf8",
    );
    pages.push(landingPath);

    const studioDir = path.join(resolvedOutDir, entry.slug, "studio");
    const studioPath = path.join(studioDir, "index.html");
    await mkdir(studioDir, { recursive: true });
    await writeFile(
      studioPath,
      renderLocalizedHtml(baseHtml, {
        locale: entry.locale,
        surface: "studio",
        siteUrl: base,
      }),
      "utf8",
    );
    pages.push(studioPath);
  }

  const rootStudioDir = path.join(resolvedOutDir, "studio");
  const rootStudioPath = path.join(rootStudioDir, "index.html");
  await mkdir(rootStudioDir, { recursive: true });
  await writeFile(
    rootStudioPath,
    renderLocalizedHtml(baseHtml, {
      locale: "en",
      surface: "studio",
      siteUrl: base,
      canonicalUrl: `${base}/studio`,
      includeAlternates: true,
    }),
    "utf8",
  );
  pages.push(rootStudioPath);

  const rootThemesDir = path.join(resolvedOutDir, "themes");
  const rootThemesPath = path.join(rootThemesDir, "index.html");
  await mkdir(rootThemesDir, { recursive: true });
  await writeFile(
    rootThemesPath,
    renderLocalizedHtml(baseHtml, {
      locale: "en",
      surface: "landing",
      siteUrl: base,
      canonicalUrl: `${base}/themes`,
      includeAlternates: false,
    }),
    "utf8",
  );
  pages.push(rootThemesPath);

  const sitemapPath = path.join(resolvedOutDir, "sitemap.xml");
  await writeFile(sitemapPath, buildSitemapXml(base), "utf8");

  return {
    outDir: resolvedOutDir,
    siteUrl: base,
    pages,
    sitemapPath,
  };
};

if (isDirectEntry(import.meta.url)) {
  const options = parseArgs(process.argv.slice(2));
  buildSeoPages(options)
    .then((result) => {
      console.log(
        JSON.stringify(
          {
            seoPages: "PASS",
            outDir: options.outDir,
            siteUrl: result.siteUrl,
            pageCount: result.pages.length,
            sitemap: path.relative(process.cwd(), result.sitemapPath),
          },
          null,
          2,
        ),
      );
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.stack || error.message : String(error));
      process.exit(1);
    });
}
