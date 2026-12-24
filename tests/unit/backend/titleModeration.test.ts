import { describe, expect, it } from "vitest";
import { moderateAuthorHandle, moderateThemeTitle } from "../../../api/_lib/titleModeration";
import { FEED_CATALOG_ITEMS } from "../../../src/shared/domain/feedCatalog";
import { famousThemes } from "../../../src/shared/model/famousThemes";

describe("api/_lib/titleModeration — moderateThemeTitle", () => {
  it("allows all 108 FEED_CATALOG_ITEMS names with zero false positives", () => {
    expect(FEED_CATALOG_ITEMS.length).toBe(108);
    const rejected: Array<{ id: string; name: string | undefined; code: string }> = [];

    for (const item of FEED_CATALOG_ITEMS) {
      const result = moderateThemeTitle(item.recipe.name);
      if (!result.ok) {
        rejected.push({ id: item.id, name: item.recipe.name, code: result.code });
      }
    }

    expect(rejected).toEqual([]);
  });

  it("allows all ASCII famousThemes labels and rejects accented or parenthesized names with invalid_title", () => {
    expect(famousThemes.length).toBeGreaterThan(0);
    const asciiAllowed = /^[A-Za-z0-9 .+-]+$/;
    const unexpected: Array<{ id: string; value: string; expectedOk: boolean; result: unknown }> =
      [];

    for (const theme of famousThemes) {
      const parsed = JSON.parse(theme.json) as { name?: string };
      for (const candidate of [theme.label, parsed.name].filter(
        (v): v is string => typeof v === "string",
      )) {
        const expectedOk = asciiAllowed.test(candidate);
        const result = moderateThemeTitle(candidate);
        if (result.ok !== expectedOk) {
          unexpected.push({ id: theme.id, value: candidate, expectedOk, result });
        }
        if (!expectedOk && (result.ok || result.code !== "invalid_title")) {
          unexpected.push({ id: theme.id, value: candidate, expectedOk, result });
        }
      }
    }

    expect(unexpected).toEqual([]);
  });

  it("allows legitimate English developer, version, and color theme titles", () => {
    const validTitles = [
      "Nord 2.0",
      "Next.js",
      "C++ Dark",
      "Tokyo Night",
      "VS Code Dark+",
      "Classic",
      "Brass",
      "Cockpit",
      "Fjord Mist",
      "Flat Dark",
      "Nord 5",
      "Theme 55",
      "Dark Bar",
      "Midnight No. 1",
      "Claire Dark",
      "Shiitake Warm",
      "Watt Dark",
      "Pawn Light",
      "Nob Mono",
      "Cox Studio",
      "a1",
    ];

    for (const title of validTitles) {
      expect(moderateThemeTitle(title), `expected "${title}" to pass`).toEqual({
        ok: true,
        title,
      });
    }
  });

  it("collapses internal whitespace and trims ASCII titles", () => {
    expect(moderateThemeTitle("  Midnight   Cobalt  ")).toEqual({
      ok: true,
      title: "Midnight Cobalt",
    });
    expect(moderateThemeTitle("  Nord   2.0 ")).toEqual({
      ok: true,
      title: "Nord 2.0",
    });
  });

  it("strictly rejects Korean, CJK, Cyrillic, emoji, accented chars, and disallowed symbols with invalid_title", () => {
    const nonAsciiOrDisallowed: string[] = [
      "새벽 파인",
      "새벽 코딩",
      "씨발",
      "ㅅㅂ",
      "ダーク",
      "クソ テーマ",
      "中文主题",
      "他妈的",
      "Кириллица",
      "блядь",
      "🎨 Neon",
      "✨ Dark",
      "Rosé Pine",
      "  Rose\u0301   Pine  ",
      "Catppuccin Frappé",
      "ƒuck",
      "<script>alert(1)</script>",
      "<b>Nord</b>",
      "Dark < Light",
      "Dark > Light",
      "`Nord Dark`",
      "＜script＞",
      "[Click](https://evil.com)",
      "[Theme](promo)",
      "@myhandle",
      "by @creator",
      "user@example.com",
      "\uFF20handle",
      "https://evil.com",
      "http://spam.org",
      "javascript:alert(1)",
      "evil\uFF0Ecom",
      "evil\u3002com",
      "Nord_Dark",
      "Nord!",
      "Dark+ (default dark)",
    ];

    for (const input of nonAsciiOrDisallowed) {
      expect(moderateThemeTitle(input), `expected ${JSON.stringify(input)} to fail`).toEqual({
        ok: false,
        code: "invalid_title",
      });
    }
  });

  it("rejects non-strings, too-short, too-long, >128 byte, numeric-only, repeated, and low-alnum titles with invalid_title", () => {
    const invalidInputs: unknown[] = [
      null,
      undefined,
      123,
      {},
      "",
      " ",
      "a",
      "  a  ",
      "---",
      "a+",
      "C++",
      "--a--",
      "1234",
      "2026",
      "192.168.1.1",
      "a".repeat(33),
      "a".repeat(129),
      "한".repeat(45), // > 128 UTF-8 bytes
      "aaaaaa",
      "Nord ------",
      "Dark 111111",
    ];

    for (const input of invalidInputs) {
      expect(moderateThemeTitle(input), `expected ${JSON.stringify(input)} to fail`).toEqual({
        ok: false,
        code: "invalid_title",
      });
    }
  });

  it("rejects raw control, bidi override, and zero-width invisible chars before normalization", () => {
    const sneakyInputs = [
      "Nord\u0000Dark",
      "Nord\nDark",
      "Nord\rDark",
      "Nord\tDark",
      "Nord\u007FDark",
      "Nord\u0085Dark",
      "Nord\u200BDark",
      "Nord\u200CDark",
      "Nord\u200DDark",
      "Nord\u2060Dark",
      "\uFEFFNord Dark",
      "Nord\u200EDark",
      "Nord\u200FDark",
      "Nord\u202EDark",
      "Nord\u2066Dark",
      "Nord\u2069Dark",
    ];

    for (const input of sneakyInputs) {
      expect(moderateThemeTitle(input), `expected ${JSON.stringify(input)} to fail`).toEqual({
        ok: false,
        code: "invalid_title",
      });
    }
  });

  it("blocks ASCII domains, abuse TLDs, shorteners, www prefixes, and IPv4 literals with title_not_allowed", () => {
    const blockedLinks = [
      "www.example.com",
      "www.promo",
      "evil.com",
      "my-promo.io",
      "theme.dev",
      "shop.kr",
      "discord.gg",
      "t.me",
      "bit.ly",
      "linktr.ee",
      "Theme 10.0.0.1",
      "Server 192.168.1.1",
    ];

    for (const input of blockedLinks) {
      expect(moderateThemeTitle(input), `expected "${input}" to be blocked`).toEqual({
        ok: false,
        code: "title_not_allowed",
      });
    }
  });

  it("blocks English profanity, leetspeak, and spaced letter-runs without leaking matched rule", () => {
    const profaneTitles = [
      "fuck",
      "Dark Fuck",
      "f4ck",
      "sh1t",
      "5h1t",
      "b1tch",
      "a55hole",
      "c0ck",
      "f.u.c.k",
      "f u c k",
      "f-u-c-k",
      "f+u+c+k",
      "F U C K",
      "s.h.1.t",
      "dark+shit",
    ];

    for (const input of profaneTitles) {
      const result = moderateThemeTitle(input);
      expect(result, `expected "${input}" to be blocked`).toEqual({
        ok: false,
        code: "title_not_allowed",
      });
      expect(Object.keys(result).sort()).toEqual(["code", "ok"]);
    }
  });
});

