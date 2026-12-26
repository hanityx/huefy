import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { FeedLanding } from "../../../src/features/gallery/FeedLanding";
import { ProductStatePanel } from "../../../src/features/gallery/ProductStatePanel";
import { ProfilePage } from "../../../src/features/gallery/ProfilePage";
import { ThemeDetail } from "../../../src/features/gallery/ThemeDetail";

const stubWindow = (language = "en-US") => {
  vi.stubGlobal("window", {
    location: { search: "" },
    navigator: { language },
    localStorage: {
      getItem: () => null,
      setItem: vi.fn(),
    },
  });
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("product route states", () => {
  it("renders accessible error state panels with an action", () => {
    const markup = renderToStaticMarkup(
      <ProductStatePanel
        tone="error"
        eyebrow="Load failed"
        title="라이브 피드를 못 불러왔어요"
        action={{ label: "다시 불러오기", onClick: () => {} }}
      />,
    );

    expect(markup).toContain('role="alert"');
    expect(markup).toContain("라이브 피드를 못 불러왔어요");
    expect(markup).toContain("다시 불러오기");
  });

  it("shows 18 paginated sample feed cards out of 108 immediately while the live feed syncs", () => {
    const markup = renderToStaticMarkup(<FeedLanding />);

    expect(markup).toContain("Syncing live themes");
    expect(markup).not.toContain("Supabase");
    expect(markup).toContain('href="/studio"');
    expect(markup).toContain('href="/themes"');
    expect(markup).not.toContain('href="/privacy"');
    expect(markup).toContain(">Themes</a>");
    expect(markup).toContain("<span>Huefy</span></a>");
    expect(markup).not.toContain('viewBox="0 0 20 20"');
    expect(markup).not.toContain(">Studio</a>");
    expect(markup).not.toContain(">Open studio</a>");
    expect(markup).toContain("18 shown");
    expect(markup).toContain("Load more (18 of 108)");
    expect(markup).not.toContain('data-testid="feed-count-pill"');
    expect(markup).toContain('data-testid="feed-load-more"');
    expect(markup).toContain('data-theme-id="titanium-ice"');
    expect(markup).toContain("Mono");
    expect(markup).toContain("Preview");
    expect(markup).toMatch(/aria-label="Open in Studio: [^"]+"/);
    expect(markup).toMatch(/aria-label="Preview: [^"]+"/);
    expect(markup).toContain('aria-label="Switch to light mode"');
    expect(markup).toContain(">Huefy Community Themes</h1>");
    expect(markup).toContain('aria-label="All hues H0-360 Selected"');
    expect(markup).toContain('aria-label="Ice H171-205"');
    expect(markup).toContain('aria-label="Mint H90-170"');
    expect(markup).toContain('aria-label="Amber H26-89"');
    expect(markup).toContain('aria-label="Ember H316-25"');
    expect(markup).toContain('aria-label="Mono Achromatic"');
    expect(markup).not.toContain('aria-label="Cyan ');
    expect(markup).toContain('aria-label="Run theme search"');
    // Zero-count noise hidden next to heart button on local catalog items
    expect(markup).not.toMatch(/♡<\/span><span>0<\/span>/);
    expect(markup).not.toContain(">검색<");
    expect(markup).not.toContain("테마 또는 핸들");
  });

  it("uses descriptive apply labels inside the VS Code webview feed", () => {
    const markup = renderToStaticMarkup(<FeedLanding webview />);

    expect(markup).toMatch(/aria-label="Apply [^"]+ in VS Code"/);
  });

  it("switches public feed copy to korean for korean browser regions", () => {
    stubWindow("ko-KR");

    const markup = renderToStaticMarkup(<FeedLanding />);

    expect(markup).toContain("라이브 동기화 중");
    expect(markup).not.toContain("Supabase");
    expect(markup).toContain("108개 테마");
    expect(markup).toContain("18개 표시");
    expect(markup).toContain("더 보기 (18 / 108)");
    expect(markup).toContain("모노");
    expect(markup).toContain("상세");
    expect(markup).toMatch(/aria-label="상세: [^"]+"/);
    expect(markup).toMatch(/aria-label="스튜디오 열기: [^"]+"/);
    expect(markup).toContain('aria-label="라이트 모드로 전환"');
    expect(markup).toContain('title="라이트 모드"');
    expect(markup).toContain(">Huefy 커뮤니티 테마</h1>");
    expect(markup).toContain('aria-label="전체 색상 H0-360 선택됨"');
    expect(markup).toContain('aria-label="테마 검색 실행"');
    expect(markup).not.toContain(">Search<");
    expect(markup).not.toContain("theme or handle");
    expect(markup).not.toContain("Switch to light mode");
    expect(markup).not.toContain("Huefy Community Themes");
  });

  it("localizes Load more, theme toggle, sr-only heading, and Label-in-Name buttons across JA, zh-CN, ES, and pt-BR", () => {
    const expectedByLocale = [
      {
        lang: "ja-JP",
        loadMore: "さらに表示 (18 / 108)",
        toggleAria: 'aria-label="ライトモードに切り替え"',
        heading: ">Huefy コミュニティテーマ</h1>",
        previewAria: /aria-label="詳細: [^"]+"/,
        studioAria: /aria-label="Studioを開く: [^"]+"/,
      },
      {
        lang: "zh-CN",
        loadMore: "加载更多（18 / 108）",
        toggleAria: 'aria-label="切换到浅色模式"',
        heading: ">Huefy 社区主题</h1>",
        previewAria: /aria-label="详情: [^"]+"/,
        studioAria: /aria-label="打开 Studio: [^"]+"/,
      },
      {
        lang: "es-ES",
        loadMore: "Cargar más (18 de 108)",
        toggleAria: 'aria-label="Cambiar a modo claro"',
        heading: ">Temas de la comunidad de Huefy</h1>",
        previewAria: /aria-label="Detalles: [^"]+"/,
        studioAria: /aria-label="Abrir Studio: [^"]+"/,
      },
      {
        lang: "pt-BR",
        loadMore: "Carregar mais (18 de 108)",
        toggleAria: 'aria-label="Mudar para modo claro"',
        heading: ">Temas da comunidade Huefy</h1>",
        previewAria: /aria-label="Detalhes: [^"]+"/,
        studioAria: /aria-label="Abrir Studio: [^"]+"/,
      },
    ];

    for (const check of expectedByLocale) {
      stubWindow(check.lang);
      const markup = renderToStaticMarkup(<FeedLanding />);
      expect(markup).toContain(check.loadMore);
      expect(markup).toContain(check.toggleAria);
      expect(markup).toContain(check.heading);
      expect(markup).toMatch(check.previewAria);
      expect(markup).toMatch(check.studioAria);
      expect(markup).not.toContain("Load more (18 of 108)");
      expect(markup).not.toContain("Switch to light mode");
      expect(markup).not.toContain("Huefy Community Themes");
    }
  });

  it("names a pending profile once without a generic loading label or a zero count", () => {
    stubWindow();
    (window as unknown as { location: { pathname: string; search: string } }).location = {
      pathname: "/profile/huefy-fixture-unknown-user",
      search: "",
    };

    const markup = renderToStaticMarkup(<ProfilePage />);

    expect(markup).toContain("@huefy-fixture-unknown-user");
    expect(markup).toContain('role="status"');
    expect(markup.match(/Loading profile themes/g)).toHaveLength(1);
    expect(markup).not.toContain("Loading...");
    expect(markup).not.toContain("0 published");
  });

  it("renders an empty profile state when no handle is present", () => {
    stubWindow();

    const markup = renderToStaticMarkup(<ProfilePage />);

    expect(markup).toContain("Profile handle is missing");
    expect(markup).toContain("Back to Themes");
  });

  it("renders localized korean profile state for korean browser regions", () => {
    stubWindow("ko-KR");

    const markup = renderToStaticMarkup(<ProfilePage />);

    expect(markup).toContain("프로필 주소 없음");
    expect(markup).toContain("Themes로 돌아가기");
  });

  it("renders a missing theme state when no id is present", () => {
    stubWindow();

    const markup = renderToStaticMarkup(<ThemeDetail />);

    expect(markup).toContain("Theme not found");
    expect(markup).toContain("Back to Themes");
  });

  it("renders localized korean missing theme state for korean browser regions", () => {
    stubWindow("ko-KR");

    const markup = renderToStaticMarkup(<ThemeDetail />);

    expect(markup).toContain("테마를 찾을 수 없음");
    expect(markup).toContain("Themes로 돌아가기");
  });

  it("renders local curated catalog /theme/<slug> detail page cleanly without throwing on slug share URL", () => {
    stubWindow("en-US");
    (
      window as unknown as { location: { href: string; pathname: string; search: string } }
    ).location = {
      href: "https://huefy.tech/theme/titanium-ice",
      pathname: "/theme/titanium-ice",
      search: "",
    };

    const markup = renderToStaticMarkup(<ThemeDetail />);

    expect(markup).toContain("Titanium Ice");
    expect(markup).toContain("/studio?recipe=");
    expect(markup).not.toContain("Theme not found");
  });
});
