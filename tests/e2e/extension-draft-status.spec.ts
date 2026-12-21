import { expect, test, type Page } from "@playwright/test";

type WireRequest = { type: string; requestId?: string };
type DeferredHost = Window & {
  __requests: WireRequest[];
  __readDraftCache: () => unknown;
  __finishRestore: (ok: boolean) => void;
  __finishSave: (ok: boolean) => void;
  acquireVsCodeApi: () => object;
};

const addDeferredHost = (page: Page) =>
  page.addInitScript(() => {
    const host = window as DeferredHost;
    let state: Record<string, unknown> = {};
    host.__requests = [];
    host.__readDraftCache = () => state["huefy.studioDraft.v1"];
    const respond = (type: string, forRequest: string, ok: boolean, extras: object) => {
      const requestId = [...host.__requests]
        .reverse()
        .find((r) => r.type === forRequest)?.requestId;
      if (!requestId) throw new Error("Fixture request not sent: " + forRequest);
      window.dispatchEvent(
        new MessageEvent("message", { data: { type, requestId, ok, ...extras } }),
      );
    };
    host.__finishRestore = (ok) =>
      respond("studio-draft-state", "request-studio-draft", ok, {
        draft: null,
        ...(ok ? {} : { error: "Fixture read failed" }),
      });
    host.__finishSave = (ok) =>
      respond("studio-draft-result", "save-studio-draft", ok, {
        ...(ok ? { revision: 1 } : { error: "Fixture storage failed" }),
      });
    host.acquireVsCodeApi = () => ({
      getState: () => state,
      setState: (next: Record<string, unknown>) => {
        state = next;
        return state;
      },
      postMessage: (request: WireRequest) => {
        host.__requests.push(request);
      },
    });
  });

const studio = (page: Page) => page.locator('[data-route="extension-studio"]');
const draftStatus = (page: Page) => studio(page).getByText("DRAFT", { exact: true }).locator("..");
const requestCount = (page: Page, type: string) =>
  page.evaluate(
    (t) => (window as DeferredHost).__requests.filter((r) => r.type === t).length,
    type,
  );

test("first open waits for VS Code before saying whether a saved draft exists", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await addDeferredHost(page);
  await page.goto("/");

  await expect.poll(() => requestCount(page, "request-studio-draft")).toBe(1);
  await expect(draftStatus(page)).toContainText("checking VS Code…");
  await expect(draftStatus(page)).not.toContainText(/saved|local copy/i);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  expect(await requestCount(page, "save-studio-draft")).toBe(0);

  await page.evaluate(() => (window as DeferredHost).__finishRestore(true));
  await expect(draftStatus(page)).toContainText("no saved draft");
  expect(await requestCount(page, "save-studio-draft")).toBe(0);
});

test("separates a locally cached edit, failed restore, save retry, and acknowledged draft", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await addDeferredHost(page);
  await page.goto("/");
  const view = studio(page);

  await expect.poll(() => requestCount(page, "request-studio-draft")).toBe(1);
  const fineTune = view.getByRole("button", { name: "Fine-tune", exact: true });
  await fineTune.click();
  const input = view.getByRole("textbox", { name: "Background HEX value", exact: true });
  await input.fill("#234768");
  await input.press("Enter");

  await expect(draftStatus(page)).toContainText("local copy · checking…");
  expect(await requestCount(page, "save-studio-draft")).toBe(0);
  expect(await page.evaluate(() => (window as DeferredHost).__readDraftCache())).toMatchObject({
    editingTheme: { ui: { background: "#234768" } },
  });
  await expect(input).toBeFocused();

  await page.evaluate(() => (window as DeferredHost).__finishRestore(false));
  await expect(draftStatus(page)).toContainText("restore failed");
  await expect(
    view.getByRole("alert").filter({ hasText: "Couldn't restore the saved draft" }),
  ).toBeVisible();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("#234768");
  expect(await requestCount(page, "save-studio-draft")).toBe(0);

  // Close the editing sheet before operating the banner beneath it.
  await page.keyboard.press("Escape");
  const retry = view.getByRole("button", { name: "Retry", exact: true });
  await retry.click();
  await expect.poll(() => requestCount(page, "request-studio-draft")).toBe(2);
  await expect(draftStatus(page)).toContainText("local copy · checking…");

  await page.evaluate(() => (window as DeferredHost).__finishRestore(true));
  await expect.poll(() => requestCount(page, "save-studio-draft")).toBe(1);
  await expect(draftStatus(page)).toContainText("saving...");
  await page.evaluate(() => (window as DeferredHost).__finishSave(false));
  await expect(draftStatus(page)).toContainText("Save failed");
  await retry.click();
  await expect.poll(() => requestCount(page, "save-studio-draft")).toBe(2);
  await expect(draftStatus(page)).toContainText("saving...");

  await page.evaluate(() => (window as DeferredHost).__finishSave(true));
  await expect(draftStatus(page)).toContainText("1 edit · saved");
  await fineTune.click();
  await expect(input).toHaveValue("#234768");
});
