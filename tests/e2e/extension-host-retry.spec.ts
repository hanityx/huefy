import { expect, test, type Page } from "@playwright/test";

type Request = { type: string; requestId?: string; live?: boolean; colorsOnly?: boolean };

const addControlledHost = (
  page: Page,
  options: {
    failApplyAt?: number;
    packResponses?: boolean;
  } = {},
) =>
  page.addInitScript(({ failApplyAt, packResponses }) => {
    const hostWindow = window as Window & {
      __qaRequests: Request[];
      acquireVsCodeApi: () => object;
    };
    hostWindow.__qaRequests = [];
    let persisted: unknown = {};
    let reverts = 0;
    let applies = 0;
    const emit = (data: object) =>
      queueMicrotask(() => window.dispatchEvent(new MessageEvent("message", { data })));
    hostWindow.acquireVsCodeApi = () => ({
      getState: () => persisted,
      setState: (state: unknown) => {
        persisted = state;
        return state;
      },
      postMessage: (request: Request) => {
        hostWindow.__qaRequests.push(request);
        const { requestId } = request;
        if (request.type === "request-studio-draft") {
          emit({
            type: "studio-draft-state",
            requestId,
            ok: true,
            draft: null,
            hasAppliedState: false,
          });
        } else if (request.type === "save-studio-draft") {
          emit({ type: "studio-draft-result", requestId, ok: true, revision: 1 });
        } else if (request.type === "apply-theme") {
          ++applies;
          if (packResponses && applies === 1) throw new Error("bridge unavailable");
          if (packResponses && applies === 2) return;
          const ok = applies !== failApplyAt;
          emit({
            type: "apply-result",
            requestId,
            ok,
            appliedAt: 3600000,
            colorsOnly: request.colorsOnly,
            live: request.live,
            ...(packResponses ? { changed: false, hasAppliedState: false } : {}),
            ...(ok
              ? {}
              : {
                  reason: "settings-conflict",
                  error:
                    "Blocked by Workspace settings overriding workbench.colorCustomizations / editor.background.",
                }),
          });
        } else if (request.type === "revert-theme") {
          const ok = ++reverts > 1;
          emit({
            type: "revert-result",
            requestId,
            ok,
            ...(ok ? {} : { error: "Fixture revert was interrupted" }),
          });
        }
      },
    });
  }, options);

const studio = (page: Page) => page.locator('[data-route="extension-studio"]');

const editBackground = async (page: Page, hex = "#234768") => {
  const fineTune = studio(page).getByRole("button", { name: "Fine-tune", exact: true });
  await fineTune.click();
  const input = studio(page).getByRole("textbox", { name: "Background HEX value", exact: true });
  await input.fill(hex);
  await input.press("Enter");
  await fineTune.click();
};

const requests = (page: Page) =>
  page.evaluate(() => (window as Window & { __qaRequests: Request[] }).__qaRequests);

const hostActions = async (page: Page) =>
  (await requests(page))
    .filter((request) => request.type === "revert-theme" || request.type === "apply-theme")
    .map((request) => request.type);

test("a workspace refusal switches Live off and only Retry sends the edited draft @check-conflict", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await addControlledHost(page, { failApplyAt: 1 });
  await page.goto("/");
  const view = studio(page);
  await editBackground(page);
  const live = view.getByRole("button", { name: "Live", exact: true });
  await live.click();
  await expect(view.getByRole("alert")).toContainText(
    "Workspace settings overriding workbench.colorCustomizations / editor.background",
  );
  await expect(live).toHaveAttribute("aria-pressed", "false");
  await expect(view.getByText("Unapplied", { exact: true })).toBeVisible();
  await editBackground(page, "#203655");
  expect(await hostActions(page)).toEqual(["apply-theme"]);
  await view.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(view.getByRole("alert")).toHaveCount(0);
  expect((await requests(page)).filter(({ type }) => type === "apply-theme")).toMatchObject([
    { live: true },
    { payload: { "workbench.colorCustomizations": { "editor.background": "#203655" } } },
  ]);
});