describe("api/_lib/titleModeration — moderateAuthorHandle", () => {
  it("uses the reserved official @huefy handle across all 108 catalog themes while blocking public spoofing", () => {
    expect(FEED_CATALOG_ITEMS.length).toBe(108);
    for (const item of FEED_CATALOG_ITEMS) {
      expect(item.handle).toBe("huefy");
    }
    expect(moderateAuthorHandle("huefy")).toEqual({
      ok: false,
      code: "handle_not_allowed",
    });
  });

  it("defaults blank, omitted, null, or bare-@ handles to community", () => {
    for (const blank of [undefined, null, "", "   ", "@", "  @  "]) {
      expect(moderateAuthorHandle(blank), `expected ${JSON.stringify(blank)} -> community`).toEqual(
        {
          ok: true,
          handle: "community",
        },
      );
    }
  });

  it("normalizes optional leading @ and uppercase ASCII into lowercase handles", () => {
    const validCases: Array<[string, string]> = [
      ["@Alice.One", "alice.one"],
      ["  @User_01  ", "user_01"],
      ["hanityx", "hanityx"],
      ["maker.one", "maker.one"],
      ["author.two", "author.two"],
      ["theme_user-01", "theme_user-01"],
      ["ab", "ab"],
      ["a".repeat(24), "a".repeat(24)],
      ["cockpit.dev", "cockpit.dev"],
      ["art.me", "art.me"],
      ["user.comm", "user.comm"],
    ];

    for (const [input, expected] of validCases) {
      expect(moderateAuthorHandle(input), `expected "${input}" -> "${expected}"`).toEqual({
        ok: true,
        handle: expected,
      });
    }
  });

  it("rejects non-strings, >64 bytes, control/bidi/zero-width, malformed, non-ASCII, and symbol handles with invalid_handle", () => {
    const invalidHandles: unknown[] = [
      123,
      {},
      [],
      true,
      "a",
      "@a",
      "a".repeat(25),
      "a".repeat(65),
      "한".repeat(22), // > 64 UTF-8 bytes
      "한글",
      "alex한",
      "ダーク",
      "🎨dev",
      "alex dev",
      "alex!",
      "alex+dev",
      "alex@dev",
      "@@alex",
      ".alex",
      "alex.",
      "_alex",
      "alex_",
      "-alex",
      "alex-",
      "alex..dev",
      "alex\u0000dev",
      "alex\ndev",
      "alex\tdev",
      "\n",
      "alex\u200Bdev",
      "alex\u202Edev",
      "\uFEFFalex",
    ];

    for (const input of invalidHandles) {
      expect(moderateAuthorHandle(input), `expected ${JSON.stringify(input)} to fail`).toEqual({
        ok: false,
        code: "invalid_handle",
      });
    }
  });

  it("rejects reserved system and platform handles with handle_not_allowed", () => {
    const reserved = [
      "admin",
      "@Admin",
      "administrator",
      "root",
      "support",
      "staff",
      "mod",
      "moderator",
      "official",
      "huefy",
      "@HUEFY",
      "system",
      "security",
      "help",
      "privacy",
      "community",
      "@community",
      "anonymous",
      "anon",
      "studio",
      "themes",
      "feed",
      "vscode",
      "github",
      "vercel",
      "supabase",
    ];

    for (const handle of reserved) {
      expect(moderateAuthorHandle(handle), `expected "${handle}" to be rejected`).toEqual({
        ok: false,
        code: "handle_not_allowed",
      });
    }
  });

  it("rejects URL, shortener, IPv4, and spam TLD handles with handle_not_allowed", () => {
    const spamHandles = [
      "www.promo",
      "my.www.site",
      "http",
      "https",
      "http.dev",
      "https-promo",
      "bit.ly",
      "t.me",
      "discord.gg",
      "linktr.ee",
      "buy.com",
      "scam.xyz",
      "promo.net",
      "charity.org",
      "offer.top",
      "my.shop",
      "vip.club",
      "go.click",
      "bio.link",
      "deal.vip",
      "store.online",
      "news.info",
      "corp.biz",
      "192.168.1.1",
    ];

    for (const handle of spamHandles) {
      expect(moderateAuthorHandle(handle), `expected "${handle}" to be blocked`).toEqual({
        ok: false,
        code: "handle_not_allowed",
      });
    }
  });

  it("rejects English profanity across raw, separator-split, and spaced letter-run handles", () => {
    const profaneHandles = [
      "fuck",
      "f_u_c_k",
      "f.u.c.k",
      "f-u-c-k",
      "s_h_1_t",
      "shit.dev",
      "my_shit_dev",
      "b1tch.ui",
      "a55hole",
      "c0ck_dev",
    ];

    for (const handle of profaneHandles) {
      const result = moderateAuthorHandle(handle);
      expect(result, `expected "${handle}" to be blocked`).toEqual({
        ok: false,
        code: "handle_not_allowed",
      });
      expect(Object.keys(result).sort()).toEqual(["code", "ok"]);
    }
  });
});
