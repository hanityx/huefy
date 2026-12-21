import { expect, test } from "@playwright/test";

function pause() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

test("keeps the HTML bootstrap fallback invisible before React mounts", async ({ page }) => {
  const entry = pause();
  await page.route("**/assets/index-*.js", async (route) => {
    await entry.wait;
    await route.continue();
  });

  try {
    await page.goto("/themes", { waitUntil: "commit" });
    const bootstrap = page.locator(".huefy-bootstrap");
    await expect(bootstrap).toHaveCount(1);
    await expect(bootstrap).toBeHidden();
    await expect(bootstrap).toHaveCSS("opacity", "0");
    await expect(page.getByText(/Opening Huefy…|Huefy를 여는 중…/)).toHaveCount(0);
  } finally {
    entry.release();
  }

  await expect(page.locator("article").first()).toBeVisible();
  await expect(page.locator(".huefy-bootstrap")).toHaveCount(0);
});

test("loads Feed and transitions between Feed and Studio without showing an opening splash screen", async ({
  page,
}) => {
  const chunk = pause();
  const feedRequested = page.waitForRequest("**/assets/FeedLanding-*.js");
  await page.route("**/assets/FeedLanding-*.js", async (route) => {
    await chunk.wait;
    await route.continue();
  });

  try {
    await page.goto("/themes", { waitUntil: "commit" });
    await feedRequested;
    await expect(page.getByText(/Opening Huefy…|Huefy를 여는 중…/)).toHaveCount(0);
  } finally {
    chunk.release();
  }
  await expect(page.locator("article").first()).toBeVisible();
  await expect(page.getByText(/Opening Huefy…|Huefy를 여는 중…/)).toHaveCount(0);

  // Transition Feed -> Studio -> Feed keeps the current view until ready without splash flash
  const studioChunk = pause();
  const appRequested = page.waitForRequest("**/assets/App-*.js");
  await page.route("**/assets/App-*.js", async (route) => {
    await studioChunk.wait;
    await route.continue();
  });
  try {
    await page.getByRole("link", { name: "Huefy" }).first().click();
    await appRequested;
    await expect(page.getByText(/Opening Huefy…|Huefy를 여는 중…/)).toHaveCount(0);
    await expect(page.locator("article").first()).toBeVisible();
  } finally {
    studioChunk.release();
  }
  await expect(page.locator('[aria-label="Color composer"]').first()).toBeVisible();
  await page.getByRole("link", { name: "Themes", exact: true }).first().click();
  await expect(page.locator("article").first()).toBeVisible();
  await expect(page.getByText(/Opening Huefy…|Huefy를 여는 중…/)).toHaveCount(0);
});

for (const rejectChunk of [false, true]) {
  test(`keeps the Studio preview readable when the editor chunk ${rejectChunk ? "fails" : "is delayed"}`, async ({
    page,
  }) => {
    const chunk = pause();
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.route("**/assets/monacoTheme-*.js", async (route) => {
      await chunk.wait;
      if (rejectChunk) await route.abort("failed");
      else await route.continue();
    });

    const frame = page.locator('[data-preview-engine="monaco"]:visible').first();
    try {
      await page.goto("/studio", { waitUntil: "commit" });
      const loadingStatus = frame.getByRole("status");
      await expect(loadingStatus).toHaveText("Loading preview…");
      // Keep only the calm background while loading (no unstyled <pre> jump or banner flash).
      const loadingBox = await loadingStatus.boundingBox();
      expect(loadingBox && loadingBox.width <= 1 && loadingBox.height <= 1).toBe(true);
      await expect(frame.locator('div[aria-busy="true"]')).toHaveCount(1);
      await expect(frame.locator("pre")).toHaveCount(0);
    } finally {
      chunk.release();
    }

    if (rejectChunk) {
      const errorStatus = frame.getByRole("status");
      await expect(errorStatus).toHaveText("Live editor unavailable. Showing read-only code.");
      const errorBox = await errorStatus.boundingBox();
      expect(errorBox && errorBox.height >= 16).toBe(true);
      await expect(frame.locator("pre")).toContainText(/\S/);
      await expect(frame.locator('div[aria-busy="true"]')).toHaveCount(0);
      await expect(frame.getByRole("button")).toHaveCount(0);
    } else {
      await expect(frame.locator(".monaco-editor")).toBeVisible();
      await expect(frame.getByRole("status")).toHaveCount(0);
      await expect(frame.locator("pre")).toHaveCount(0);
      // Monaco can paint plain text before its tokenizer finishes.
      await expect
        .poll(() =>
          frame.locator(".view-lines span[class*='mtk']").evaluateAll((spans) => {
            const tokens = spans.map((span) => /\bmtk\d+\b/.exec(span.className)?.[0]);
            return new Set(tokens.filter(Boolean)).size;
          }),
        )
        .toBeGreaterThanOrEqual(2);
    }
    expect(pageErrors).toEqual([]);
  });
}

test("the lazy ESM editor keeps Find, completion and icon glyphs usable", async ({ page }) => {
  await page.goto("/studio");
  const editor = page.locator(".monaco-editor").first();
  const lines = editor.locator(".view-lines");
  await expect(lines).toBeVisible();
  const mac = await page.evaluate(
    () =>
      navigator.userAgent.includes("Macintosh") ||
      (/iPhone|iPad/.test(navigator.userAgent) && navigator.maxTouchPoints > 0),
  );
  const modifier = mac ? "Meta" : "Control";

  await lines.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.insertText("const huefyExample = 1;\nconsole.log(huefyExample);");
  await expect(lines).toContainText("huefyExample");
  await page.keyboard.press(`${modifier}+f`);
  const find = editor.locator(".find-widget.visible");
  await expect(find).toBeVisible();
  await find.locator("textarea, input").first().fill("huefyExample");
  await expect(find.locator(".matchesCount")).toHaveText(/of 2/);
  await page.keyboard.press("Escape");
  await expect(find).toHaveCount(0);

  await lines.click({ button: "right" });
  const menu = page.locator(".context-view .monaco-menu");
  await expect(menu).toBeVisible();
  await expect(menu).toContainText("Command Palette");
  await page.keyboard.press("Escape");

  await lines.click();
  await page.keyboard.press("End");
  await page.keyboard.insertText("\nhuefyEx");
  await page.keyboard.press("Control+Space");
  const suggestion = editor.locator(".suggest-widget.visible");
  await expect(suggestion).toContainText("huefyExample");
  const glyph = suggestion.locator(".codicon").first();
  await expect(glyph).toBeVisible();
  await expect
    .poll(() =>
      glyph.evaluate(async (element) => {
        await document.fonts.ready;
        const icon = getComputedStyle(element, "::before");
        return (
          /^codicon\b/.test(icon.fontFamily) &&
          icon.content !== "none" &&
          [...document.fonts].some((font) => font.family === "codicon" && font.status === "loaded")
        );
      }),
    )
    .toBe(true);
});
