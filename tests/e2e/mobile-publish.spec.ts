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
const LEGACY_KEY = "huefy:delete-tokens:v1";
const TOKENS_KEY = "huefy:delete-token:v2:" + theme.id;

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
      const dialog = page.getByRole("dialog", { name: "Publish to Themes" });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByLabel("Theme name")).toBeVisible();
      await expect(dialog.getByText(/Keep your delete key private/i)).toHaveCount(0);
    });
  }

  test("reuses a lost request across role selection, reload and another tab @check-recover", async ({
    page,
    browser,
    baseURL,
  }) => {
    const attempts: unknown[] = [];
    const rows = new Map<string, typeof theme>();
    const context = page.context();
    await context.route("**/api/publish", (route) => {
      const body = route.request().postDataJSON();
      attempts.push(body);
      rows.set(body.requestId, theme);
      if (attempts.length < 4) return route.abort();
      return route.fulfill({ status: 201, json: { theme, deleteToken } });
    });
    await context.route("**/rest/v1/rpc/**", (route) =>
      route.fulfill({ json: route.request().url().endsWith("/theme_detail") ? [theme] : [] }),
    );
    const button = { name: "Publish", exact: true };
    const publish = async () => {
      await page.getByRole("button", button).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Theme name").fill(theme.name);
      await dialog.getByRole("button", button).click();
      await expect(dialog.getByText(/Could not confirm publication/)).toBeVisible();
      await dialog.getByRole("button", { name: "Cancel" }).click();
    };
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/studio");
    await page.getByRole("button", { name: "Apply option 2", exact: true }).first().click();
    await publish();
    await page
      .getByRole("button", { name: /^Comment color / })
      .first()
      .click();
    await publish();
    expect(attempts[1]).toEqual(attempts[0]);
    await page.reload();
    await publish();
    expect(attempts[2]).toEqual(attempts[0]);
    const other = await context.newPage();
    await other.goto("/studio");
    await other.getByRole("button", button).click();
    await other.getByRole("button", { name: /Retry.*Mobile Pine/ }).click();
    await expect(other).toHaveURL(new RegExp("/theme/" + theme.id + "$"));
    expect(attempts[3]).toEqual(attempts[0]);
    expect(rows.size).toBe(1);
    await other.reload();
    const reader = await browser.newPage({ baseURL, locale: "en-US" });
    await reader.route("**/rest/v1/rpc/**", (route) =>
      route.fulfill({
        json: route.request().url().endsWith("/feed_ranked") ? [...rows.values()] : [],
      }),
    );
    const cards = reader.locator("article").filter({ hasText: theme.name });
    await reader.goto("/themes");
    await expect(cards).toHaveCount(1);
    await other.route("**/api/theme-delete", (route) => {
      const body = route.request().postDataJSON();
      if (body.themeId === theme.id && body.deleteToken === deleteToken) rows.clear();
      return route.fulfill({ json: { deleted: !rows.size } });
    });
    await other.getByRole("button", { name: "Delete", exact: true }).click();
    await other.getByRole("button", { name: "Confirm delete", exact: true }).click();
    await expect(other).toHaveURL(/\/themes$/);
    const read = reader.waitForResponse("**/rpc/feed_ranked");
    await reader.reload();
    expect(await (await read).json()).toEqual([]);
    await expect(cards).toHaveCount(0);
    await reader.close();
  });

  test("simultaneous identical submissions keep one request and one retry @check-same-post", async ({
    page,
    context,
  }) => {
    const second = await context.newPage();
    const posts = new Map<Page, string | null>();
    const both = Promise.withResolvers<void>();
    await context.route("**/api/publish", async (route) => {
      const request = route.request();
      posts.set(request.frame().page(), request.postData());
      if (posts.size === 2) both.resolve();
      await both.promise;
      await route.abort();
    });

    const tabs = [page, second];
    const publish = { name: "Publish", exact: true };
    await Promise.all(
      tabs.map(async (tab) => {
        await tab.goto("/studio");
        await tab.getByRole("button", publish).click();
        await tab.getByLabel("Theme name").fill(theme.name);
      }),
    );
    await Promise.all(
      tabs.map(async (tab) => {
        const dialog = tab.getByRole("dialog");
        await dialog.getByRole("button", publish).click();
        await expect(dialog.getByText(/Could not confirm publication/)).toBeVisible();
      }),
    );
    expect(posts.size).toBe(2);
    expect(JSON.parse(posts.get(page)!).requestId).toBeTruthy();
    expect(posts.get(second)).toBe(posts.get(page));
    await second.close();
    await page.reload();
    await page.getByRole("button", publish).click();
    await expect(page.getByRole("button", { name: /Retry.*Mobile Pine/ })).toHaveCount(1);
  });

  test("keeps both rights when two tabs finish distinct publications together @check-concurrent", async ({
    page,
  }) => {
    const context = page.context();
    const second = await context.newPage();
    const pair = [
      theme,
      { ...theme, name: "Mobile Birch", id: "9e4bb03a-68fd-4ae8-a3a9-5fd204639dbc" },
    ];
    const both = Promise.withResolvers<void>();
    let arrivals = 0;
    await context.route("**/api/publish", async (route) => {
      const row = pair.find((row) => row.name === route.request().postDataJSON().name)!;
      if (++arrivals === 2) both.resolve();
      await both.promise;
      await route.fulfill({ status: 201, json: { theme: row, deleteToken } });
    });
    await context.route("**/rest/v1/rpc/**", (route) =>
      route.fulfill({
        json: route.request().url().endsWith("/theme_detail")
          ? pair.filter((row) => row.id === route.request().postDataJSON().theme)
          : [],
      }),
    );
    await Promise.all(
      [page, second].map(async (tab, index) => {
        await tab.goto("/studio");
        const button = { name: "Publish", exact: true };
        await tab.getByRole("button", button).click();
        const dialog = tab.getByRole("dialog");
        await dialog.getByLabel("Theme name").fill(pair[index].name);
        await dialog.getByRole("button", button).click();
        await expect(tab).toHaveURL(new RegExp(pair[index].id + "$"));
      }),
    );
    const owner = await context.newPage();
    await Promise.all([page.close(), second.close()]);
    for (const row of pair) {
      await owner.goto("/theme/" + row.id);
      await expect(owner.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
    }
  });

  test("resaves a session key without another POST and closes the original pending request @check-resave", async ({
    page,
  }) => {
    await mockPublishBackend(page);
    const published: string[] = [];
    page.on("request", (req) => {
      if (req.url().endsWith("/api/publish")) published.push(req.url());
    });
    await page.goto("/studio");
    await page.evaluate((key) => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, value) {
        if (this === localStorage && name === key) {
          Storage.prototype.setItem = original;
          throw new DOMException("Full", "QuotaExceededError");
        }
        original.call(this, name, value);
      };
    }, TOKENS_KEY);
    await publishFromMobileSheet(page);
    await expect(page.getByTestId("publish-notice")).toContainText("before closing this tab");
    await page.getByRole("button", { name: "Save key again" }).click();
    await expect(page.getByText("Delete key saved in this browser.")).toBeVisible();
    expect(published).toHaveLength(1);
    expect(
      await page.evaluate(() =>
        Object.keys(localStorage).some((key) => key.startsWith("huefy:publish:v2:")),
      ),
    ).toBe(false);
  });

  test("backs up a memory-only key and restores it on the same theme after reload @check-backup", async ({
    page,
  }) => {
    await mockPublishBackend(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/studio");
    await page.evaluate((key) => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, value) {
        if (name !== key) original.call(this, name, value);
      };
    }, TOKENS_KEY);
    await publishFromMobileSheet(page);
    await expect(page.getByTestId("publish-notice")).toContainText("before reloading");
    await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
    const pending = () =>
      page.evaluate(
        () => Object.keys(localStorage).filter((k) => k.startsWith("huefy:publish:v2:")).length,
      );
    expect(await pending()).toBe(1);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Back up delete key" }).click();
    const backup = await (await download).path();
    await page.reload();
    await page.locator("summary").filter({ hasText: "Restore delete key" }).click();
    await page.getByLabel("Restore delete key").setInputFiles(backup);
    await expect(page.getByText("Delete key saved in this browser.")).toBeVisible();
    expect(await pending()).toBe(0);
    await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
  });

  test("requires a new publication decision after a v1 option and role change @check-v1-upgrade", async ({
    page,
  }) => {
    await mockPublishBackend(page);
    const requests: string[] = [];
    page.on("request", (request) => {
      if (request.url().endsWith("/api/publish")) requests.push(request.postDataJSON().requestId);
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/studio");
    await page.getByRole("button", { name: "Apply option 2", exact: true }).first().click();
    await page
      .getByRole("button", { name: /^Comment color / })
      .first()
      .click();

    // v1 used the selected role's recipe, still exposed by the Apply link.
    const href = await page
      .getByRole("link", { name: /in VS Code$/, includeHidden: true })
      .first()
      .getAttribute("href");
    const recipe = JSON.parse(
      Buffer.from(new URL(href!).searchParams.get("r")!, "base64").toString(),
    );
    const name = "River Mist";
    const data = { name, recipe: { ...recipe, name }, parentId: recipe.parentId ?? null };
    const legacy = await page.evaluate(async (input) => {
      const hash = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(JSON.stringify(input)),
      );
      const key = "huefy:publish:v1:" + btoa(String.fromCharCode(...new Uint8Array(hash)));
      const id = crypto.randomUUID();
      localStorage.setItem(key, id);
      return { key, id };
    }, data);
    await page.reload();
    await page
      .getByRole("button", { name: /^String color / })
      .first()
      .click();
    const button = { name: "Publish", exact: true };
    await page.getByRole("button", button).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Theme name").fill(name);
    await dialog.getByRole("button", button).click();
    const startNew = dialog.getByRole("button", { name: "Publish as new" });
    await expect(startNew).toBeVisible();
    expect(requests).toHaveLength(0);
    await startNew.click();
    await expect(page).toHaveURL(new RegExp("/theme/" + theme.id + "$"));
    expect(requests).toHaveLength(1);
    expect(requests[0] !== legacy.id).toBe(true);
    expect(await page.evaluate(({ key }) => localStorage.getItem(key), legacy)).toBeNull();
  });

  test("requires an explicit new publication after expiry @check-expiry", async ({ page }) => {
    await mockPublishBackend(page);
    const requests: string[] = [];
    await page.route("**/api/publish", (route) => {
      requests.push(route.request().postDataJSON().requestId);
      return requests.length === 1 ? route.abort() : route.fallback();
    });
    await page.goto("/studio");
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Theme name").fill(theme.name);
    const publish = dialog.getByRole("button", { name: "Publish", exact: true });
    await publish.click();
    await expect(dialog.getByText(/Could not confirm publication/)).toBeVisible();
    await page.clock.setFixedTime(new Date(Date.now() + 49 * 3600000));
    await publish.click();
    const startNew = dialog.getByRole("button", { name: "Publish as new" });
    await expect(startNew).toBeVisible();
    expect(requests).toHaveLength(1);
    await startNew.click();
    await expect(page).toHaveURL(new RegExp("/theme/" + theme.id + "$"));
    expect(new Set(requests).size).toBe(2);
  });

  test("preserves all 500 legacy keys when a new theme is published @check-legacy", async ({
    page,
  }) => {
    await page.addInitScript((key) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      const entries = Array.from({ length: 500 }, (_, index) => ({
        id: `old-${index}`,
        token: `Old_${String(index).padStart(4, "0")}_${"b".repeat(34)}`,
        savedAt: 1_000 - index,
      }));
      localStorage.setItem(key, JSON.stringify(entries));
    }, LEGACY_KEY);
    await mockPublishBackend(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/studio");
    await publishFromMobileSheet(page);
    await expect(page.getByTestId("publish-notice")).toHaveCount(0);
    const stored = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) ?? "[]"),
      LEGACY_KEY,
    );
    expect(stored).toHaveLength(501);
    expect(stored[0].id).toBe("old-0");
    expect(stored[499].id).toBe("old-499");
    expect(stored[500].id).toBe(theme.id);
    expect(await page.evaluate((key) => localStorage.getItem(key) !== null, TOKENS_KEY)).toBe(true);
  });

  test("a second tab filling local storage cannot silently downgrade an open form @check-quota", async ({
    page,
    context,
  }) => {
    const other = await context.newPage();
    await other.goto("/studio");
    await page.bringToFront();
    await page.goto("/studio");
    let posts = 0;
    await page.route("**/api/publish", (route) => {
      posts++;
      return route.abort();
    });
    const publish = { name: "Publish", exact: true };
    await page.getByRole("button", publish).click();
    const dialog = page.getByRole("dialog", { name: "Publish to Themes" });
    await dialog.getByLabel("Theme name").fill(theme.name);
    await expect(dialog).not.toContainText("Only this tab can retry or delete");

    // Fill this isolated context's real quota after the opening storage probe.
    await other.evaluate(() => {
      let index = 0;
      for (let size = 256 * 1024; size >= 16; size /= 2) {
        const value = "x".repeat(size);
        try {
          while (index < 100) localStorage.setItem("fixture:" + index++, value);
        } catch (error) {
          if (!(error instanceof DOMException && error.name === "QuotaExceededError")) throw error;
        }
      }
    });
    await dialog.getByRole("button", publish).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    expect(posts).toBe(0);
    await expect(dialog.getByTestId("publish-storage-blocked")).toBeVisible();
    expect(
      await page.evaluate(() =>
        Object.keys(sessionStorage).some((key) => key.startsWith("huefy:publish:v2:")),
      ),
    ).toBe(false);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(dialog.getByRole("button", publish)).toBeDisabled();

    // Opening a fresh form with a visible tab-only warning is an intentional choice.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", publish).click();
    await expect(dialog).toContainText("Only this tab can retry or delete");
    await dialog.getByLabel("Theme name").fill(theme.name);
    await dialog.getByRole("button", publish).click();
    await expect(dialog.getByText(/Could not confirm publication/)).toBeVisible();
    expect(posts).toBe(1);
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

  for (const blocked of ["key alone", "all local storage"]) {
    test(`preserves reload-safe delete when blocked: ${blocked}`, async ({ page }) => {
      await page.addInitScript(
        (key) => {
          const originalSetItem = Storage.prototype.setItem;
          Storage.prototype.setItem = function setItem(name: string, value: string) {
            if (this === window.localStorage && (!key || name === key)) {
              throw new DOMException("localStorage is blocked.", "SecurityError");
            }
            return originalSetItem.call(this, name, value);
          };
        },
        blocked === "key alone" ? TOKENS_KEY : null,
      );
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

      await expect(page.getByTestId("publish-notice")).toContainText("before closing this tab");
      await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeVisible();

      // Reload the tab: delete permission survives via sessionStorage and deletion succeeds.
      await page.reload();
      const deleteButton = page.getByRole("button", { name: "Delete", exact: true });
      await expect(deleteButton).toBeVisible();
      await deleteButton.click();
      await page.getByRole("button", { name: "Confirm delete", exact: true }).click();

      await expect.poll(() => deletePayloads.length).toBe(1);
      expect(deletePayloads[0]).toEqual({ themeId: theme.id, deleteToken });
      await expect(page).toHaveURL(/\/themes$/);
      expect(
        await page.evaluate(() =>
          [...Object.keys(localStorage), ...Object.keys(sessionStorage)].some((k) =>
            k.startsWith("huefy:publish:v2:"),
          ),
        ),
      ).toBe(false);
    });
  }
});
