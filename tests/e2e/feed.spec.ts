import { test, expect, type Page } from "@playwright/test";

async function openFirstTheme(page: Page) {
  const beforeDetailUrl = page.url();
  const card = page.getByRole("article").first();
  if (test.info().project.name === "chromium-desktop") await card.hover();
  await card.getByRole("button", { name: /^Preview:/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const remix = dialog.getByRole("link", { name: /Remix|Open in Studio/i }).first();
  await expect(remix).toBeVisible();
  await expect(page).toHaveURL(beforeDetailUrl);
  return remix;
}

test.describe("Feed UI smoke", () => {
  test.use({ locale: "en-US" });
  test("local catalog: pagination, filters, search, appearance and Remix @local-feed", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err instanceof Error ? err.message : String(err));
    });

    await page.route("**/rest/v1/rpc/feed_ranked", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "feed-ui-smoke forced local fallback" }),
      }),
    );

    await page.goto("/themes", { waitUntil: "networkidle" });
    await page.locator("article").first().waitFor({ timeout: 15_000 });

    await expect(page.getByTestId("feed-count-pill")).toHaveCount(0);

    const loadMore = page.getByTestId("feed-load-more");
    await expect(loadMore).toBeVisible();
    const loadMoreText = (await loadMore.textContent())?.trim() ?? "";
    const totalMatch = loadMoreText.match(/of\s+(\d[\d,]*)/i);
    const totalCount = totalMatch ? Number(totalMatch[1].replace(/,/g, "")) : 0;
    expect(
      totalCount,
      `Expected >= 100 curated themes in load-more label, got "${loadMoreText}"`,
    ).toBeGreaterThanOrEqual(100);

    const cards = page.getByRole("article");
    const initialCount = await cards.count();
    expect(initialCount).toBeGreaterThanOrEqual(12);

    await loadMore.click();
    await expect.poll(() => cards.count()).toBeGreaterThan(initialCount);

    const titles = cards.getByRole("heading");
    const popular = (await titles.allTextContents()).slice(0, initialCount);
    await page.getByRole("button", { name: "New", exact: true }).click();
    await expect(cards).toHaveCount(initialCount);
    await expect(titles).not.toHaveText(popular);
    await page.getByRole("button", { name: "Popular", exact: true }).click();
    await expect(titles).toHaveText(popular);

    const hues = page.getByRole("group", { name: "Hue filter" });
    await expect(hues).toHaveCSS("border-top-width", "0px");
    const hueButtons = hues.getByRole("button");
    await expect(hueButtons).toHaveCount(8);
    const allHues = hueButtons.first().locator('[aria-hidden="true"]');
    await expect(allHues).toBeVisible();
    await expect(allHues).not.toHaveCSS("background-image", "none");
    for (const button of (await hueButtons.all()).slice(1)) {
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expect(cards.first()).toBeVisible();
      await expect(titles).not.toHaveText(popular);
    }
    await hueButtons.first().click();
    await expect(titles).toHaveText(popular);

    const search = page.getByRole("textbox", { name: "Run theme search" });
    await expect(search).toBeVisible();
    await search.fill("Titanium Ice");
    await expect(cards).toHaveCount(1);
    await expect(titles).toHaveText(["Titanium Ice"]);
    await expect(page.getByTestId("feed-count-pill")).toHaveCount(0);
    await search.clear();
    await expect(titles).toHaveText(popular);
    await expect(page.getByTestId("feed-count-pill")).toHaveCount(0);

    const themeToggle = page.getByTestId("feed-theme-toggle");
    await themeToggle.click();
    const lightRoot = page.locator("[data-theme='light']").first();
    await expect(lightRoot).toBeVisible();
    const lightBg = await lightRoot.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(lightBg, "Light Feed background must be Pure White #FFFFFF").toBe("rgb(255, 255, 255)");
    await themeToggle.click();
    await expect(page.locator("[data-theme='dark']").first()).toBeVisible();

    const remixLink = await openFirstTheme(page);
    const overflowX = await page.evaluate(() =>
      Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    );
    expect(overflowX, "Feed introduced horizontal overflow").toBe(0);

    await remixLink.click();
    await page.locator(".monaco-editor .view-lines").waitFor({ state: "visible", timeout: 20_000 });
    expect(page.url()).toMatch(/\/studio|\bv=studio\b/);

    expect(consoleErrors, `Console errors: ${consoleErrors.join("; ")}`).toHaveLength(0);
    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toHaveLength(0);
  });

  test("live feed - sort transition, filters, detail modal @live-feed", async ({ page }) => {
    await page.goto("/themes");
    const status = page.getByRole("status").first();
    const cards = page.getByRole("article");
    await expect(status).toHaveText("Live themes");
    await expect(cards.first()).toBeVisible();
    const titles = cards.getByRole("heading");
    const initialTitles = await titles.allTextContents();
    const initialCount = initialTitles.length;

    // Keep Recent in flight until the user has switched back to Popular.
    const ranked = "**/rest/v1/rpc/feed_ranked";
    const recent = page.waitForRequest(
      (request) =>
        request.url().endsWith("/feed_ranked") &&
        request.method() === "POST" &&
        request.postDataJSON().feed_sort === "Recent",
    );
    let resume!: () => void;
    const held = new Promise<void>((resolve) => {
      resume = resolve;
    });
    await page.route(ranked, async (route) => {
      const request = route.request();
      if (request.method() === "POST" && request.postDataJSON().feed_sort === "Recent") await held;
      await route.fallback();
    });
    const popular = page.getByRole("button", { name: "Popular", exact: true });
    try {
      await page.getByRole("button", { name: "New", exact: true }).click();
      await recent;
      await popular.click();
      await expect(popular).toHaveAttribute("aria-pressed", "true");
    } finally {
      resume();
    }
    await expect(status).toHaveText("Live themes");
    await expect(titles).toHaveText(initialTitles);

    const green = page.waitForResponse(
      (response) =>
        response.url().endsWith("/feed_ranked") &&
        response.request().method() === "POST" &&
        response.request().postDataJSON().hue_min === 90 &&
        response.ok(),
    );
    const hues = page.getByRole("group", { name: "Hue filter" });
    await hues.getByRole("button", { name: /^Mint/ }).click();
    await green;
    await expect(status).toHaveText("Live themes");
    await expect.poll(() => cards.count()).toBeLessThanOrEqual(initialCount);
    await hues.getByRole("button", { name: /^All/ }).click();
    await expect(status).toHaveText("Live themes");
    await expect(titles).toHaveText(initialTitles);

    await openFirstTheme(page);
  });
});
