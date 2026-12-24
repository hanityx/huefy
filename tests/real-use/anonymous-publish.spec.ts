import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

test.use({ locale: "en-US", trace: "off", video: "off" });

async function publish(page: Page, title: string, navigate = true) {
  if (navigate) await page.goto("/studio");
  const button = { name: "Publish", exact: true };
  await page.getByRole("button", button).click();
  const dialog = page.getByRole("dialog", { name: "Publish to Themes" });
  await dialog.getByLabel("Theme name").fill(title);
  await dialog.getByRole("button", button).click();
}

test("lost replies: retry the same publication once and recover deletion after reload", async ({
  page,
  browser,
  baseURL,
}) => {
  test.skip(process.env.HUEFY_SUPABASE_LIVE_WRITE_SMOKE !== "1", "Disposable backend only");
  expect(new URL(baseURL!).hostname).toMatch(/^(127\.0\.0\.1|localhost)$/);
  const title = "Pine " + randomUUID().slice(0, 8);
  await page.setViewportSize({ width: 1280, height: 900 });
  let originalId: string | undefined;
  let originalBody: string | null = null;
  await page.route(
    "**/api/publish",
    async (route) => {
      if (originalBody === null) originalBody = route.request().postData();
      else expect(route.request().postData() === originalBody).toBe(true);
      // Both requests reach the real backend before either reply reaches the page.
      const [first, duplicate] = await Promise.all([
        route.fetch({ maxRetries: 0 }),
        route.fetch({ maxRetries: 0 }),
      ]);
      expect([first.status(), duplicate.status()]).toEqual([201, 201]);
      originalId ??= (await first.json()).theme.id;
      expect((await first.json()).theme.id).toBe(originalId);
      expect((await duplicate.json()).theme.id).toBe(originalId);
      await route.abort();
    },
    { times: 2 },
  );
  await publish(page, title);
  await expect(
    page.getByText("Could not confirm publication. Retry without changing the theme."),
  ).toBeVisible();
  expect(originalId).toBeTruthy();

  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page
    .getByRole("button", { name: /^Comment color / })
    .first()
    .click();
  await publish(page, title, false);
  await expect(page.getByText(/Could not confirm publication/)).toBeVisible();
  await page.close();

  // A new tab recovers from the journal without reconstructing the form.
  const retry = await page.context().newPage();
  await retry.goto("/studio");
  await retry.getByRole("button", { name: "Publish", exact: true }).click();
  const published = retry.waitForResponse("**/api/publish");
  await retry.getByRole("button", { name: "Retry · " + title, exact: true }).click();
  const response = await published;
  expect(response.request().postData() === originalBody).toBe(true);
  expect(response.status()).toBe(201);
  expect((await response.json()).theme.id).toBe(originalId);
  await expect(retry).toHaveURL(new RegExp(`/theme/${originalId}$`));
  await retry.reload();
  const reader = await browser.newPage({ baseURL, locale: "en-US" });
  const feed = reader.waitForResponse("**/rpc/feed_ranked");
  await reader.goto("/themes");
  const rows = await (await feed).json();
  expect(rows.filter((row: { name: string }) => row.name === title)).toMatchObject([
    { id: originalId },
  ]);
  const cards = reader.locator("article").filter({ hasText: title });
  await expect(cards).toHaveCount(1);

  await retry.route(
    "**/api/theme-delete",
    async (route) => {
      const deletion = await route.fetch({ maxRetries: 0 });
      expect(deletion.status()).toBe(200);
      await route.abort();
    },
    { times: 1 },
  );
  const remove = async () => {
    await retry.getByRole("button", { name: "Delete", exact: true }).click();
    await retry.getByRole("button", { name: "Confirm delete", exact: true }).click();
  };
  await remove();
  await expect(retry.getByText("Could not confirm deletion. Try again.")).toBeVisible();
  const repeated = retry.waitForResponse("**/api/theme-delete");
  await remove();
  expect(await (await repeated).json()).toEqual({ error: "not_found" });
  await expect(retry).toHaveURL(/\/themes$/);
  // A late delivery of the original request must not resurrect a deleted theme.
  const delayed = await retry.evaluate(async (body) => {
    const result = await fetch("/api/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    return result.status;
  }, response.request().postData());
  expect(delayed).toBe(410);
  const read = reader.waitForResponse("**/rpc/feed_ranked");
  await reader.reload();
  const publishedRows = await (await read).json();
  expect(publishedRows.some((row: { id: string }) => row.id === originalId)).toBe(false);
  await expect(cards).toHaveCount(0);
  await reader.close();
});

for (const remove of [false, true]) {
  test(`retry the old tab's form after recovery (delete: ${remove})`, async ({ page, baseURL }) => {
    test.skip(process.env.HUEFY_SUPABASE_LIVE_WRITE_SMOKE !== "1", "Disposable backend only");
    expect(new URL(baseURL!).hostname).toMatch(/^(127\.0\.0\.1|localhost)$/);
    const title = "Birch " + randomUUID().slice(0, 8);
    await page.route(
      "**/api/publish",
      async (route) => {
        expect((await route.fetch({ maxRetries: 0 })).status()).toBe(201);
        await route.abort();
      },
      { times: 1 },
    );
    await publish(page, title);
    await expect(page.getByText(/Could not confirm publication/)).toBeVisible();
    const other = await page.context().newPage();
    const recovered = other.waitForResponse("**/api/publish");
    await publish(other, title);
    const original = await recovered;
    const id = (await original.json()).theme.id;
    await expect(other).toHaveURL(new RegExp("/theme/" + id + "$"));
    if (remove) {
      await other.getByRole("button", { name: "Delete", exact: true }).click();
      await other.getByRole("button", { name: "Confirm delete", exact: true }).click();
      await expect(other).toHaveURL(/\/themes$/);
    }
    const stale = page.waitForResponse("**/api/publish");
    await page.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }).click();
    const result = await stale;
    expect(result.request().postDataJSON().requestId).toBe(
      original.request().postDataJSON().requestId,
    );
    expect(result.status()).toBe(remove ? 410 : 201);
    if (remove) {
      await expect(page.getByText(/This theme was deleted/)).toBeVisible();
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      const fresh = page.waitForResponse("**/api/publish");
      await publish(page, title);
      const republished = await fresh;
      expect(republished.status()).toBe(201);
      expect((await republished.json()).theme.id).not.toBe(id);
    } else {
      expect((await result.json()).theme.id).toBe(id);
    }
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("button", { name: "Confirm delete", exact: true }).click();
    await expect(page).toHaveURL(/\/themes$/);
  });
}
