import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderStaticThemeOgFallbackHtml } from "../../../scripts/build-static-theme-og.mjs";

const readVercelConfig = () => JSON.parse(readFileSync("vercel.json", "utf8"));

describe("Vercel config", () => {
  it("allows public indexing for the launch domain", () => {
    const index = readFileSync("index.html", "utf8");
    const robots = readFileSync("public/robots.txt", "utf8");

    expect(index).toContain('name="robots" content="index,follow"');
    expect(robots).toContain("User-agent: *");
    expect(robots).toContain("Allow: /");
    expect(robots).not.toContain("Disallow: /");
  });

  it("builds static SEO and OG assets against huefy.tech", () => {
    const config = readVercelConfig();

    expect(config.buildCommand).toContain("npm run build");
    expect(config.buildCommand).toContain("npm run seo:build -- --site-url https://huefy.tech");
    expect(config.buildCommand).toContain(
      "npm run og:static:build -- --limit 60 --site-url https://huefy.tech",
    );
    expect(config.buildCommand).not.toContain("hanityx.github.io");
    expect(config.buildCommand).not.toContain("github.io/huefy");
    expect(config.functions).toEqual({
      "api/theme-page.ts": { includeFiles: "dist/index.html" },
    });
  });

  it("serves direct product paths, localized routes, and dynamic theme SEO without a noindex header", () => {
    const config = readVercelConfig();

    expect(config.redirects).toEqual([
      { source: "/feed", destination: "/themes", permanent: true },
      {
        source: "/:locale(en|zh-cn|es|pt-br|ja|ko)/feed",
        destination: "/:locale/themes",
        permanent: true,
      },
    ]);
    expect(config.rewrites).toEqual([
      { source: "/sitemap-themes.xml", destination: "/api/sitemap-themes" },
      { source: "/themes", destination: "/themes/index.html" },
      { source: "/studio", destination: "/studio/index.html" },
      {
        source: "/:locale(en|zh-cn|es|pt-br|ja|ko)/themes",
        destination: "/:locale/index.html",
      },
      {
        source: "/:locale(en|zh-cn|es|pt-br|ja|ko)/theme/:id",
        destination: "/api/theme-page?id=:id",
      },
      {
        source: "/:locale(en|zh-cn|es|pt-br|ja|ko)/profile/:handle",
        destination: "/:locale/index.html",
      },
      { source: "/theme/:id", destination: "/api/theme-page?id=:id" },
      { source: "/profile/:handle", destination: "/?v=profile&handle=:handle" },
      { source: "/og/theme/:id", destination: "/og/theme/fallback.html" },
      { source: "/og/theme/:id/", destination: "/og/theme/fallback.html" },
    ]);
    for (const rewrite of config.rewrites as Array<{ source: string }>) {
      expect(rewrite.source).not.toMatch(/^\/api(\/|$)/);
      expect(rewrite.source).not.toBe("/(.*)");
      expect(rewrite.source).not.toBe("/feed");
      expect(rewrite.source).not.toBe("/design");
    }
    const headers = (config.headers ?? []) as Array<{
      source: string;
      headers: Array<{ key: string; value: string }>;
    }>;
    const expectedCsp =
      "default-src 'self'; script-src 'self' 'sha256-mSZJ26m1vbi5nEHyhe5b2tWXokcjujEAb1zOFc2fKAk='; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https://*.supabase.co https://*.ingest.us.sentry.io https://*.ingest.sentry.io https://*.ingest.de.sentry.io; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
    expect(headers).toEqual([
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: expectedCsp },
        ],
      },
    ]);
    for (const rule of headers) {
      for (const header of rule.headers) {
        expect(header.key.toLowerCase()).not.toBe("x-robots-tag");
        expect(header.value.toLowerCase()).not.toContain("noindex");
      }
    }
  });

  it("keeps the CSP script-src SHA-256 hash synchronized with the static OG fallback script", () => {
    const config = readVercelConfig();
    const headers = (config.headers ?? []) as Array<{
      source: string;
      headers: Array<{ key: string; value: string }>;
    }>;
    const csp = headers
      .flatMap((rule) => rule.headers)
      .find((header) => header.key === "Content-Security-Policy")?.value;
    expect(csp).toBeTruthy();

    const fallbackHtml = renderStaticThemeOgFallbackHtml("https://huefy.tech");
    const scriptMatches = [...fallbackHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    expect(scriptMatches).toHaveLength(1);
    const expectedHash = `sha256-${createHash("sha256").update(scriptMatches[0][1], "utf8").digest("base64")}`;

    const scriptSrc = csp!
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith("script-src "));
    expect(scriptSrc).toContain(`'${expectedHash}'`);
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");
  });
});
