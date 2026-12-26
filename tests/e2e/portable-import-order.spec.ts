import { expect, test, type Locator, type Page } from "@playwright/test";

declare global {
  interface Window {
    releaseFixtureThemeRead?: () => void;
  }
}

const previousJSON = JSON.stringify({
  name: "Late fixture",
  colors: { "editor.background": "#202730", "editor.foreground": "#eeeeee" },
});
const laterJSON = JSON.stringify({
  name: "Latest fixture",
  colors: { "editor.background": "#191f2b", "editor.foreground": "#ffdcaa" },
});

async function stageSlowFile(page: Page, prepare?: (source: Locator) => Promise<void>) {
  // The native File.text() still performs the read. A gate controls delivery
  // of this one small fixture, as though the user's disk responded slowly.
  await page.addInitScript(() => {
    const readText = File.prototype.text;
    File.prototype.text = function () {
      const result = readText.call(this);
      if (this.name !== "slow-fixture.jsonc") return result;
      document.documentElement.dataset.fixtureReadStarted = "yes";
      const gate = new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 5_000);
        window.releaseFixtureThemeRead = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      return Promise.all([result, gate]).then(([text]) => {
        document.documentElement.dataset.fixtureReadDelivered = "yes";
        return text;
      });
    };
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  await page.getByRole("slider", { name: "Color composer" }).first().waitFor();
  const source = page.getByRole("button", { name: "Choose base or sample theme", exact: true });
  await prepare?.(source);
  const sheet = page.getByRole("region", { name: "Sources", exact: true });
  if (!(await sheet.isVisible())) await source.click();
  const textarea = page.getByRole("textbox", { name: "Paste theme JSON or JSONC", exact: true });
  const file = page.getByLabel("Drop or choose a theme JSON or JSONC file", { exact: true });
  const load = page.getByRole("button", { name: "Load JSON", exact: true });
  const before = (await source.textContent())?.trim();
  await file.setInputFiles({
    name: "slow-fixture.jsonc",
    mimeType: "application/jsonc",
    buffer: Buffer.from(previousJSON),
  });
  await expect(page.locator("html")).toHaveAttribute("data-fixture-read-started", "yes");
  await expect(page.locator("html")).not.toHaveAttribute("data-fixture-read-delivered", "yes");
  return { source, textarea, file, load, before };
}

async function deliverSlowFile(page: Page) {
  await page.evaluate(() => window.releaseFixtureThemeRead?.());
  await expect(page.locator("html")).toHaveAttribute("data-fixture-read-delivered", "yes");
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

test("an earlier file cannot replace a theme already applied from a later paste", async ({
  page,
}) => {
  const item = await stageSlowFile(page);
  await item.textarea.fill(laterJSON);
  await item.load.click();
  await expect(item.source).toContainText("Latest fixture");
  await deliverSlowFile(page);
  await expect(item.source).toContainText("Latest fixture");
  await page.reload();
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(localStorage.getItem("huefy:theme:v1") ?? "null")?.name),
    )
    .toBe("Latest fixture");
});

test("rejecting the latest selected file cannot apply an older file that was still reading", async ({
  page,
}) => {
  const item = await stageSlowFile(page);
  await item.file.setInputFiles({
    name: "later-invalid.jsonc",
    mimeType: "application/jsonc",
    buffer: Buffer.from('{ "name": "broken"'),
  });
  const invalid = page
    .getByRole("alert")
    .filter({ hasText: "Invalid VS Code theme JSON or JSONC." });
  await expect(invalid).toBeVisible();
  await deliverSlowFile(page);
  await expect(invalid).toBeVisible();
  expect((await item.source.textContent())?.trim()).toBe(item.before);
});

test("typing a newer JSON draft means an earlier local read cannot clear the textarea", async ({
  page,
}) => {
  const item = await stageSlowFile(page);
  await item.textarea.fill(laterJSON);
  await deliverSlowFile(page);
  await expect(item.textarea).toHaveValue(laterJSON);
  expect((await item.source.textContent())?.trim()).toBe(item.before);
});

test("a pending file cannot overwrite a sample theme chosen after it", async ({ page }) => {
  const item = await stageSlowFile(page);
  const sources = page.getByRole("region", { name: "Sources", exact: true });
  await sources.getByRole("searchbox").fill("Dracula");
  await sources.locator("button:has(strong)").first().click();
  await expect(item.source).toContainText("Dracula");
  await deliverSlowFile(page);
  await expect(item.source).toContainText("Dracula");
});

const amberName = "Pinned Amber Fixture";
const violetName = "Unrelated Violet Fixture";

for (const surface of ["Sources", "dock rail"] as const) {
  test("a pending file cannot overwrite a later pin intent in " + surface, async ({ page }) => {
    const sources = page.getByRole("region", { name: "Sources", exact: true });
    const editor = page
      .locator(".monaco-editor .monaco-editor-background:not(.textAreaCover):visible")
      .first();
    const previewBackground = () => editor.evaluate((el) => getComputedStyle(el).backgroundColor);
    const persistedName = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem("huefy:theme:v1") ?? "null")?.name);

    const item = await stageSlowFile(page, async (choose) => {
      const upload = async (name: string, filename: string, background: string) => {
        if (!(await sources.isVisible())) await choose.click();
        const buffer = Buffer.from(
          JSON.stringify({
            name,
            colors: { "editor.background": background, "editor.foreground": "#eeeeee" },
          }),
        );
        await sources
          .getByLabel("Drop or choose a theme JSON or JSONC file", { exact: true })
          .setInputFiles({
            name: filename,
            mimeType: "application/jsonc",
            buffer,
          });
        await expect(choose).toContainText(name);
      };
      await upload(amberName, "amber.jsonc", "#4a321b");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Pin this theme", exact: true }).first().click();
      await upload(violetName, "violet.jsonc", "#2e203e");
      await expect.poll(previewBackground).toBe("rgb(46, 32, 62)");
    });

    const pinControls =
      surface === "Sources"
        ? sources
        : page.locator('[aria-label="Color composer"] [aria-label="Pins"]');
    await pinControls.getByRole("button", { name: amberName, exact: true }).click();
    await expect.poll(previewBackground).toBe("rgb(74, 50, 27)");
    await expect.poll(persistedName).toBe(amberName);
    await expect(item.source).toContainText(amberName);
    await deliverSlowFile(page);
    await expect(item.source).toContainText(amberName);
    await expect.poll(previewBackground).toBe("rgb(74, 50, 27)");
    await expect.poll(persistedName).toBe(amberName);

    await page.reload();
    await expect(item.source).toContainText(amberName);
    await expect.poll(persistedName).toBe(amberName);
    await expect.poll(previewBackground).toBe("rgb(74, 50, 27)");
  });
}
