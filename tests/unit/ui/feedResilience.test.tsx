import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FeedLanding } from "../../../src/features/gallery/FeedLanding";
import { ThemeDetailModal } from "../../../src/features/gallery/components/ThemeDetailModal";
import { ProfilePage } from "../../../src/features/gallery/ProfilePage";
import { ThemeDetail } from "../../../src/features/gallery/ThemeDetail";
import { SAMPLE } from "../../../src/features/gallery/feedSamples";
import { buildThemeDetailUrl } from "../../../src/features/gallery/themeShareUrl";
import { fetchThemeById } from "../../../src/shared/infra/supabaseFeed";
import { ErrorBoundary } from "../../../src/shared/ui/ErrorBoundary";

const stubBrowser = (pathname: string, language = "en-US") => {
  vi.stubGlobal("window", {
    location: {
      href: `https://huefy.tech${pathname}`,
      pathname,
      search: "",
    },
    navigator: { language },
    localStorage: {
      getItem: () => null,
      setItem: vi.fn(),
    },
  });
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Feed, Profile, ThemeDetail, and ErrorBoundary resilience", () => {
  it("keeps Feed, ThemeDetail, and Profile free of the legacy anonymous local ID notice", () => {
    stubBrowser("/themes", "en-US");
    const feedHtml = renderToStaticMarkup(<FeedLanding />);
    expect(feedHtml).not.toContain('data-testid="anonymous-counter-notice"');
    expect(feedHtml).not.toContain("anonymous local browser ID");

    stubBrowser("/themes", "ko-KR");
    const feedKoHtml = renderToStaticMarkup(<FeedLanding />);
    expect(feedKoHtml).not.toContain('data-testid="anonymous-counter-notice"');
    expect(feedKoHtml).not.toContain("익명 로컬 ID");

    stubBrowser("/theme/titanium-ice", "en-US");
    const detailHtml = renderToStaticMarkup(<ThemeDetail />);
    expect(detailHtml).not.toContain('data-testid="anonymous-counter-notice"');
  });

  it("displays curated catalog author themes on ProfilePage even when backend is offline", () => {
    const catalogHandle = SAMPLE[0]?.handle ?? "studio";
    stubBrowser(`/profile/${catalogHandle}`, "en-US");
    const profileHtml = renderToStaticMarkup(<ProfilePage />);
    expect(profileHtml).toContain(`@${catalogHandle}`);
    expect(profileHtml).not.toContain('data-testid="anonymous-counter-notice"');
    expect(profileHtml).not.toContain("Profile handle is missing");
  });

  it("resolves canonical detail share URL to /theme/<id> without assuming static OG exists", () => {
    const id = "e493a882-95fb-4ead-ba91-62b506dd26ff";
    expect(buildThemeDetailUrl(`https://huefy.tech/theme/${id}`, id)).toBe(
      `https://huefy.tech/theme/${id}`,
    );
    expect(buildThemeDetailUrl(`https://example.com/huefy/theme/${id}`, id)).toBe(
      `https://example.com/huefy/theme/${id}`,
    );
  });

  it("renders ErrorBoundary children normally and exposes resettable alert fallback API", () => {
    const okMarkup = renderToStaticMarkup(
      <ErrorBoundary title="Err" message="Msg" actionLabel="Retry" onReset={() => {}}>
        <span>Healthy Surface</span>
      </ErrorBoundary>,
    );
    expect(okMarkup).toContain("Healthy Surface");
    expect(ErrorBoundary.getDerivedStateFromError()).toEqual({ hasError: true });
  });

  it("aborts and rejects fetchThemeById when response headers resolve but body json() stalls", async () => {
    vi.useFakeTimers();
    let aborted = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        init?.signal?.addEventListener("abort", () => {
          aborted = true;
        });
        return {
          ok: true,
          status: 200,
          json: () => new Promise(() => {}),
        };
      }),
    );

    const promise = fetchThemeById("e493a882-95fb-4ead-ba91-62b506dd26ff");
    const caught = promise.catch((err: unknown) => err);
    await vi.advanceTimersByTimeAsync(10_500);
    const err = await caught;
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/timed out/i);
    expect(aborted).toBe(true);
  });

  it("omits legacy anonymous counter notice from Feed and ThemeDetailModal", () => {
    stubBrowser("/themes", "en-US");
    const feedHtml = renderToStaticMarkup(<FeedLanding />);
    expect(feedHtml).not.toContain('data-testid="anonymous-counter-notice"');
    expect(feedHtml).toContain('data-theme-id="titanium-ice"');

    const modalHtml = renderToStaticMarkup(
      <ThemeDetailModal
        item={SAMPLE[0]}
        liked={false}
        displayLikes={5}
        interactive={true}
        webview={false}
        onClose={() => {}}
        onToggleLike={() => {}}
        onInstall={() => {}}
        onApply={() => {}}
      />,
    );
    expect(modalHtml).not.toContain('data-testid="modal-anonymous-counter-notice"');
  });
});
