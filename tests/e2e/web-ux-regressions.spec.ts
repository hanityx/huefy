import { expect, test, type Page } from "@playwright/test";
import { defaultTheme } from "../../src/shared/model/models";

const forceLocalCatalog = async (page: Page) => {
  await page.route("**/rest/v1/rpc/feed_ranked", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "local catalog fixture" }),
    }),
  );
};

test.describe("web UX regressions", () => {
  test.use({ locale: "en-US" });

  test("editor font picker selects Fira Code via pointer and touch without premature blur close", async ({
    page,
  }, testInfo) => {
    await page.goto("/studio", { waitUntil: "domcontentloaded" });

    const trigger = page.getByTestId("editor-font-trigger");
    await expect(trigger).toBeVisible();
    await expect(trigger).toContainText("Geist Mono");

    await trigger.click();
    const firaOption = page.getByRole("option", { name: /Fira Code/ });
    await expect(firaOption).toBeVisible();

    if (testInfo.project.use.hasTouch) {
      await firaOption.tap();
    } else {
      await firaOption.click();
    }

    await expect(trigger).toContainText("Fira Code");
    await expect(page.locator(".monaco-editor .view-lines").first()).toHaveCSS(
      "font-family",
      /Fira Code/,
    );
    await expect
      .poll(() =>
        page.evaluate(() =>
          Array.from(document.fonts).some(
            (face) => /Fira Code/i.test(face.family) && face.status === "loaded",
          ),
        ),
      )
      .toBe(true);
    await expect(page.getByTestId("editor-font-menu")).toHaveCount(0);

    // Also verify pointer click on touch projects so both pointer and touch paths are covered.
    if (testInfo.project.use.hasTouch) {
      await trigger.click();
      const jetbrainsOption = page.getByRole("option", { name: /JetBrains Mono/ });
      await expect(jetbrainsOption).toBeVisible();
      await jetbrainsOption.click();
      await expect(trigger).toContainText("JetBrains Mono");
    }
  });

  test("Shift+Tab inside Feed preview modal stays trapped and never activates Load more behind it", async ({
    page,
  }) => {
    await forceLocalCatalog(page);
    await page.goto("/themes", { waitUntil: "domcontentloaded" });
    await expect(page.locator("article")).toHaveCount(18);
    const loadMore = page.getByTestId("feed-load-more");
    await expect(loadMore).toBeVisible();

    const previewBtn = page.getByRole("button", { name: /^Preview: / }).first();
    await page.locator("article").first().hover();
    await previewBtn.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Check Shift+Tab from initial focus, from Close button, and after focusing dialog panel.
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press("Shift+Tab");
      const activeInsideDialog = await dialog.evaluate((el) => el.contains(document.activeElement));
      expect(activeInsideDialog).toBe(true);
      await expect(loadMore).not.toBeFocused();
    }

    await dialog.getByRole("button", { name: "Close details" }).focus();
    await page.keyboard.press("Shift+Tab");
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await expect(loadMore).not.toBeFocused();

    await dialog.focus();
    await page.keyboard.press("Shift+Tab");
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await expect(loadMore).not.toBeFocused();

    await expect(page.locator("article")).toHaveCount(18);
  });

  test("Feed restores search, filters, and scroll after Studio -> Back, but resets on plain load", async ({
    page,
  }) => {
    await forceLocalCatalog(page);
    await page.goto("/themes", { waitUntil: "domcontentloaded" });
    await expect(page.locator("article")).toHaveCount(18);

    const search = page.getByPlaceholder("Search themes or @handle");
    await search.fill("@huefy");
    const newSort = page.getByRole("button", { name: "New", exact: true });
    await newSort.click();
    await expect(newSort).toHaveAttribute("aria-pressed", "true");

    const blueHue = page.getByRole("button", { name: /^Blue / });
    await blueHue.click();
    await expect(blueHue).toHaveAttribute("aria-pressed", "true");

    const targetCard = page.locator("article").nth(10);
    await targetCard.scrollIntoViewIfNeeded();
    const readScrollTop = () =>
      page.evaluate(() =>
        Math.max(window.scrollY, document.documentElement.scrollTop, document.body.scrollTop),
      );
    const targetScroll = await readScrollTop();
    expect(targetScroll).toBeGreaterThan(80);

    await targetCard.hover();
    await targetCard.getByRole("link", { name: /^Open in Studio:/ }).click();
    await expect(page).toHaveURL(/\/studio/);
    await expect(page.getByTestId("editor-font-trigger")).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/themes/);

    await expect(page.getByPlaceholder("Search themes or @handle")).toHaveValue("@huefy");
    await expect(page.getByRole("button", { name: "New", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByRole("button", { name: /^Blue / })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect.poll(readScrollTop).toBeGreaterThan(Math.max(50, targetScroll - 40));

    // Plain load must start fresh and must not globally retain previous state.
    await page.goto("/themes", { waitUntil: "domcontentloaded" });
    await expect(page.locator("article")).toHaveCount(18);
    await expect(page.getByPlaceholder("Search themes or @handle")).toHaveValue("");
    await expect(page.getByRole("button", { name: "Popular", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByRole("button", { name: /^All hues / })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await readScrollTop()).toBe(0);
  });

  test("Feed keeps the search after Studio -> Back when the browser's page start time drifts", async ({
    page,
  }) => {
    // Safari recalculates timeOrigin. Here every read differs, so the failure is not left to chance.
    await page.addInitScript(() => {
      const start = performance.timeOrigin;
      let reads = 0;
      Object.defineProperty(performance, "timeOrigin", { get: () => start + ++reads });
    });
    await forceLocalCatalog(page);
    await page.goto("/themes", { waitUntil: "domcontentloaded" });
    const search = page.getByPlaceholder("Search themes or @handle");
    await search.fill("@huefy");
    const card = page.locator("article").first();
    await card.hover();
    await card.getByRole("link", { name: /^Open in Studio:/ }).click();
    await expect(page.getByTestId("editor-font-trigger")).toBeVisible();

    await page.goBack();
    await expect(search).toHaveValue("@huefy");
  });

  test("English browser navigating from /ko/themes to author profile keeps Korean locale", async ({
    page,
  }) => {
    await forceLocalCatalog(page);
    await page.goto("/ko/themes", { waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("lang", "ko");
    await expect(page.getByTestId("feed-load-more")).toContainText("더 보기");

    const authorLink = page.locator("article a[href*='/profile/']").first();
    await expect(authorLink).toBeVisible();
    await authorLink.click();

    await expect(page).toHaveURL(/\/ko\/profile\//);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "ko");
    await expect(page.getByText(/개 테마 발행/)).toBeVisible();
    await expect(page.getByRole("link", { name: /← Themes/ })).toHaveAttribute(
      "href",
      "/ko/themes",
    );
  });

  test("truncated recipe query explains malformed input in active locale while retaining local draft", async ({
    page,
  }) => {
    const savedDraft = {
      ...defaultTheme,
      name: "Saved Local Draft",
      ui: {
        ...defaultTheme.ui,
        background: "#162436",
      },
    };
    await page.addInitScript((draft) => {
      if (!window.localStorage.getItem("huefy:theme:v1")) {
        window.localStorage.setItem("huefy:theme:v1", JSON.stringify(draft));
      }
    }, savedDraft);

    await page.goto("/ko/studio?recipe=eyJzY2hlbWEiOjEs", { waitUntil: "domcontentloaded" });

    const banner = page.getByTestId("invalid-recipe-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toHaveAttribute("role", "alert");
    await expect(banner).toContainText("삭제됐거나 잘못된 링크입니다");

    // Local draft is preserved rather than silently replaced.
    const readRenderedShellBg = () =>
      page
        .getByTestId("preview-tab-editor")
        .evaluate((el) => getComputedStyle(el).getPropertyValue("--shell-bg").trim().toLowerCase());
    await expect.poll(readRenderedShellBg).toBe("#162436");

    await banner.getByRole("button", { name: "현재 초안 유지" }).click();
    await expect(banner).toHaveCount(0);
    await expect(page).not.toHaveURL(/recipe=/);
    await expect.poll(readRenderedShellBg).toBe("#162436");
    const persisted = await page.evaluate(() =>
      JSON.parse(window.localStorage.getItem("huefy:theme:v1") ?? "{}"),
    );
    expect(persisted.name).toBe("Saved Local Draft");
    expect(persisted.ui?.background?.toLowerCase()).toBe("#162436");
  });
});
