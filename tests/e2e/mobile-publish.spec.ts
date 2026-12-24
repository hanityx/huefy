import { expect, test, type Page } from "@playwright/test";

// /api/publish and theme_detail are fulfilled in the browser; nothing reaches a backend.
const theme = {
  id: "7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f",
  handle: "community",
  name: "Mobile Pine",
  recipe: { schema: 1, name: "Mobile Pine", hue: 162, mood: "safe", appearance: "dark", seed: 42 },
  parent_id: null,
  install_count: 0,
  like_count: 0,
  created_at: "2026-12-18T00:00:00.000Z",
};
const deleteToken = `Mob_0001_${"a".repeat(34)}`;
const TOKENS_KEY = "huefy:delete-tokens:v1";

async function mockPublishBackend(page: Page) {
  await page.route("**/api/publish", (route) =>
    route.fulfill({ status: 201, contentType: "application/json", json: { theme, deleteToken } }),
  );
  await page.route("**/rest/v1/rpc/**", (route) =>
    route.fulfill({
      status: 200,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "POST, OPTIONS",
      },
      json: route.request().url().endsWith("/theme_detail") ? [theme] : [],
    }),
  );
}

async function publishFromMobileSheet(page: Page) {
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Publish to Themes" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Theme name").fill(theme.name);
  const [request] = await Promise.all([
    page.waitForRequest("**/api/publish"),
    dialog.getByRole("button", { name: "Publish", exact: true }).click(),
  ]);
  expect(request.method()).toBe("POST");
  expect(request.postDataJSON()).toMatchObject({
    name: theme.name,
    recipe: { schema: 1, name: theme.name },
  });
  await expect(page).toHaveURL(new RegExp(`/theme/${theme.id}$`));
}

test.describe("mobile Studio publish", { tag: "@feed-fixture" }, () => {
  test.use({ locale: "en-US" });

  for (const [width, height] of [
    [390, 844],
    [640, 900],
  ] as const) {
    test(`Publish stays visible and opens the dialog at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/studio");
      const sheet = page.getByRole("group", { name: "Studio mobile sections" }).locator("..");
      const publish = sheet.getByRole("button", { name: "Publish", exact: true });
      const pin = sheet.getByRole("button", { name: "Pin", exact: true });
      await expect(publish).toBeInViewport({ ratio: 1 });
      await expect(pin).toBeInViewport({ ratio: 1 });
      const [pinBox, publishBox] = [await pin.boundingBox(), await publish.boundingBox()];
      expect(publishBox!.x).toBeGreaterThanOrEqual(pinBox!.x + pinBox!.width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      // The VS Code deeplink stays off the phone layout.
      await expect(
        page.getByRole("link", { name: "Apply in VS Code" }).filter({ visible: true }),
      ).toHaveCount(0);
      await publish.click();
      await expect(page.getByRole("dialog", { name: "Publish to Themes" })).toBeVisible();
    });
  }

  test("warns when the delete token cannot be stored and keeps delete for this tab", async ({
    page,
  }) => {
    await page.addInitScript((key) => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function setItem(name: string, value: string) {
        if (name === key)
          throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
        return original.call(this, name, value);
      };
    }, TOKENS_KEY);
    await mockPublishBackend(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/studio");
    await publishFromMobileSheet(page);

    await expect(page.getByTestId("publish-notice")).toHaveText(
      "Theme published. Browser storage is full or blocked, so you can delete it only until this tab closes.",
    );
    await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), TOKENS_KEY)).toBeNull();
  });

  test("tells the user when the oldest stored delete token is dropped", async ({ page }) => {
    await page.addInitScript((key) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      const entries = Array.from({ length: 500 }, (_, index) => ({
        id: `old-${index}`,
        token: `Old_${String(index).padStart(4, "0")}_${"b".repeat(34)}`,
        savedAt: 1_000 - index,
      }));
      localStorage.setItem(key, JSON.stringify(entries));
    }, TOKENS_KEY);
    await mockPublishBackend(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/studio");
    await publishFromMobileSheet(page);

    await expect(page.getByTestId("publish-notice")).toHaveText(
      "Theme published. This browser keeps delete access for your latest 500 themes, so the oldest was dropped.",
    );
    const stored = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) ?? "[]"),
      TOKENS_KEY,
    );
    expect(stored).toHaveLength(500);
    expect(stored[0].id).toBe(theme.id);
    expect(stored.some((entry: { id: string }) => entry.id === "old-499")).toBe(false);
  });

  test("blocks anonymous publish upfront with 0 POST /api/publish calls when both localStorage and sessionStorage throw @check-publish", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Storage.prototype.setItem = function blockedSetItem() {
        throw new DOMException("Storage access is blocked.", "SecurityError");
      };
    });
    let publishRequests = 0;
    await page.route("**/api/publish", (route) => {
      publishRequests += 1;
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        json: { theme, deleteToken },
      });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/studio");
    await page.getByRole("button", { name: "Publish", exact: true }).click();

    const dialog = page.getByRole("dialog", { name: "Publish to Themes" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("publish-storage-blocked")).toHaveText(
      "Anonymous publishing needs browser storage (localStorage or sessionStorage) to keep your delete permission. Allow site storage or free up space, then try again.",
    );
    await expect(dialog.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();

    // Even pressing Enter inside the form must not trigger POST /api/publish.
    const titleInput = dialog.getByLabel("Theme name");
    await titleInput.fill(theme.name);
    await titleInput.press("Enter");
    await expect(page).toHaveURL(/\/studio$/);
    expect(publishRequests).toBe(0);
  });

  test("preserves reload-safe delete when only localStorage throws and sessionStorage works", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const originalSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function setItem(name: string, value: string) {
        if (this === window.localStorage) {
          throw new DOMException("localStorage is blocked.", "SecurityError");
        }
        return originalSetItem.call(this, name, value);
      };
    });
    await mockPublishBackend(page);
    const deletePayloads: Array<{ themeId?: string; deleteToken?: string }> = [];
    await page.route("**/api/theme-delete", async (route) => {
      deletePayloads.push(
        route.request().postDataJSON() as { themeId?: string; deleteToken?: string },
      );
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        json: { deleted: true },
      });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/studio");
    await publishFromMobileSheet(page);

    await expect(page.getByTestId("publish-notice")).toHaveText(
      "Theme published. Browser storage is full or blocked, so you can delete it only until this tab closes.",
    );
    await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeVisible();

    // Reload the tab: delete permission survives via sessionStorage and deletion succeeds.
    await page.reload();
    const deleteButton = page.getByRole("button", { name: "Delete", exact: true });
    await expect(deleteButton).toBeVisible();
    await deleteButton.click();
    await page.getByRole("button", { name: "Confirm delete", exact: true }).click();

    await expect.poll(() => deletePayloads.length).toBe(1);
    expect(deletePayloads[0]).toEqual({ themeId: theme.id, deleteToken });
  });
});
