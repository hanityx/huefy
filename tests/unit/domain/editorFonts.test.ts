import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolvePinStripFadeState } from "../../../src/features/builder/builderPanelThemeItems";
import { EDITOR_FONT_OPTIONS, findEditorFontOption } from "../../../src/shared/model/editorFonts";
import {
  ensureEditorFontLoaded,
  getEditorFontStatus,
  resetEditorFontLoaderForTests,
  rewriteFontFaceSrcForRetry,
  type EditorFontFaceLike,
  type EditorFontFaceSetLike,
} from "../../../src/shared/infra/editorFontLoader";

describe("editorFonts model", () => {
  it("keeps the font registry immutable with verified SIL OFL 1.1 webfonts and local-only SF Mono", () => {
    expect(Object.isFrozen(EDITOR_FONT_OPTIONS)).toBe(true);

    const bundledOrOnDemand = EDITOR_FONT_OPTIONS.filter((opt) => opt.source !== "local");
    expect(bundledOrOnDemand.length).toBeGreaterThanOrEqual(15);
    for (const font of bundledOrOnDemand) {
      expect(font.license).toBe("SIL OFL 1.1");
      expect(font.packageName).toMatch(/^@fontsource\//);
    }

    // Proprietary Apple/Microsoft fonts must never be bundled.
    const sfMono = findEditorFontOption("SF Mono");
    expect(sfMono).toBeDefined();
    expect(sfMono?.source).toBe("local");
    expect(sfMono?.packageName).toBeNull();
    expect(sfMono?.label).toBe("SF Mono (Local)");
    expect(findEditorFontOption("Menlo")).toBeUndefined();
    expect(findEditorFontOption("Consolas")).toBeUndefined();
  });

  it("distinguishes bundled default Geist Mono from on-demand fonts", () => {
    expect(findEditorFontOption("Geist Mono")?.source).toBe("bundled");
    expect(findEditorFontOption("JetBrains Mono")?.source).toBe("on-demand");
    expect(findEditorFontOption("Fira Code")?.source).toBe("on-demand");
    expect(findEditorFontOption("SF Mono")?.source).toBe("local");
  });
});

describe("resolvePinStripFadeState", () => {
  it("reports dynamic edge fade mask state from scroll position and overflow", () => {
    expect(resolvePinStripFadeState(0, 220, 220)).toBe("none");
    expect(resolvePinStripFadeState(0, 220, 221)).toBe("none");
    expect(resolvePinStripFadeState(0, 220, 640)).toBe("right");
    expect(resolvePinStripFadeState(140, 220, 640)).toBe("both");
    expect(resolvePinStripFadeState(420, 220, 640)).toBe("left");
  });
});

describe("editorFontLoader", () => {
  beforeEach(() => {
    resetEditorFontLoaderForTests();
  });

  it("loads on-demand font CSS once, requests font faces 400/500/600, and awaits document.fonts.ready", async () => {
    const loader = vi.fn(async () => ({}));
    const loadFace = vi.fn(async () => []);
    const fontSet = {
      load: loadFace,
      ready: Promise.resolve(),
    };

    const result = await ensureEditorFontLoaded("JetBrains Mono", {
      fontSet,
      loaders: { "JetBrains Mono": loader },
    });

    expect(result).toBe(true);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(loadFace).toHaveBeenCalledWith('400 15px "JetBrains Mono"');
    expect(loadFace).toHaveBeenCalledWith('500 15px "JetBrains Mono"');
    expect(loadFace).toHaveBeenCalledWith('600 15px "JetBrains Mono"');
  });

  it("handles bundled Geist Mono without dynamic import and skips local-only SF Mono", async () => {
    const loadFace = vi.fn(async () => []);
    const fontSet = { load: loadFace, ready: Promise.resolve() };

    expect(await ensureEditorFontLoaded("Geist Mono", { fontSet })).toBe(true);
    expect(loadFace).toHaveBeenCalledWith('400 15px "Geist Mono"');

    loadFace.mockClear();
    expect(await ensureEditorFontLoaded("SF Mono", { fontSet })).toBe(false);
    expect(loadFace).not.toHaveBeenCalled();
    expect(getEditorFontStatus("SF Mono")).toBe("idle");
  });

  it("returns false for empty or unknown font names", async () => {
    expect(await ensureEditorFontLoaded("", { fontSet: null })).toBe(false);
    expect(await ensureEditorFontLoaded("Unknown Mono", { fontSet: null })).toBe(false);
  });

  it("propagates loader failure without corrupting cache state", async () => {
    const failingLoader = vi.fn(async () => {
      throw new Error("chunk failed");
    });

    await expect(
      ensureEditorFontLoaded("Fira Code", {
        fontSet: null,
        loaders: { "Fira Code": failingLoader },
      }),
    ).rejects.toThrow("chunk failed");

    expect(getEditorFontStatus("Fira Code")).toBe("error");
  });

  it("returns false without caching when WOFF faces fail, then recovers via fresh FontFace objects on retry", async () => {
    const faces: EditorFontFaceLike[] = [
      { family: '"Fira Code"', weight: "400", status: "error" },
      { family: '"Fira Code"', weight: "500", status: "error" },
      { family: '"Fira Code"', weight: "600", status: "error" },
    ];
    let networkOnline = false;

    const fakeFontSet: EditorFontFaceSetLike = {
      load: vi.fn(async () => {
        if (!networkOnline) throw new Error("503 WOFF unavailable");
        return faces.filter((face) => face.status === "loaded");
      }),
      ready: Promise.resolve(),
      add: vi.fn((face: EditorFontFaceLike) => {
        faces.push(face);
      }),
      delete: vi.fn((face: EditorFontFaceLike) => {
        const idx = faces.indexOf(face);
        if (idx >= 0) {
          faces.splice(idx, 1);
          return true;
        }
        return false;
      }),
      [Symbol.iterator]: () => faces[Symbol.iterator](),
    };

    const fakeSheet = {
      href: "http://127.0.0.1:4173/assets/fira-code-latin-400.css",
      disabled: false,
      cssRules: [
        {
          type: 5,
          style: {
            getPropertyValue: (prop: string) =>
              ({
                "font-family": "'Fira Code'",
                "font-weight": "400",
                "font-style": "normal",
                src: 'url("./fira-code-400.woff2") format("woff2")',
              })[prop] ?? "",
          },
        },
      ],
    } as unknown as CSSStyleSheet;

    const createdSources: string[] = [];
    class FakeFontFace implements EditorFontFaceLike {
      family: string;
      weight?: string;
      style?: string;
      status = "unloaded";
      constructor(family: string, source: string, descriptors?: FontFaceDescriptors) {
        this.family = family;
        this.weight = descriptors?.weight;
        this.style = descriptors?.style;
        createdSources.push(source);
      }
      async load() {
        if (!networkOnline) {
          this.status = "error";
          throw new Error("Network still offline");
        }
        this.status = "loaded";
        return this;
      }
    }

    const cssLoader = vi.fn(async () => ({}));

    // Attempt 1: WOFF fails -> returns false, sets status="error", does NOT cache
    const first = await ensureEditorFontLoaded("Fira Code", {
      fontSet: fakeFontSet,
      loaders: { "Fira Code": cssLoader },
      styleSheets: [fakeSheet],
      fontFaceConstructor: FakeFontFace,
    });
    expect(first).toBe(false);
    expect(getEditorFontStatus("Fira Code")).toBe("error");
    expect(fakeSheet.disabled).toBe(false);

    // Attempt 2: Network recovers -> constructs fresh cache-busted FontFace, succeeds, disables stale sheet
    networkOnline = true;
    const second = await ensureEditorFontLoaded("Fira Code", {
      fontSet: fakeFontSet,
      loaders: { "Fira Code": cssLoader },
      styleSheets: [fakeSheet],
      fontFaceConstructor: FakeFontFace,
    });
    expect(second).toBe(true);
    expect(getEditorFontStatus("Fira Code")).toBe("loaded");
    expect(fakeSheet.disabled).toBe(true);
    expect(createdSources.some((src) => src.includes("huefy_font_retry="))).toBe(true);
    expect(faces.some((face) => face.status === "loaded" && face.weight === "400")).toBe(true);
  });

  it("rewrites relative and quoted font URLs with a retry parameter while preserving data URLs", () => {
    const rewritten = rewriteFontFaceSrcForRetry(
      'url("./fira-400.woff2") format("woff2"), url(data:font/woff2;base64,AAA) format("woff2")',
      "http://127.0.0.1:4173/assets/fira.css",
      3,
    );
    expect(rewritten).toContain("http://127.0.0.1:4173/assets/fira-400.woff2?huefy_font_retry=3");
    expect(rewritten).toContain("url(data:font/woff2;base64,AAA)");
  });

  it("does not eagerly preload webfonts on menu option mouseenter", () => {
    const source = readFileSync("src/shared/ui/EditorFontSwitcher.tsx", "utf8");
    expect(source).not.toContain("onMouseEnter");
  });
});
