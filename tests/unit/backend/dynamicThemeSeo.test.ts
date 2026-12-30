import { readFileSync } from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { lookupPublicTheme, type PublicApiResponse } from "../../../api/_lib/themeLookup";
import { OG_PNG_HEIGHT, OG_PNG_WIDTH, renderThemeOgPng } from "../../../api/_lib/themeOgPng";
import { createThemeSitemapHandler } from "../../../api/sitemap-themes";
import { createThemeOgHandler } from "../../../api/theme-og";
import { createThemePageHandler } from "../../../api/theme-page";

const LIVE_THEME_ID = "4f7f15d4-52d8-4e62-8f38-fb6f16d38a21";
const DELETED_THEME_ID = "7b2298a1-33c7-4c11-9a8d-2c44d8f9e012";

const BASE_ENV = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "public-anon-key",
  HUEFY_SITE_URL: "https://huefy.tech",
};

const SAMPLE_SHELL_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/png" href="/favicon.png" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="index,follow" />
    <title>Huefy — color workbench for editor themes</title>
    <meta
      name="description"
      content="Choose one OKLCH hue and generate a coherent 14-color theme."
    />
    <link rel="canonical" href="https://huefy.tech/" />
    <link rel="alternate" hreflang="en" href="https://huefy.tech/en" />
    <link rel="alternate" hreflang="ko" href="https://huefy.tech/ko" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="https://huefy.tech/" />
    <meta property="og:site_name" content="Huefy" />
    <meta property="og:title" content="Huefy — color workbench for editor themes" />
    <meta property="og:description" content="Default site OG description." />
    <meta property="og:image" content="https://huefy.tech/huefy-icon.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="Huefy — color workbench for editor themes" />
    <meta name="twitter:description" content="Default Twitter description." />
    <meta name="twitter:image" content="https://huefy.tech/huefy-icon.png" />
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite"}</script>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/assets/index.js"></script>
  </body>
