import { expect, test, type Locator, type Page } from "@playwright/test";
import { createMockVsCodeExtensionInitScript } from "../../../scripts/qa/qa-helpers.mjs";

const SHARED_OVERRIDES = {
  background: "#121418",
  foreground: "#dde1e7",
  selection: "#262a31",
  activeLine: "#181b20",
  keyword: "#81c1e6",
  function: "#86d2c5",
  string: "#e0b3dc",
  number: "#a5c2f5",
  comment: "#8b979f",
  type: "#9d3e9f",
  variable: "#d3e0e8",
  operator: "#98afbc",
  property: "#b0ceee",
  error: "#fe7780",
};

const SHARED_RECIPE = {
  schema: 1,
  name: "Shared Journey Fixture",
  hue: 235,
  appearance: "dark",
  mood: "safe",
  seed: 2562042279,
  overrides: SHARED_OVERRIDES,
};

type DraftMessage = {
  type: string;
  draft?: {
    editingTheme?: { ui: Record<string, string>; tokens: Record<string, { color: string }> };
  };
};

function sharedRecipePath(
  overrides: Partial<typeof SHARED_OVERRIDES> = SHARED_OVERRIDES,
  name = SHARED_RECIPE.name,
) {
  const encoded = Buffer.from(JSON.stringify({ ...SHARED_RECIPE, name, overrides })).toString(
    "base64",
  );
  return `/studio?recipe=${encodeURIComponent(encoded)}`;
}

async function currentWebPalette(page: Page): Promise<Record<string, string>> {
  const href = await page
    .getByRole("link", { name: /^Apply .*in VS Code$/, includeHidden: true })
    .first()
    .getAttribute("href");
  const raw = href && new URL(href).searchParams.get("r");
  if (!raw) throw new Error("Expected a serialized Apply in VS Code recipe link");
  return JSON.parse(Buffer.from(raw, "base64").toString("utf8")).overrides;
}

const savedWebDraft = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("huefy:theme:v1") ?? "null"));

const roleChip = (page: Page, role: string) =>
  page.locator(`[role="button"][aria-label^="${role} color #"]:visible`).first();

async function setWebTokenHex(page: Page, role: "Keyword" | "String", hex: string) {
  const normalized = hex.toLowerCase();
  const field = page.getByRole("textbox", { name: `HEX · ${role}`, exact: true });
  if (!(await field.isVisible())) {
    const chip = roleChip(page, role);
    await chip.scrollIntoViewIfNeeded();
    await chip.click();
  }
  await expect(field).toBeVisible();
  await field.fill(normalized);
  await field.press("Enter");
  const tokenKey = role.toLowerCase();
  await expect.poll(async () => (await currentWebPalette(page))[tokenKey]).toBe(normalized);
  await expect
    .poll(() => savedWebDraft(page))
    .toMatchObject({ tokens: { [tokenKey]: { color: normalized } } });
}

async function dragWheel(slider: Locator) {
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  if (!box) throw new Error("Missing Color composer wheel bounding box");
  const page = slider.page();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.82, box.y + box.height * 0.65, { steps: 6 });
  await page.mouse.up();
}

async function stubLocalFeedCatalog(page: Page) {
  await page.route("**/rest/v1/rpc/feed_ranked", async (route) => {
    await route.fulfill({
      status: 503,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "POST, OPTIONS",
      },
      json: [],
    });
  });
}

async function latestExtensionDraft(page: Page) {
  const messages = await page.evaluate(
    () =>
      (window as Window & { __huefyMockVsCodeMessages?: DraftMessage[] })
        .__huefyMockVsCodeMessages ?? [],
  );
  return messages.filter((entry) => entry.type === "save-studio-draft").at(-1)?.draft?.editingTheme;
}

test("locked color persists across reload and candidate generation", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "en"));
  await page.goto("/studio");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  const customKeyword = "#e05297";
  await setWebTokenHex(page, "Keyword", customKeyword);

  const keywordChip = roleChip(page, "Keyword");
  const activeLock = page.getByTestId("composer-active-lock");
  await activeLock.click();
  await expect(keywordChip).toHaveAttribute("aria-pressed", "true");
  await expect(keywordChip).toHaveAttribute("data-locked", "true");

  await page.reload();
  await expect.poll(async () => (await currentWebPalette(page)).keyword).toBe(customKeyword);

  await expect(keywordChip).toHaveAttribute("aria-pressed", "true");
  await expect(keywordChip).toHaveAttribute("data-locked", "true");

  const beforeCandidate = await currentWebPalette(page);
  await page.getByRole("button", { name: "Apply option 2", exact: true }).click();
  await expect.poll(() => currentWebPalette(page)).not.toEqual(beforeCandidate);
  expect((await currentWebPalette(page)).keyword).toBe(customKeyword);
});

