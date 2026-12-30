import { describe, expect, it } from "vitest";
import {
  buildCatalogThemeShareUrl,
  buildThemeDetailUrl,
} from "../../../src/features/gallery/themeShareUrl";

const themeId = "4f7f15d4-52d8-4e62-8f38-fb6f16d38a21";
const postgresUuidText = "47655817-ce3b-63b8-32a8-65a999668bc3";

describe("theme share URLs", () => {
  it("handles file-like paths when deriving the app base", () => {
    expect(buildThemeDetailUrl("https://example.com/app/index.html?v=theme", themeId)).toBe(
      `https://example.com/app/theme/${themeId}`,
    );
  });

  it("builds canonical clean app detail URLs", () => {
    expect(buildThemeDetailUrl("https://example.com/app/?v=themes", themeId)).toBe(
      `https://example.com/app/theme/${themeId}`,
    );
    expect(buildThemeDetailUrl("https://example.com/app/?v=feed", themeId)).toBe(
      `https://example.com/app/theme/${themeId}`,
    );
  });

  it("accepts PostgreSQL uuid text that is not an RFC variant uuid", () => {
    expect(buildThemeDetailUrl("https://example.com/?v=feed", postgresUuidText)).toBe(
      `https://example.com/theme/${postgresUuidText}`,
    );
  });

  it("strips /theme/<id> and /profile/<handle> route suffixes so detail URLs never double-nest", () => {
    expect(buildThemeDetailUrl(`https://huefy.tech/theme/${themeId}`, themeId)).toBe(
      `https://huefy.tech/theme/${themeId}`,
    );
    expect(buildThemeDetailUrl(`https://example.com/app/theme/${themeId}`, themeId)).toBe(
      `https://example.com/app/theme/${themeId}`,
    );
    expect(buildThemeDetailUrl("https://example.com/app/profile/huefy", themeId)).toBe(
      `https://example.com/app/theme/${themeId}`,
    );
  });

  it("builds canonical /theme/<slug> share URLs for local curated catalog themes", () => {
    expect(buildCatalogThemeShareUrl("https://huefy.tech/theme/titanium-ice", "titanium-ice")).toBe(
      "https://huefy.tech/theme/titanium-ice",
    );
    expect(buildCatalogThemeShareUrl("https://example.com/app/themes", "titanium-ice")).toBe(
      "https://example.com/app/theme/titanium-ice",
    );
    expect(buildCatalogThemeShareUrl("https://example.com/app/feed", "titanium-ice")).toBe(
      "https://example.com/app/theme/titanium-ice",
    );
    expect(() => buildCatalogThemeShareUrl("https://huefy.tech/", "bad slug!")).toThrow(
      /invalid catalog theme slug/,
    );
  });

  it("rejects invalid theme ids", () => {
    expect(() => buildThemeDetailUrl("https://example.com/", "bad")).toThrow(/invalid theme id/);
  });

  it("strips all 6 localized route prefixes back to the site root for share URLs", () => {
    const localizedUrls = [
      "https://huefy.tech/en",
      "https://huefy.tech/ko",
      "https://huefy.tech/ko/",
      "https://huefy.tech/zh-cn/themes",
      "https://huefy.tech/zh-CN/studio",
      "https://huefy.tech/es/feed",
      "https://huefy.tech/pt-br/theme/titanium-ice",
      "https://huefy.tech/ja/profile/hanityx",
    ];

    for (const currentHref of localizedUrls) {
      expect(buildThemeDetailUrl(currentHref, themeId)).toBe(`https://huefy.tech/theme/${themeId}`);
      expect(buildCatalogThemeShareUrl(currentHref, "titanium-ice")).toBe(
        "https://huefy.tech/theme/titanium-ice",
      );
    }

    expect(buildThemeDetailUrl("https://example.com/app/ko/studio", themeId)).toBe(
      `https://example.com/app/theme/${themeId}`,
    );
  });
});