</html>`;

const makeResponse = () => {
  const headers: Record<string, string> = {};
  const chunks: Buffer[] = [];
  const res: PublicApiResponse = {
    statusCode: 0,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    end(chunk) {
      if (chunk === undefined) return;
      if (typeof chunk === "string") {
        chunks.push(Buffer.from(chunk, "utf8"));
      } else {
        chunks.push(Buffer.from(chunk));
      }
    },
  };
  return {
    res,
    headers,
    buffer: () => Buffer.concat(chunks),
    text: () => Buffer.concat(chunks).toString("utf8"),
    json: () => JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>,
  };
};

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

const computeCrc32 = (bytes: Uint8Array): number => {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
};

const parsePngChunks = (png: Uint8Array) => {
  expect(Array.from(png.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunks: Array<{ type: string; data: Uint8Array }> = [];
  let offset = 8;

  while (offset < png.byteLength) {
    const length = view.getUint32(offset, false);
    const typeBytes = png.subarray(offset + 4, offset + 8);
    const type = Buffer.from(typeBytes).toString("ascii");
    const data = png.subarray(offset + 8, offset + 8 + length);
    const expectedCrc = view.getUint32(offset + 8 + length, false);
    const actualCrc = computeCrc32(png.subarray(offset + 4, offset + 8 + length));
    expect(actualCrc).toBe(expectedCrc);
    chunks.push({ type, data });
    offset += 12 + length;
  }

  expect(offset).toBe(png.byteLength);
  return chunks;
};

const decodePngRgbPixel = (png: Uint8Array, x: number, y: number): [number, number, number] => {
  const chunks = parsePngChunks(png);
  const ihdr = chunks.find((chunk) => chunk.type === "IHDR");
  expect(ihdr).toBeDefined();
  const ihdrView = new DataView(ihdr!.data.buffer, ihdr!.data.byteOffset, ihdr!.data.byteLength);
  const width = ihdrView.getUint32(0, false);
  const height = ihdrView.getUint32(4, false);
  const idat = Buffer.concat(
    chunks.filter((chunk) => chunk.type === "IDAT").map((chunk) => chunk.data),
  );
  const raw = inflateSync(idat);
  const stride = width * 3;
  expect(raw.byteLength).toBe(height * (1 + stride));

  const rowOffset = y * (1 + stride);
  const filter = raw[rowOffset];
  const recon = new Uint8Array(stride);
  for (let i = 0; i < stride; i += 1) {
    const filt = raw[rowOffset + 1 + i];
    if (filter === 0) {
      recon[i] = filt;
    } else if (filter === 1) {
      const left = i >= 3 ? recon[i - 3] : 0;
      recon[i] = (filt + left) & 0xff;
    } else {
      throw new Error(`Unexpected PNG filter type: ${filter}`);
    }
  }
  return [recon[x * 3], recon[x * 3 + 1], recon[x * 3 + 2]];
};

const makeLiveRow = (overrides: Record<string, unknown> = {}) => ({
  id: LIVE_THEME_ID,
  handle: "@studio_dev",
  name: "Coral <Pulse>",
  recipe: {
    schema: 1,
    name: "Coral <Pulse>",
    hue: 18,
    mood: "bold",
    appearance: "dark",
    seed: 2131883,
    overrides: {
      background: "#161114",
      foreground: "#f0e5e7",
      keyword: "#ff8c73",
      string: "#9ee6b8",
    },
  },
  parent_id: null,
  install_count: 42,
  like_count: 19,
  created_at: "2026-12-19T08:30:00Z",
  ...overrides,
});

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("api/_lib/themeOgPng — zero-dependency 1200x630 PNG renderer", () => {
  it("generates a valid 1200x630 RGB PNG with verified CRCs and distinct dark vs light output", async () => {
    const darkLookup = await lookupPublicTheme("slate-studio");
    const lightLookup = await lookupPublicTheme("mineral-paper");
    expect(darkLookup.status).toBe("found");
    expect(lightLookup.status).toBe("found");
    if (darkLookup.status !== "found" || lightLookup.status !== "found") return;

    const darkPng = renderThemeOgPng(darkLookup.theme.palette);
    const lightPng = renderThemeOgPng(lightLookup.theme.palette);

    const darkChunks = parsePngChunks(darkPng);
    expect(darkChunks[0].type).toBe("IHDR");
    expect(darkChunks[darkChunks.length - 1].type).toBe("IEND");

    const ihdr = new DataView(
      darkChunks[0].data.buffer,
      darkChunks[0].data.byteOffset,
      darkChunks[0].data.byteLength,
    );
    expect(ihdr.getUint32(0, false)).toBe(OG_PNG_WIDTH);
    expect(ihdr.getUint32(4, false)).toBe(OG_PNG_HEIGHT);
    expect(darkChunks[0].data[8]).toBe(8); // 8-bit depth
    expect(darkChunks[0].data[9]).toBe(2); // RGB truecolor

    expect(Buffer.compare(darkPng, lightPng)).not.toBe(0);

    // Sample open editor canvas pixel inside the card to verify dark vs light background fidelity.
    const darkBgPixel = decodePngRgbPixel(darkPng, 920, 480);
    const lightBgPixel = decodePngRgbPixel(lightPng, 920, 480);
    expect(darkBgPixel[0] + darkBgPixel[1] + darkBgPixel[2]).toBeLessThan(120);
    expect(lightBgPixel[0] + lightBgPixel[1] + lightBgPixel[2]).toBeGreaterThan(680);
  });
});

describe("api/_lib/themeLookup", () => {
  it("resolves curated catalog slugs locally without calling Supabase", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const result = await lookupPublicTheme("titanium-ice", {
      env: BASE_ENV,
      fetchImpl: fetchMock,
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.status).toBe("found");
    if (result.status !== "found") return;
    expect(result.theme.id).toBe("titanium-ice");
    expect(result.theme.name).toBe("Titanium Ice");
    expect(result.theme.handle).toBe("huefy");
    expect(result.theme.appearance).toBe("dark");
    expect(result.theme.palette.background).toBe("#08090c");
  });

  it("rejects malformed and traversal ids as invalid without calling Supabase", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    for (const badId of ["", "../etc/passwd", "<script>", "Slate-Studio", "a", "bad id"]) {
      const result = await lookupPublicTheme(badId, { env: BASE_ENV, fetchImpl: fetchMock });
      expect(result.status).toBe("invalid");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("queries public anon theme_detail RPC for live UUIDs and returns upstream_error on timeout", async () => {
    const hangingFetch: typeof fetch = vi.fn(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );

    const timedOut = await lookupPublicTheme(LIVE_THEME_ID, {
      env: BASE_ENV,
      fetchImpl: hangingFetch,
      timeoutMs: 15,
    });
    expect(timedOut.status).toBe("upstream_error");
  });
});

describe("api/theme-og handler", () => {
  it("returns 200 image/png with cache headers for a live UUID theme", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([makeLiveRow()]));
    const handler = createThemeOgHandler({ env: BASE_ENV, fetchImpl: fetchMock });
    const out = makeResponse();

    await handler({ method: "GET", query: { id: LIVE_THEME_ID } }, out.res);

    expect(out.res.statusCode).toBe(200);
    expect(out.headers["content-type"]).toBe("image/png");
    expect(out.headers["cache-control"]).toBe(
      "public, max-age=60, s-maxage=300, stale-while-revalidate=600",
    );
    expect(out.headers["x-content-type-options"]).toBe("nosniff");
    expect(Number(out.headers["content-length"])).toBe(out.buffer().byteLength);

    const chunks = parsePngChunks(out.buffer());
    expect(chunks[0].type).toBe("IHDR");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://example.supabase.co/rest/v1/rpc/theme_detail",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          apikey: "public-anon-key",
          Authorization: "Bearer public-anon-key",
        }),
        body: JSON.stringify({ theme: LIVE_THEME_ID }),
      }),
    );
  });

  it("returns 200 image/png for curated catalog slugs and empty body on HEAD", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const handler = createThemeOgHandler({ env: BASE_ENV, fetchImpl: fetchMock });

    const getOut = makeResponse();
    await handler({ method: "GET", url: "/api/theme-og?id=mineral-paper" }, getOut.res);
    expect(getOut.res.statusCode).toBe(200);
    expect(getOut.headers["content-type"]).toBe("image/png");
    parsePngChunks(getOut.buffer());

    const headOut = makeResponse();
    await handler({ method: "HEAD", url: "/api/theme-og?id=mineral-paper" }, headOut.res);
    expect(headOut.res.statusCode).toBe(200);
    expect(headOut.headers["content-type"]).toBe("image/png");
    expect(Number(headOut.headers["content-length"])).toBe(getOut.buffer().byteLength);
    expect(headOut.buffer().byteLength).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 404 JSON with no-store for deleted, missing, or invalid ids", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([]));
    const handler = createThemeOgHandler({ env: BASE_ENV, fetchImpl: fetchMock });

    for (const id of [DELETED_THEME_ID, "nonexistent-slug", "../bad"]) {
      const out = makeResponse();
      await handler({ method: "GET", query: { id } }, out.res);
      expect(out.res.statusCode).toBe(404);
      expect(out.headers["cache-control"]).toBe("no-store");
      expect(out.json()).toEqual({ error: "not_found" });
    }
  });

  it("returns 503 with no-store on upstream Supabase errors and 405 for POST", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ error: "boom" }, 500));
    const handler = createThemeOgHandler({ env: BASE_ENV, fetchImpl: fetchMock });

    const errOut = makeResponse();
    await handler({ method: "GET", query: { id: LIVE_THEME_ID } }, errOut.res);
    expect(errOut.res.statusCode).toBe(503);
    expect(errOut.headers["cache-control"]).toBe("no-store");

    const postOut = makeResponse();
    await handler({ method: "POST", query: { id: "slate-studio" } }, postOut.res);
    expect(postOut.res.statusCode).toBe(405);
    expect(postOut.headers.allow).toBe("GET, HEAD");
  });
});

describe("api/theme-page handler", () => {
  it("renders 200 HTML with escaped title, meta tags, canonical, OG PNG, and safe JSON-LD", async () => {
    const hostileName = "Coral <Pulse> </script><script>alert(1)</script> $&";
    const hostileHandle = 'dev<script>&"x\u202e';
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse([
        makeLiveRow({
          name: hostileName,
          handle: hostileHandle,
          recipe: {
            schema: 1,
            name: hostileName,
            hue: 18,
            mood: "bold",
            appearance: "dark",
            seed: 42,
          },
        }),
      ]),
    );
    const handler = createThemePageHandler({
      env: BASE_ENV,
      fetchImpl: fetchMock,
      readShellHtml: () => SAMPLE_SHELL_HTML,
    });
    const out = makeResponse();

    await handler({ method: "GET", query: { id: LIVE_THEME_ID } }, out.res);

    expect(out.res.statusCode).toBe(200);
    expect(out.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(out.headers["cache-control"]).toBe(
      "public, max-age=0, s-maxage=60, stale-while-revalidate=300",
    );

    const html = out.text();
    // Escaped title & description, preserving literal $& without String.replace corruption.
    expect(html).toContain(
      "<title>Coral &lt;Pulse&gt; &lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt; $&amp; by @dev&lt;script&gt;&amp;&quot;x — Huefy</title>",
    );
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).not.toContain("\u202e");

    // Canonical, OG PNG, Twitter card, and no duplicate head tags.
    expect(html).toContain(
      `<link rel="canonical" href="https://huefy.tech/theme/${LIVE_THEME_ID}" />`,
    );
    expect(html).toContain(
      `<meta property="og:image" content="https://huefy.tech/api/theme-og?id=${LIVE_THEME_ID}" />`,
    );
    expect(html).toContain('<meta property="og:image:width" content="1200" />');
    expect(html).toContain('<meta property="og:image:height" content="630" />');
    expect(html).toContain('<meta property="og:image:type" content="image/png" />');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(html.match(/<title>/g)?.length).toBe(1);
    expect(html.match(/rel="canonical"/g)?.length).toBe(1);
    expect(html.match(/property="og:image"/g)?.length).toBe(1);
    expect(html.match(/application\/ld\+json/g)?.length).toBe(1);
    expect(html).not.toContain('hreflang="ko"');

    // JSON-LD safely escapes </script> and parses cleanly as CreativeWork.
    const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(ldMatch).not.toBeNull();
    const rawJsonLd = ldMatch![1];
    expect(rawJsonLd).not.toContain("</script>");
    expect(rawJsonLd).not.toContain("<script>");

    const parsedLd = JSON.parse(rawJsonLd) as Record<string, unknown>;
    expect(parsedLd["@context"]).toBe("https://schema.org");
    expect(parsedLd["@type"]).toBe("CreativeWork");
    expect(parsedLd.name).toBe(hostileName);
    expect(parsedLd.url).toBe(`https://huefy.tech/theme/${LIVE_THEME_ID}`);
    expect(parsedLd.image).toBe(`https://huefy.tech/api/theme-og?id=${LIVE_THEME_ID}`);
    expect(parsedLd.author).toEqual({ "@type": "Person", name: '@dev<script>&"x' });
    expect(parsedLd.isPartOf).toEqual({
      "@type": "WebSite",
      name: "Huefy",
      url: "https://huefy.tech",
    });

    // SPA shell body preserved intact.
    expect(html).toContain('<div id="root"></div>');
    expect(html).toContain('<script type="module" src="/assets/index.js"></script>');
  });

  it("renders 200 HTML for curated catalog slugs with light appearance metadata", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const handler = createThemePageHandler({
      env: BASE_ENV,
      fetchImpl: fetchMock,
      readShellHtml: () => SAMPLE_SHELL_HTML,
    });
    const out = makeResponse();

    await handler({ method: "GET", url: "/theme/mineral-paper?id=mineral-paper" }, out.res);

    expect(out.res.statusCode).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
    const html = out.text();
    expect(html).toContain("<title>Mineral Paper by @huefy — Huefy</title>");
    expect(html).toContain("OKLCH light editor theme by @huefy");
    expect(html).toContain('href="https://huefy.tech/theme/mineral-paper"');
    expect(html).toContain('content="https://huefy.tech/api/theme-og?id=mineral-paper"');
  });

  it("returns 404 with noindex,nofollow and zero leaked metadata for deleted or invalid themes", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([]));
    const handler = createThemePageHandler({
      env: BASE_ENV,
      fetchImpl: fetchMock,
      readShellHtml: () => SAMPLE_SHELL_HTML,
    });

    for (const id of [DELETED_THEME_ID, "does-not-exist", "<bad>"]) {
      const out = makeResponse();
      await handler({ method: "GET", query: { id } }, out.res);

      expect(out.res.statusCode).toBe(404);
      expect(out.headers["cache-control"]).toBe("no-store");
      const html = out.text();
      expect(html).toContain('<meta name="robots" content="noindex,nofollow" />');
      expect(html).not.toContain('content="index,follow"');
      expect(html).toContain("<title>Theme not found — Huefy</title>");
      expect(html).not.toContain("og:image");
      expect(html).not.toContain("og:title");
      expect(html).not.toContain('rel="canonical"');
      expect(html).not.toContain("application/ld+json");
      expect(html).not.toContain(DELETED_THEME_ID);
      expect(html).toContain('<div id="root"></div>');
    }
  });

  it("falls back to 200 neutral SPA shell with no-store when Supabase temporarily fails", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new Error("network down"));
    const handler = createThemePageHandler({
      env: BASE_ENV,
      fetchImpl: fetchMock,
      readShellHtml: () => SAMPLE_SHELL_HTML,
    });
    const out = makeResponse();

    await handler({ method: "GET", query: { id: LIVE_THEME_ID } }, out.res);

    expect(out.res.statusCode).toBe(200);
    expect(out.headers["cache-control"]).toBe("no-store");
    const html = out.text();
    expect(html).not.toContain("noindex");
    expect(html).toContain('<div id="root"></div>');
  });

  it("preserves browser auto-translate opt-out attributes from the SPA shell", async () => {
    const handler = createThemePageHandler({
      env: BASE_ENV,
      readShellHtml: () => readFileSync(path.resolve("index.html"), "utf8"),
    });
    const out = makeResponse();

    await handler({ method: "GET", url: "/theme/mineral-paper?id=mineral-paper" }, out.res);

    expect(out.res.statusCode).toBe(200);
    const html = out.text();
    expect(html).toContain('<html lang="en" translate="no" class="notranslate">');
    expect(html).toContain('<meta name="google" content="notranslate" />');
  });

  it("handles HEAD with empty body and rejects POST with 405", async () => {
    const handler = createThemePageHandler({
      env: BASE_ENV,
      readShellHtml: () => SAMPLE_SHELL_HTML,
    });

    const headOut = makeResponse();
    await handler({ method: "HEAD", query: { id: "slate-studio" } }, headOut.res);
    expect(headOut.res.statusCode).toBe(200);
    expect(headOut.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(headOut.buffer().byteLength).toBe(0);

    const postOut = makeResponse();
    await handler({ method: "POST", query: { id: "slate-studio" } }, postOut.res);
    expect(postOut.res.statusCode).toBe(405);
    expect(postOut.headers.allow).toBe("GET, HEAD");
  });
});