test("wheel drag undo and redo survive navigating to Themes and back", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "en"));
  await stubLocalFeedCatalog(page);
  await page.goto("/studio");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  const initialPalette = await currentWebPalette(page);
  const wheel = page.getByRole("slider", { name: "Color composer" }).first();
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const redo = page.getByRole("button", { name: "Redo", exact: true });

  await dragWheel(wheel);
  await expect.poll(() => currentWebPalette(page)).not.toEqual(initialPalette);
  const draggedPalette = await currentWebPalette(page);
  await expect(undo).toBeEnabled();
  await expect
    .poll(() => savedWebDraft(page))
    .toMatchObject({ tokens: { keyword: { color: draggedPalette.keyword } } });

  await page.getByRole("link", { name: "Themes", exact: true }).first().click();
  await expect(page).toHaveURL(/\/themes(?:[?#].*)?$/);
  await expect(page.getByRole("article").first()).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/studio(?:[?#].*)?$/);
  await expect(wheel).toBeVisible();
  await expect.poll(() => currentWebPalette(page)).toEqual(draggedPalette);

  await expect(undo).toBeEnabled();
  await undo.click();
  await expect.poll(() => currentWebPalette(page)).toEqual(initialPalette);

  await expect(redo).toBeEnabled();
  await redo.click();
  await expect.poll(() => currentWebPalette(page)).toEqual(draggedPalette);
});

test("same-tab shared link keeps local draft recoverable via Undo", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "en"));
  await page.goto("/studio");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  const draftKeyword = "#e05297";
  const draftString = "#59d185";
  await setWebTokenHex(page, "Keyword", draftKeyword);
  await setWebTokenHex(page, "String", draftString);

  await page.goto(sharedRecipePath());
  await expect.poll(() => currentWebPalette(page)).toEqual(SHARED_OVERRIDES);

  await page.reload();
  await expect.poll(() => currentWebPalette(page)).toEqual(SHARED_OVERRIDES);

  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect
    .poll(() => currentWebPalette(page))
    .toMatchObject({ keyword: draftKeyword, string: draftString });
});

test("other-tab shared link keeps draft recoverable via Undo", async ({ page, context }) => {
  await context.addInitScript(() => localStorage.setItem("huefy:locale:v1", "en"));
  await page.goto("/studio");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  const draftKeyword = "#e05297";
  const draftString = "#59d185";
  await setWebTokenHex(page, "Keyword", draftKeyword);
  await setWebTokenHex(page, "String", draftString);

  const otherTab = await context.newPage();
  try {
    await otherTab.goto(sharedRecipePath());
    await expect.poll(() => currentWebPalette(otherTab)).toEqual(SHARED_OVERRIDES);
    // Allow Tab B's persistence debounce window to settle before returning to Tab A.
    await otherTab.waitForTimeout(350);

    await page.bringToFront();
    await page.reload();

    const undo = page.getByRole("button", { name: "Undo", exact: true });
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect
      .poll(() => currentWebPalette(page))
      .toMatchObject({ keyword: draftKeyword, string: draftString });
  } finally {
    await otherTab.close();
  }
});

test("extension studio preserves draft across theme switch via Undo", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "en"));
  await page.addInitScript(createMockVsCodeExtensionInitScript());
  await page.goto("/");

  const studio = page.locator('[data-route="extension-studio"]');
  const sourceTrigger = page.getByTestId("ext-source-trigger");
  await expect(sourceTrigger).toBeVisible();

  const preview = studio.locator("#huefy-extension-preview");
  const readKeyword = () =>
    preview.evaluate((el) => el.style.getPropertyValue("--huefy-syntax-keyword").toLowerCase());
  const readBackground = () =>
    preview.evaluate((el) => el.style.getPropertyValue("--huefy-preview-bg").toLowerCase());

  const customKeyword = "#e05297";
  await studio.getByRole("button", { name: "Fine-tune", exact: true }).click();
  const keywordField = studio.getByRole("textbox", { name: "Keyword HEX value", exact: true });
  await keywordField.fill(customKeyword);
  await keywordField.press("Enter");
  await expect.poll(readKeyword).toBe(customKeyword);
  await expect
    .poll(async () => (await latestExtensionDraft(page))?.tokens.keyword.color)
    .toBe(customKeyword);
  await keywordField.press("Escape");

  const undo = studio.getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toBeEnabled();

  await sourceTrigger.click();
  const picker = page.getByTestId("ext-theme-picker");
  await picker.getByRole("option", { name: /Dracula Official/ }).click();
  await expect(picker).toHaveCount(0);
  await expect(sourceTrigger).toContainText("Dracula Official");
  await expect.poll(readBackground).toBe("#282a36");

  await expect(undo).toBeEnabled();
  await undo.click();
  await expect.poll(readKeyword).toBe(customKeyword);
});