test("Packs unlocks after send failure or timeout and doesn't claim a no-op was applied @check-packs", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.install();
  await addControlledHost(page, { packResponses: true });
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: "Packs" }).click();
  const packs = page.locator('[data-route="extension-explore"]');
  const button = packs.getByRole("article").first().getByRole("button");
  await button.click();
  await expect(button).toBeEnabled({ timeout: 1500 });
  await expect(packs.getByRole("status")).toContainText("Apply failed");
  await button.click();
  await expect(button).toBeDisabled();
  await page.clock.fastForward(8100);
  await expect(button).toBeEnabled();
  await expect(packs.getByRole("status")).toContainText("didn't respond");
  await button.click();
  await expect(packs.getByRole("status")).toHaveText("No changes");
  await expect(button).toBeEnabled();
});

test("Retry on the host error banner retries Revert instead of re-applying the palette @check-revert", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await addControlledHost(page);
  await page.goto("/");
  const view = studio(page);
  await editBackground(page);

  await view.getByRole("button", { name: "Apply", exact: true }).click();
  await expect.poll(() => hostActions(page)).toEqual(["apply-theme"]);
  await view.getByRole("button", { name: "Revert", exact: true }).click();
  const retry = view.getByRole("button", { name: "Retry", exact: true });
  await expect(retry).toBeVisible();

  await expect.poll(() => hostActions(page)).toEqual(["apply-theme", "revert-theme"]);
  await retry.click();
  await expect(retry).toHaveCount(0);
  expect(await hostActions(page)).toEqual(["apply-theme", "revert-theme", "revert-theme"]);
});

test("a disconnected host cannot consume clicks and reconnect never replays an edit", async ({
  page,
}) => {
  await page.clock.install();
  await addControlledHost(page);
  await page.goto("/");
  await editBackground(page);
  const alive = () =>
    page.evaluate(() =>
      window.dispatchEvent(new MessageEvent("message", { data: { type: "host-alive" } })),
    );
  const revert = studio(page).getByRole("button", { name: "Revert", exact: true });
  const box = await revert.boundingBox();
  if (!box) throw new Error("Revert was not available before disconnect");
  await alive();
  await page.clock.fastForward(3000);
  const checking = page.getByText("checking VS Code…", { exact: true });
  await expect(checking).toBeVisible();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  expect(await hostActions(page)).toEqual([]);
  await alive();
  await expect(checking).toBeHidden();
  await expect(revert).toBeEnabled();
  expect(await hostActions(page)).toEqual([]);
  await revert.click();
  expect(await hostActions(page)).toEqual(["revert-theme"]);
});

test("Retry also keeps the normal Apply path when Apply itself failed", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await addControlledHost(page, { failApplyAt: 1 });
  await page.goto("/");
  const view = studio(page);
  await editBackground(page);

  await view.getByRole("button", { name: "Apply", exact: true }).click();
  const retry = view.getByRole("button", { name: "Retry", exact: true });
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(retry).toHaveCount(0);
  expect(await hostActions(page)).toEqual(["apply-theme", "apply-theme"]);
});

test("a newer explicit Apply replaces the older failed Revert as the retry target", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await addControlledHost(page, { failApplyAt: 2 });
  await page.goto("/");
  const view = studio(page);
  await editBackground(page);

  const apply = view.getByRole("button", { name: "Apply", exact: true });
  await apply.click();
  await view.getByRole("button", { name: "Revert", exact: true }).click();
  const retry = view.getByRole("button", { name: "Retry", exact: true });
  await expect(retry).toBeVisible();

  await apply.click();
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(retry).toHaveCount(0);
  expect(await hostActions(page)).toEqual([
    "apply-theme",
    "revert-theme",
    "apply-theme",
    "apply-theme",
  ]);
});
