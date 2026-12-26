import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildFeedHref,
  buildHomeHref,
  buildProfileHref,
  buildStudioHref,
  buildThemeHref,
  LOCALE_URL_SLUGS,
  localeToUrlSlug,
  navigateProductHref,
  parseLocalePrefixFromPathname,
  parseProductRoute,
  replaceLocaleInPathname,
  resolveLegacyFeedCanonicalHref,
} from "../../../src/shared/infra/productRoute";

describe("product route parser", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses the feed as the default entry surface", () => {
    expect(parseProductRoute({ pathname: "/", search: "" })).toEqual({
      variant: "feed",
    });
  });

  it("keeps query routes as a compatibility path", () => {
    expect(parseProductRoute({ pathname: "/", search: "?v=studio" })).toEqual({
      variant: "studio",
    });
    expect(parseProductRoute({ pathname: "/anything", search: "?v=themes" })).toEqual({
      variant: "feed",
    });
    expect(parseProductRoute({ pathname: "/anything", search: "?v=feed" })).toEqual({
      variant: "feed",
    });
  });

  it("recognizes direct public paths for Vercel and browser readback", () => {
    expect(parseProductRoute({ pathname: "/studio", search: "" })).toEqual({
      variant: "studio",
    });
    expect(parseProductRoute({ pathname: "/themes", search: "" })).toEqual({
      variant: "feed",
    });
    expect(parseProductRoute({ pathname: "/feed", search: "" })).toEqual({
      variant: "feed",
    });
    expect(
      parseProductRoute({
        pathname: "/theme/47655817-ce3b-63b8-32a8-65a999668bc3",
        search: "",
      }),
    ).toEqual({
      variant: "theme",
      themeId: "47655817-ce3b-63b8-32a8-65a999668bc3",
    });
    expect(parseProductRoute({ pathname: "/profile/hanityx", search: "" })).toEqual({
      variant: "profile",
      handle: "hanityx",
    });
  });

  it("builds clean product hrefs as the canonical link surface", () => {
    expect(buildStudioHref()).toBe("/studio");
    expect(buildStudioHref("abc+123=/")).toBe("/studio?recipe=abc%2B123%3D%2F");
    expect(buildFeedHref()).toBe("/themes");
    expect(buildHomeHref()).toBe("/");
    expect(buildHomeHref("/huefy")).toBe("/huefy/");
    expect(buildThemeHref("47655817-ce3b-63b8-32a8-65a999668bc3")).toBe(
      "/theme/47655817-ce3b-63b8-32a8-65a999668bc3",
    );
    expect(buildProfileHref("hanityx")).toBe("/profile/hanityx");
  });

  it("normalizes legacy /feed and ?v=feed URLs to canonical /themes", () => {
    expect(resolveLegacyFeedCanonicalHref({ pathname: "/feed", search: "", hash: "" })).toBe(
      "/themes",
    );
    expect(
      resolveLegacyFeedCanonicalHref({ pathname: "/feed/", search: "?utm=1", hash: "#top" }),
    ).toBe("/themes?utm=1#top");
    expect(
      resolveLegacyFeedCanonicalHref({ pathname: "/", search: "?v=feed&sort=recent", hash: "" }),
    ).toBe("/themes?sort=recent");
    expect(
      resolveLegacyFeedCanonicalHref({ pathname: "/huefy/feed", search: "", hash: "" }, "/huefy"),
    ).toBe("/huefy/themes");
    expect(
      resolveLegacyFeedCanonicalHref({ pathname: "/themes", search: "", hash: "" }),
    ).toBeNull();
    expect(resolveLegacyFeedCanonicalHref({ pathname: "/", search: "", hash: "" })).toBeNull();
  });

  it("falls back to studio for unknown direct paths", () => {
    expect(parseProductRoute({ pathname: "/docs", search: "" })).toEqual({
      variant: "studio",
    });
  });

  it("falls back safely when SSR or tests provide a partial location stub", () => {
    expect(parseProductRoute({ search: "" })).toEqual({ variant: "feed" });
    expect(parseProductRoute({ pathname: "/studio" })).toEqual({ variant: "studio" });
  });

  it("intercepts plain same-origin product links for SPA navigation", () => {
    const preventDefault = vi.fn();
    const pushState = vi.fn();
    const dispatchEvent = vi.fn();
    const scrollTo = vi.fn();
    vi.stubGlobal("window", {
      location: {
        href: "https://huefy.test/themes",
        origin: "https://huefy.test",
        pathname: "/themes",
        search: "",
        hash: "",
      },
      history: { pushState },
      dispatchEvent,
      scrollTo,
    });

    const handled = navigateProductHref(
      {
        defaultPrevented: false,
        button: 0,
        metaKey: false,
        altKey: false,
        ctrlKey: false,
        shiftKey: false,
        preventDefault,
      },
      "/profile/huefy",
    );

    expect(handled).toBe(true);
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(pushState).toHaveBeenCalledWith(null, "", "/profile/huefy");
    expect(dispatchEvent.mock.calls.map(([event]) => event.type)).toEqual([
      "huefy:before-navigation",
      "huefy:route-change",
    ]);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "auto" });
  });

  it("leaves modified clicks and external links to the browser", () => {
    const preventDefault = vi.fn();
    vi.stubGlobal("window", {
      location: {
        href: "https://huefy.test/themes",
        origin: "https://huefy.test",
        pathname: "/themes",
        search: "",
        hash: "",
      },
      history: { pushState: vi.fn() },
      dispatchEvent: vi.fn(),
      scrollTo: vi.fn(),
    });

    expect(
      navigateProductHref(
        {
          defaultPrevented: false,
          button: 0,
          metaKey: true,
          altKey: false,
          ctrlKey: false,
          shiftKey: false,
          preventDefault,
        },
        "/profile/huefy",
      ),
    ).toBe(false);
    expect(
      navigateProductHref(
        {
          defaultPrevented: false,
          button: 0,
          metaKey: false,
          altKey: false,
          ctrlKey: false,
          shiftKey: false,
          preventDefault,
        },
        "https://example.com/",
      ),
    ).toBe(false);
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it("handles malformed percent-encoding in /theme/% and /profile/% without throwing URIError", () => {
    expect(parseProductRoute({ pathname: "/theme/%" })).toEqual({
      variant: "theme",
      themeId: undefined,
    });
    expect(parseProductRoute({ pathname: "/profile/%E0%A4%A" })).toEqual({
      variant: "profile",
      handle: undefined,
    });
    expect(parseProductRoute({ pathname: "/%" })).toEqual({
      variant: "feed",
    });
  });

  it("parses all 6 localized prefix routes and subroutes case-insensitively", () => {
    const cases = [
      ["en", "en"],
      ["zh-cn", "zh-CN"],
      ["zh-CN", "zh-CN"],
      ["es", "es"],
      ["pt-br", "pt-BR"],
      ["PT-BR", "pt-BR"],
      ["ja", "ja"],
      ["ko", "ko"],
    ] as const;

    for (const [slug, expectedLocale] of cases) {
      expect(parseLocalePrefixFromPathname(`/${slug}`)).toBe(expectedLocale);
      expect(parseLocalePrefixFromPathname(`/${slug}/studio`)).toBe(expectedLocale);
      expect(parseProductRoute({ pathname: `/${slug}` })).toEqual({
        variant: "feed",
        locale: expectedLocale,
      });
      expect(parseProductRoute({ pathname: `/${slug}/themes` })).toEqual({
        variant: "feed",
        locale: expectedLocale,
      });
      expect(parseProductRoute({ pathname: `/${slug}/studio` })).toEqual({
        variant: "studio",
        locale: expectedLocale,
      });
      expect(parseProductRoute({ pathname: `/${slug}/theme/titanium-ice` })).toEqual({
        variant: "theme",
        themeId: "titanium-ice",
        locale: expectedLocale,
      });
      expect(parseProductRoute({ pathname: `/${slug}/profile/hanityx` })).toEqual({
        variant: "profile",
        handle: "hanityx",
        locale: expectedLocale,
      });
    }

    expect(LOCALE_URL_SLUGS).toEqual({
      en: "en",
      "zh-CN": "zh-cn",
      es: "es",
      "pt-BR": "pt-br",
      ja: "ja",
      ko: "ko",
    });
    expect(localeToUrlSlug("zh-CN")).toBe("zh-cn");
    expect(localeToUrlSlug("pt-BR")).toBe("pt-br");
    expect(parseLocalePrefixFromPathname("/english")).toBeNull();
    expect(parseLocalePrefixFromPathname("/themes")).toBeNull();
    expect(parseLocalePrefixFromPathname("/huefy/ko/studio", "/huefy")).toBe("ko");
  });

  it("preserves active locale prefix for product hrefs while keeping explicit basePrefix canonical", () => {
    vi.stubGlobal("window", {
      location: { pathname: "/ko/studio", search: "", hash: "" },
    });

    expect(buildHomeHref()).toBe("/ko");
    expect(buildFeedHref()).toBe("/ko/themes");
    expect(buildStudioHref()).toBe("/ko/studio");
    expect(buildStudioHref("abc+123=/")).toBe("/ko/studio?recipe=abc%2B123%3D%2F");
    expect(buildThemeHref("titanium-ice")).toBe("/ko/theme/titanium-ice");
    expect(buildProfileHref("hanityx")).toBe("/ko/profile/hanityx");

    // Explicit basePrefix preserves backwards-compatible unprefixed output
    expect(buildHomeHref("/huefy")).toBe("/huefy/");
    expect(buildFeedHref("/huefy")).toBe("/huefy/themes");
    expect(buildStudioHref("abc", "/huefy")).toBe("/huefy/studio?recipe=abc");
    expect(buildThemeHref("titanium-ice", "")).toBe("/theme/titanium-ice");
    expect(buildThemeHref("titanium-ice", "/huefy")).toBe("/huefy/theme/titanium-ice");
    expect(buildProfileHref("hanityx", "/huefy")).toBe("/huefy/profile/hanityx");
  });

  it("replaces locale prefixes cleanly and leaves unprefixed paths untouched", () => {
    expect(replaceLocaleInPathname("/en", "ko")).toBe("/ko");
    expect(replaceLocaleInPathname("/en/", "zh-CN")).toBe("/zh-cn");
    expect(replaceLocaleInPathname("/zh-CN/studio", "ja")).toBe("/ja/studio");
    expect(replaceLocaleInPathname("/ko/themes", "pt-BR")).toBe("/pt-br/themes");
    expect(replaceLocaleInPathname("/huefy/ko/studio", "es", "/huefy")).toBe("/huefy/es/studio");
    expect(replaceLocaleInPathname("/", "ko")).toBe("/");
    expect(replaceLocaleInPathname("/studio", "ko")).toBe("/studio");
    expect(replaceLocaleInPathname("/themes", "ja")).toBe("/themes");
  });

  it("normalizes localized legacy /<locale>/feed routes to /<locale>/themes", () => {
    expect(resolveLegacyFeedCanonicalHref({ pathname: "/ko/feed", search: "", hash: "" })).toBe(
      "/ko/themes",
    );
    expect(
      resolveLegacyFeedCanonicalHref({ pathname: "/zh-CN/feed/", search: "?utm=1", hash: "#top" }),
    ).toBe("/zh-cn/themes?utm=1#top");
    expect(
      resolveLegacyFeedCanonicalHref({ pathname: "/ja", search: "?v=feed&sort=recent", hash: "" }),
    ).toBe("/ja/themes?sort=recent");
    expect(
      resolveLegacyFeedCanonicalHref({ pathname: "/huefy/pt-br/feed", search: "" }, "/huefy"),
    ).toBe("/huefy/pt-br/themes");
    expect(resolveLegacyFeedCanonicalHref({ pathname: "/ko/themes", search: "" })).toBeNull();
    expect(resolveLegacyFeedCanonicalHref({ pathname: "/ko", search: "" })).toBeNull();
  });
});