describe("api/sitemap-themes handler", () => {
  const makeUuid = (index: number): string =>
    `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;

  it("cursor-paginates live feed_ranked rows and emits valid XML sitemap", async () => {
    const page1 = Array.from({ length: 50 }, (_, idx) => ({
      id: makeUuid(idx + 1),
      created_at: `2026-12-19T10:${String(59 - idx).padStart(2, "0")}:00Z`,
      rank_score: 0,
    }));
    const page2 = [
      { id: makeUuid(51), created_at: "2026-12-19T09:05:00Z", rank_score: 0 },
      { id: "not-a-valid-uuid", created_at: "2026-12-19T09:04:00Z", rank_score: 0 },
      { id: makeUuid(52), created_at: "2026-12-19T09:03:00Z", rank_score: 0 },
    ];

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(page1))
      .mockResolvedValueOnce(jsonResponse(page2));

    const handler = createThemeSitemapHandler({ env: BASE_ENV, fetchImpl: fetchMock });
    const out = makeResponse();

    await handler({ method: "GET", url: "/sitemap-themes.xml" }, out.res);

    expect(out.res.statusCode).toBe(200);
    expect(out.headers["content-type"]).toBe("application/xml; charset=utf-8");
    expect(out.headers["cache-control"]).toBe("public, s-maxage=300, stale-while-revalidate=600");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const secondCallBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as Record<
      string,
      unknown
    >;
    expect(secondCallBody).toMatchObject({
      feed_sort: "Recent",
      result_limit: 50,
      cursor_id: makeUuid(50),
      cursor_created_at: "2026-12-19T10:10:00Z",
      cursor_score: 0,
    });

    const xml = out.text();
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml).toContain(
      `<url><loc>https://huefy.tech/theme/${makeUuid(1)}</loc><lastmod>2026-12-19T10:59:00.000Z</lastmod></url>`,
    );
    expect(xml).toContain(
      `<url><loc>https://huefy.tech/theme/${makeUuid(52)}</loc><lastmod>2026-12-19T09:03:00.000Z</lastmod></url>`,
    );
    expect(xml).not.toContain("not-a-valid-uuid");
    expect(xml.match(/<url>/g)?.length).toBe(52);
  });

  it("caps live sitemap output at 500 entries across 10 pages max", async () => {
    let counter = 0;
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => {
      const rows = Array.from({ length: 50 }, () => {
        counter += 1;
        return {
          id: makeUuid(counter),
          created_at: new Date(Date.UTC(2026, 11, 19, 12, 0, 0) - counter * 1000).toISOString(),
          rank_score: 0,
        };
      });
      return jsonResponse(rows);
    });

    const handler = createThemeSitemapHandler({ env: BASE_ENV, fetchImpl: fetchMock });
    const out = makeResponse();

    await handler({ method: "GET" }, out.res);

    expect(out.res.statusCode).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(10);
    expect(out.text().match(/<url>/g)?.length).toBe(500);
  });

  it("XML-escapes special characters in siteUrl and falls back cleanly when env is unset or upstream fails", async () => {
    const unsetHandler = createThemeSitemapHandler({
      env: { HUEFY_SITE_URL: "https://huefy.tech/app&preview" },
    });
    const unsetOut = makeResponse();
    await unsetHandler({ method: "GET" }, unsetOut.res);

    expect(unsetOut.res.statusCode).toBe(200);
    expect(unsetOut.headers["content-type"]).toBe("application/xml; charset=utf-8");
    expect(unsetOut.headers["cache-control"]).toBe("no-store");
    const unsetXml = unsetOut.text();
    expect(unsetXml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(unsetXml).toContain("<loc>https://huefy.tech/app&amp;preview/theme/slate-studio</loc>");
    expect(unsetXml).not.toContain("&preview");

    const failingFetch = vi.fn<typeof fetch>().mockRejectedValue(new Error("timeout"));
    const errHandler = createThemeSitemapHandler({ env: BASE_ENV, fetchImpl: failingFetch });
    const errOut = makeResponse();
    await errHandler({ method: "GET" }, errOut.res);

    expect(errOut.res.statusCode).toBe(200);
    expect(errOut.headers["cache-control"]).toBe("no-store");
    expect(errOut.text()).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(errOut.text()).toContain("</urlset>");
  });

  it("supports HEAD and rejects POST with 405", async () => {
    const handler = createThemeSitemapHandler({ env: {} });

    const headOut = makeResponse();
    await handler({ method: "HEAD" }, headOut.res);
    expect(headOut.res.statusCode).toBe(200);
    expect(headOut.headers["content-type"]).toBe("application/xml; charset=utf-8");
    expect(headOut.buffer().byteLength).toBe(0);

    const postOut = makeResponse();
    await handler({ method: "POST" }, postOut.res);
    expect(postOut.res.statusCode).toBe(405);
    expect(postOut.headers.allow).toBe("GET, HEAD");
  });
});
