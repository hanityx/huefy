import React from "react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const bridgeState = vi.hoisted(() => ({ isWebview: false }));

vi.mock("../../../src/app/App", () => ({
  default: () => <main data-route="studio">Studio route</main>,
}));

vi.mock("../../../src/shared/infra/vscodeBridge", () => ({
  isRunningInVsCodeWebview: () => bridgeState.isWebview,
  postRevertThemeToVsCode: vi.fn(),
  postWebviewReadyToVsCode: vi.fn(),
  subscribeToLoadRecipeMessages: () => () => {},
}));

vi.mock("../../../src/features/gallery/FeedLanding", () => ({
  FeedLanding: () => <main data-route="feed">Feed route</main>,
}));

vi.mock("../../../src/extension/WebviewShell", () => ({
  WebviewShell: () => <main data-route="webview">Webview route</main>,
}));

import { LandingRoot } from "../../../src/app/LandingRoot";

const createLocaleStorage = (locale: string) => ({
  getItem: (key: string) => (key === "huefy:locale:v1" ? locale : null),
  setItem: vi.fn(),
});

const renderRoute = (search: string, locale = "en", pathname = "/") => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("window", {
    location: { pathname, search },
    localStorage: createLocaleStorage(locale),
    navigator: { language: locale },
  });
  return renderToStaticMarkup(<LandingRoot />);
};

const flushLazy = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  bridgeState.isWebview = false;
  vi.unstubAllGlobals();
});

describe("LandingRoot routing", () => {
  it("loads the default feed surface without rendering an opening splash screen", async () => {
    const initial = renderRoute("");
    expect(initial).not.toContain("Opening Huefy…");
    expect(initial).not.toContain("Huefy를 여는 중…");
    expect(initial).not.toContain('role="status"');

    await flushLazy();
    expect(renderRoute("")).toContain('data-route="feed"');
  });

  it("keeps the studio route available without a loading splash", async () => {
    const initial = renderRoute("?v=studio");
    expect(initial).not.toContain('role="status"');
    expect(initial).not.toContain("Opening Huefy…");

    await flushLazy();
    expect(renderRoute("?v=studio")).toContain('data-route="studio"');
  });

  it("keeps the themes route available (and legacy feed query alias)", () => {
    expect(renderRoute("?v=themes")).toContain('data-route="feed"');
    expect(renderRoute("?v=feed")).toContain('data-route="feed"');
  });

  it("recognizes direct public paths", () => {
    expect(renderRoute("", "en", "/studio")).toContain('data-route="studio"');
    expect(renderRoute("", "en", "/themes")).toContain('data-route="feed"');
    expect(renderRoute("", "en", "/feed")).toContain('data-route="feed"');
  });

  it("falls back to the default feed for archived landing variants", () => {
    expect(renderRoute("?v=landing")).toContain('data-route="feed"');
    expect(renderRoute("?v=collect")).toContain('data-route="feed"');
  });

  it("uses the dedicated VS Code webview shell inside the extension without a splash", async () => {
    bridgeState.isWebview = true;
    const initialEn = renderRoute("");
    expect(initialEn).not.toContain("Opening Huefy…");

    const initialKo = renderRoute("", "ko");
    expect(initialKo).not.toContain("Huefy를 여는 중…");

    await flushLazy();
    expect(renderRoute("")).toContain('data-route="webview"');
  });

  it("keeps route surfaces lazy and wraps route switches in startTransition with silent fallback", () => {
    const source = readFileSync("src/app/LandingRoot.tsx", "utf8");

    expect(source).toContain('lazy(withPreloadRecovery(() => import("@/app/App")))');
    expect(source).toContain('import("@/features/gallery/FeedLanding")');
    expect(source).toContain("startTransition");
    expect(source).toContain("fallback={null}");
    expect(source).not.toContain("RouteLoading");
    expect(source).not.toContain("app.opening");
    expect(source).not.toContain("import App from");
    expect(source).not.toContain("import { FeedLanding }");
    expect(source).not.toContain("import { WebviewShell }");
  });
});
