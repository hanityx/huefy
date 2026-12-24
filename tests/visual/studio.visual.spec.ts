import { test, expect, type Page } from "@playwright/test";

const STUDIO_PATH = "/studio";

type ComposerState = {
  ariaValueText: string;
  composerA: string;
  composerBg: string;
  editorBg: string;
  tokenSig: string;
  overflowX: boolean;
  allocatedThemeRendered: boolean;
  savedPalette: string;
};

const readComposerState = async (page: Page): Promise<ComposerState> =>
  page.evaluate(() => {
    const field = document.querySelector('[role="slider"][aria-label="Color composer"]');
    const composer = field?.parentElement;
    const editor = document.querySelector(".monaco-editor");
    const composerStyle = composer ? getComputedStyle(composer) : null;
    const editorStyle = editor ? getComputedStyle(editor) : null;
    const spans = Array.from(
      document.querySelectorAll(".monaco-editor .view-lines span[class*='mtk']"),
    ).slice(0, 24);
    const tokenColors = spans.map((el) => getComputedStyle(el).color);
    const tokenSig = tokenColors.join("|");
    const draft = JSON.parse(localStorage.getItem("huefy:theme:v1") ?? "null");
    const ctx = document.createElement("canvas").getContext("2d");
    const cssColor = (color: string) => {
      if (!ctx) return color;
      ctx.fillStyle = color;
      return ctx.fillStyle.toLowerCase();
    };
    const painted = new Set(tokenColors.map(cssColor));
    // During a cold JS-language load Monaco can already have 24 spans but only
    // show its default colors. Wait for this draft's actual syntax categories.
    const allocatedThemeRendered = Boolean(
      draft &&
      ["keyword", "string", "comment"].every(
        (role) =>
          typeof draft.tokens?.[role]?.color === "string" &&
          painted.has(cssColor(draft.tokens[role].color)),
      ),
    );

    return {
      ariaValueText: field?.getAttribute("aria-valuetext") ?? "",
      composerA: composerStyle?.getPropertyValue("--composer-a").trim() ?? "",
      composerBg: composerStyle?.getPropertyValue("--composer-bg").trim() ?? "",
      editorBg: editorStyle?.backgroundColor ?? "",
      tokenSig,
      allocatedThemeRendered,
      savedPalette: draft ? JSON.stringify([draft.ui, draft.tokens]) : "",
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });

test.describe("Studio visual regression", () => {
  test("desktop home matches baseline @desktop-only", async ({ page }) => {
    await page.goto(STUDIO_PATH, { waitUntil: "networkidle" });
    await expect
      .poll(async () => (await readComposerState(page)).allocatedThemeRendered)
      .toBe(true);
    if (process.platform === "linux") {
      await expect(page).toHaveScreenshot("desktop-home.png", {
        scale: "css",
        fullPage: false,
        animations: "disabled",
      });
    } else {
      const shot = await page.screenshot({ scale: "css", fullPage: false, animations: "disabled" });
      expect(shot.byteLength).toBeGreaterThan(10_000);
      const state = await readComposerState(page);
      expect(state.overflowX, "desktop home introduced horizontal overflow").toBe(false);
    }
  });

  test("mobile home matches baseline @mobile-only", async ({ page }) => {
    await page.goto(STUDIO_PATH, { waitUntil: "networkidle" });
    await expect
      .poll(async () => (await readComposerState(page)).allocatedThemeRendered)
      .toBe(true);
    if (process.platform === "linux") {
      await expect(page).toHaveScreenshot("mobile-home.png", {
        scale: "css",
        fullPage: false,
        animations: "disabled",
      });
    } else {
      const shot = await page.screenshot({ scale: "css", fullPage: false, animations: "disabled" });
      expect(shot.byteLength).toBeGreaterThan(10_000);
      const state = await readComposerState(page);
      expect(state.overflowX, "mobile home introduced horizontal overflow").toBe(false);
    }
  });

  test("color composer drag updates palette and editor without horizontal overflow @desktop-only", async ({
    page,
  }) => {
    await page.goto(STUDIO_PATH, { waitUntil: "networkidle" });
    const field = page.locator('[role="slider"][aria-label="Color composer"]').first();
    await field.waitFor({ timeout: 10_000 });
    await expect
      .poll(async () => (await readComposerState(page)).allocatedThemeRendered)
      .toBe(true);
    const before = await readComposerState(page);
    const box = await field.boundingBox();
    expect(box).not.toBeNull();

    await page.mouse.move(box!.x + box!.width * 0.2, box!.y + box!.height * 0.22, { steps: 8 });
    await expect(field).toHaveAttribute("data-dragging", "false");
    const afterHover = await readComposerState(page);

    await page.mouse.move(box!.x + box!.width * 0.18, box!.y + box!.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width * 0.82, box!.y + box!.height * 0.78, { steps: 18 });
    await page.mouse.up();
    await expect
      .poll(async () => {
        const state = await readComposerState(page);
        return state.savedPalette !== before.savedPalette && state.allocatedThemeRendered;
      })
      .toBe(true);
    const afterDrag = await readComposerState(page);

    expect(
      afterHover.ariaValueText === before.ariaValueText &&
        afterHover.savedPalette === before.savedPalette &&
        afterHover.composerBg === before.composerBg &&
        afterHover.composerA === before.composerA &&
        afterHover.editorBg === before.editorBg &&
        afterHover.tokenSig === before.tokenSig,
      "composer changed theme on hover",
    ).toBe(true);
    expect(
      afterDrag.composerA !== before.composerA || afterDrag.composerBg !== before.composerBg,
      "composer did not update palette on drag",
    ).toBe(true);
    expect(
      afterDrag.editorBg !== before.editorBg || afterDrag.tokenSig !== before.tokenSig,
      "drag did not update editor preview",
    ).toBe(true);
    expect(afterDrag.overflowX, "composer introduced horizontal overflow").toBe(false);
  });

  test("export dock affordances are visible in viewport @desktop-only", async ({ page }) => {
    await page.goto(STUDIO_PATH, { waitUntil: "networkidle" });
    await page.locator(".monaco-editor .view-lines").waitFor({ state: "visible", timeout: 20_000 });
    await page
      .getByRole("button", { name: /^Export$/ })
      .first()
      .click();

    const exportRegion = page.getByRole("region", { name: "Export", exact: true });
    await expect(exportRegion, "export dock region missing").toBeVisible();
    const formatSelect = exportRegion.locator("select").first();
    await expect(formatSelect, "export format select missing").toBeVisible();

    for (const [format, name] of [
      ["vscodejson", "Download VS Code theme.json"],
      ["settings", "Copy VS Code settings snippet"],
      ["terminalbundle", "Download terminal bundle files"],
    ] as const) {
      await formatSelect.selectOption(format);
      const action = exportRegion.getByRole("button", { name, exact: true });
      await expect(action).toBeVisible();
      await expect(action).toBeInViewport({ ratio: 1 });
    }

    const overflowX = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflowX, "export sheet introduced horizontal overflow").toBe(false);
  });

  test("mobile first screen keeps color composer discoverable @mobile-only", async ({ page }) => {
    await page.goto(STUDIO_PATH, { waitUntil: "networkidle" });
    const composer = page.locator('[aria-label="Color composer"]').first();
    await composer.waitFor({ timeout: 10_000 });
    const composerBox = await composer.boundingBox();
    const viewport = page.viewportSize();
    const composerDiscoverable = Boolean(
      composerBox && viewport && composerBox.y < viewport.height + 80,
    );
    expect(composerDiscoverable, "composer too far below first screen").toBe(true);
  });
});
