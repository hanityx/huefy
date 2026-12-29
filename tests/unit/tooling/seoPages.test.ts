import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildSeoPages,
  buildSitemapXml,
  renderLocalizedHtml,
} from "../../../scripts/build-seo-pages.mjs";
import { applyPageMeta } from "../../../src/features/gallery/pageMeta";
import {
  loadDisplayLocale,
  loadLocale,
  LOCALE_STORAGE_KEY,
} from "../../../src/shared/infra/storage";
import { buildSoftwareApplicationJsonLd, SEO_LOCALES } from "../../../src/shared/model/seoMeta";

const tempDirs: string[] = [];
const makeTempDir = (prefix: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  vi.unstubAllGlobals();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

const readPngDimensions = (filePath: string) => {
  const buffer = readFileSync(filePath);
  expect(buffer.subarray(0, 8)).toEqual(
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  );
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
};

describe("6-language SEO pages, sitemap, OG PNG cards, and runtime metadata", () => {
  it("ships 6 valid 1200x630 PNG OG cards under public/og/", () => {
    expect(SEO_LOCALES.map((entry) => entry.locale)).toEqual([
      "en",
      "zh-CN",
      "es",
      "pt-BR",
      "ja",
      "ko",
    ]);

    for (const entry of SEO_LOCALES) {
      const filePath = path.resolve("public", entry.ogImage.replace(/^\//, ""));
      expect(existsSync(filePath), filePath).toBe(true);
      expect(readPngDimensions(filePath)).toEqual({ width: 1200, height: 630 });
    }
  });

  it("generates all 14 SEO HTML files (12 localized + English /studio and /themes) and reciprocal sitemap.xml from built index.html", async () => {
    const outDir = makeTempDir("huefy-seo-pages-");
    mkdirSync(outDir, { recursive: true });

    const baseIndexHtml = readFileSync(path.resolve("index.html"), "utf8").replace(
      '<script type="module" src="/src/main.tsx"></script>',
      '<script type="module" crossorigin src="/assets/index-TEST123.js"></script>\n    <link rel="stylesheet" crossorigin href="/assets/index-TEST456.css">',
    );
    writeFileSync(path.join(outDir, "index.html"), baseIndexHtml, "utf8");

    const result = await buildSeoPages({ outDir, siteUrl: "https://huefy.tech/" });
    expect(result.pages).toHaveLength(14);
    expect(existsSync(result.sitemapPath)).toBe(true);

    for (const entry of SEO_LOCALES) {
      const landingHtml = readFileSync(path.join(outDir, entry.slug, "index.html"), "utf8");
      expect(landingHtml).toContain(
        `<html lang="${entry.hreflang}" translate="no" class="notranslate">`,
      );
      expect(landingHtml).toContain('<meta name="google" content="notranslate" />');
      expect(landingHtml).toContain(
        `<link rel="canonical" href="https://huefy.tech/${entry.slug}" />`,
      );
      expect(landingHtml).toContain(
        `<meta property="og:image" content="https://huefy.tech${entry.ogImage}" />`,
      );
      expect(landingHtml).toContain(`<meta property="og:locale" content="${entry.ogLocale}" />`);
      expect(landingHtml).toContain('src="/assets/index-TEST123.js"');
      expect(landingHtml).toContain('href="/assets/index-TEST456.css"');
      expect(landingHtml).toContain('class="huefy-bootstrap"');
      expect(landingHtml).toContain("<noscript data-huefy-seo>");
      expect(landingHtml).toContain('href="/themes"');
      expect(landingHtml).toContain('href="/studio"');
      expect(landingHtml).not.toMatch(/\{\{[^}]+\}\}/);

      const landingAlternates = [
        ...landingHtml.matchAll(/rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g),
      ];
      expect(landingAlternates).toHaveLength(7);
      expect(landingAlternates.map((match) => match[1])).toEqual([
        "x-default",
        "en",
        "zh-CN",
        "es",
        "pt-BR",
        "ja",
        "ko",
      ]);

      const jsonLdMatch = landingHtml.match(
        /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
      );
      expect(jsonLdMatch).not.toBeNull();
      const parsedJsonLd = JSON.parse(jsonLdMatch![1]) as Record<string, unknown>;
      expect(parsedJsonLd).toMatchObject({
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        applicationCategory: "DeveloperApplication",
        inLanguage: entry.hreflang,
        url: `https://huefy.tech/${entry.slug}`,
        image: `https://huefy.tech${entry.ogImage}`,
        license: "https://opensource.org/licenses/MIT",
      });

      const studioHtml = readFileSync(
        path.join(outDir, entry.slug, "studio", "index.html"),
        "utf8",
      );
      expect(studioHtml).toContain(
        `<html lang="${entry.hreflang}" translate="no" class="notranslate">`,
      );
      expect(studioHtml).toContain('<meta name="google" content="notranslate" />');
      expect(studioHtml).toContain(
        `<link rel="canonical" href="https://huefy.tech/${entry.slug}/studio" />`,
      );
      expect(studioHtml).toContain(
        `<link rel="alternate" hreflang="x-default" href="https://huefy.tech/studio" />`,
      );
      expect(studioHtml).toContain(
        `<meta property="og:url" content="https://huefy.tech/${entry.slug}/studio" />`,
      );
      expect(studioHtml).toContain(
        `<meta property="og:image" content="https://huefy.tech${entry.ogImage}" />`,
      );
      expect(studioHtml).toContain('src="/assets/index-TEST123.js"');
      const studioAlternates = [
        ...studioHtml.matchAll(/rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g),
      ];
      expect(studioAlternates).toHaveLength(7);
    }

    const rootStudioHtml = readFileSync(path.join(outDir, "studio", "index.html"), "utf8");
    expect(rootStudioHtml).toContain('<html lang="en" translate="no" class="notranslate">');
    expect(rootStudioHtml).toContain('<meta name="google" content="notranslate" />');
    expect(rootStudioHtml).toContain('<link rel="canonical" href="https://huefy.tech/studio" />');
    expect(rootStudioHtml).toContain(
      '<meta property="og:url" content="https://huefy.tech/studio" />',
    );
    expect(rootStudioHtml).toContain(
      '<link rel="alternate" hreflang="x-default" href="https://huefy.tech/studio" />',
    );
    expect(rootStudioHtml).toContain('src="/assets/index-TEST123.js"');
    const rootStudioAlternates = [
      ...rootStudioHtml.matchAll(/rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g),
    ];
    expect(rootStudioAlternates).toHaveLength(7);

    const rootThemesHtml = readFileSync(path.join(outDir, "themes", "index.html"), "utf8");
    expect(rootThemesHtml).toContain('<html lang="en" translate="no" class="notranslate">');
    expect(rootThemesHtml).toContain('<meta name="google" content="notranslate" />');
    expect(rootThemesHtml).toContain('<link rel="canonical" href="https://huefy.tech/themes" />');
    expect(rootThemesHtml).toContain(
      '<meta property="og:url" content="https://huefy.tech/themes" />',
    );
    expect(rootThemesHtml).toContain('src="/assets/index-TEST123.js"');
    const rootThemesAlternates = [
      ...rootThemesHtml.matchAll(/rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g),
    ];
    expect(rootThemesAlternates).toHaveLength(0);

    const sitemap = readFileSync(result.sitemapPath, "utf8");
    expect(sitemap).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    expect(sitemap).toContain("<loc>https://huefy.tech/</loc>");
    expect(sitemap).toContain("<loc>https://huefy.tech/themes</loc>");
    expect(sitemap).toContain("<loc>https://huefy.tech/studio</loc>");
    for (const entry of SEO_LOCALES) {
      expect(sitemap).toContain(`<loc>https://huefy.tech/${entry.slug}</loc>`);
      expect(sitemap).toContain(`<loc>https://huefy.tech/${entry.slug}/studio</loc>`);
    }
    expect(buildSitemapXml("https://huefy.tech")).toBe(sitemap);
  });

  it("is idempotent when renderLocalizedHtml runs on already-localized HTML", () => {
    const base = readFileSync(path.resolve("index.html"), "utf8");
    const first = renderLocalizedHtml(base, {
      locale: "ko",
      surface: "landing",
      siteUrl: "https://huefy.tech",
    });
    const second = renderLocalizedHtml(first, {
      locale: "ko",
      surface: "landing",
      siteUrl: "https://huefy.tech",
    });
    expect(second).toBe(first);
    expect([...second.matchAll(/rel="canonical"/g)]).toHaveLength(1);
    expect([...second.matchAll(/application\/ld\+json/g)]).toHaveLength(1);
  });

  it("builds valid SoftwareApplication JSON-LD via shared seoMeta helper", () => {
    const jsonLd = buildSoftwareApplicationJsonLd("https://huefy.tech/", "ja");
    expect(jsonLd).toEqual({
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "Huefy",
      applicationCategory: "DeveloperApplication",
      operatingSystem: "Web, macOS, Windows, Linux",
      description: expect.stringContaining("OKLCH"),
      url: "https://huefy.tech/ja",
      image: "https://huefy.tech/og/ja.png",
      inLanguage: "ja",
      license: "https://opensource.org/licenses/MIT",
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
      },
    });
  });

  it("updates canonical, og:url, og:image, twitter:image, and og:locale via applyPageMeta", () => {
    type FakeElement = {
      tagName: string;
      attrs: Map<string, string>;
      setAttribute: (k: string, v: string) => void;
      getAttribute: (k: string) => string | null;
    };
    const elements: FakeElement[] = [];
    const makeElement = (tagName: string): FakeElement => {
      const attrs = new Map<string, string>();
      return {
        tagName,
        attrs,
        setAttribute: (k, v) => attrs.set(k, v),
        getAttribute: (k) => attrs.get(k) ?? null,
      };
    };

    const querySelector = (selector: string) => {
      const metaMatch = selector.match(/^meta\[(name|property)="([^"]+)"\]$/);
      if (metaMatch) {
        const [, attr, value] = metaMatch;
        return (
          elements.find((el) => el.tagName === "meta" && el.getAttribute(attr) === value) ?? null
        );
      }
      if (selector === 'link[rel="canonical"]') {
        return (
          elements.find((el) => el.tagName === "link" && el.getAttribute("rel") === "canonical") ??
          null
        );
      }
      return null;
    };

    const fakeDoc = {
      title: "",
      head: {
        querySelector,
        appendChild: (el: FakeElement) => {
          elements.push(el);
          return el;
        },
      },
      createElement: (tag: string) => makeElement(tag),
    };
    vi.stubGlobal("document", fakeDoc);

    applyPageMeta({
      title: "Huefy KO",
      description: "Korean description",
      canonicalUrl: "https://huefy.tech/ko",
      ogUrl: "https://huefy.tech/ko",
      ogImage: "https://huefy.tech/og/ko.png",
      ogLocale: "ko_KR",
    });

    expect(fakeDoc.title).toBe("Huefy KO");
    expect(querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      "https://huefy.tech/ko",
    );
    expect(querySelector('meta[property="og:url"]')?.getAttribute("content")).toBe(
      "https://huefy.tech/ko",
    );
    expect(querySelector('meta[property="og:image"]')?.getAttribute("content")).toBe(
      "https://huefy.tech/og/ko.png",
    );
    expect(querySelector('meta[name="twitter:image"]')?.getAttribute("content")).toBe(
      "https://huefy.tech/og/ko.png",
    );
    expect(querySelector('meta[property="og:locale"]')?.getAttribute("content")).toBe("ko_KR");
    expect(querySelector('meta[name="description"]')?.getAttribute("content")).toBe(
      "Korean description",
    );

    // Backwards-compatible two-field call preserves existing canonical/og:image/og:locale
    applyPageMeta({ title: "Updated Title", description: "Updated Description" });
    expect(fakeDoc.title).toBe("Updated Title");
    expect(querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      "https://huefy.tech/ko",
    );
    expect(querySelector('meta[property="og:locale"]')?.getAttribute("content")).toBe("ko_KR");
  });

  it("prioritizes URL locale prefix in loadLocale while preserving VS Code locale priority in loadDisplayLocale", () => {
    const store = new Map<string, string>([[LOCALE_STORAGE_KEY, "en"]]);
    vi.stubGlobal("window", {
      location: { pathname: "/ja/studio", search: "", hash: "" },
      navigator: { language: "en-US" },
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
      },
    });
    expect(loadLocale()).toBe("ja");

    vi.stubGlobal("document", {
      documentElement: {
        getAttribute: (attr: string) => (attr === "data-huefy-vscode-locale" ? "ko" : null),
      },
    });
    expect(loadDisplayLocale()).toBe("ko");
  });
});
