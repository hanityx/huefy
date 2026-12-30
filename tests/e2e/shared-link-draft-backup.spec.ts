import { expect, test, type Page } from "@playwright/test";

const DRAFT = { keyword: "#e05297", string: "#59d185" };
const SHARED = {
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
  name: "Shared Theme",
  hue: 235,
  appearance: "dark",
  mood: "safe",
  seed: 7,
  overrides: SHARED,
};

async function shownPalette(page: Page): Promise<Record<string, string>> {
  const href = await page
    .getByRole("link", { name: /^Apply .*in VS Code$/, includeHidden: true })
    .first()
    .getAttribute("href");
  const recipe = new URL(href ?? "").searchParams.get("r") ?? "";
  return JSON.parse(Buffer.from(recipe, "base64").toString("utf8")).overrides;
}

const savedColors = (page: Page) =>
  page.evaluate(() => {
    const tokens = JSON.parse(localStorage.getItem("huefy:theme:v1") ?? "null")?.tokens;
    return { keyword: tokens?.keyword.color, string: tokens?.string.color };
  });

async function editColor(page: Page, role: "Keyword" | "String", hex: string) {
  const field = page.getByRole("textbox", { name: `HEX · ${role}`, exact: true });
  if (!(await field.isVisible())) {
    await page.locator(`[role="button"][aria-label^="${role} color #"]:visible`).first().click();
  }
  await field.fill(hex);
  await field.press("Enter");
  await expect.poll(async () => (await shownPalette(page))[role.toLowerCase()]).toBe(hex);
}

const sharedLink = `/studio?recipe=${encodeURIComponent(
  Buffer.from(JSON.stringify(SHARED_RECIPE)).toString("base64"),
)}`;

test("reopening an edited shared link shows the link again and one Undo returns the edits", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "en"));
  const edited = { ...SHARED, keyword: DRAFT.keyword };
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  // An older draft that Undo must not jump back to once the link has been edited.
  await page.goto("/studio");
  await editColor(page, "String", "#00aa88");
  await page.goto(sharedLink);
  await expect.poll(() => shownPalette(page)).toEqual(SHARED);
  await editColor(page, "Keyword", DRAFT.keyword);

  // A plain reload is not a new visit to the link.
  await page.reload();
  await expect.poll(() => shownPalette(page)).toEqual(edited);
  await page.reload();
  await expect.poll(() => shownPalette(page)).toEqual(edited);

  await page.goto("/themes");
  await page.goto(sharedLink);
  await expect.poll(() => shownPalette(page)).toEqual(SHARED);
  await undo.click();
  await expect.poll(() => shownPalette(page)).toEqual(edited);

  await page.goto("/themes");
  await page.goto(sharedLink);
  await expect.poll(() => shownPalette(page)).toEqual(SHARED);
  await page.reload();
  await expect.poll(() => shownPalette(page)).toEqual(SHARED);
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect.poll(() => shownPalette(page)).toEqual(edited);
  await page.reload();
  await expect.poll(() => shownPalette(page)).toEqual(edited);
});

test("shared link never overwrites a draft whose backup cannot be saved", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("huefy:locale:v1", "en");
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === "huefy:previous-draft:v1") throw new DOMException("full", "QuotaExceededError");
      setItem.call(this, key, value);
    };
  });
  const notSaved = page.getByRole("alert").filter({ hasText: "Draft not saved" });

  await page.goto("/studio");
  await editColor(page, "Keyword", DRAFT.keyword);
  await editColor(page, "String", DRAFT.string);
  await expect.poll(() => savedColors(page)).toEqual(DRAFT);
  await expect(notSaved).toHaveCount(0);

  // The shared theme opens and stays editable, on top of the untouched stored draft.
  await page.goto(sharedLink);
  await expect.poll(() => shownPalette(page)).toEqual(SHARED);
  await editColor(page, "Keyword", "#ff8800");

  // Leaving the page flushes the pending save, so this reads its final result.
  await page.reload();
  expect(await savedColors(page)).toEqual(DRAFT);
  await expect.poll(() => shownPalette(page)).toEqual({ ...SHARED, keyword: "#ff8800" });
  await expect(notSaved).toBeVisible();
  expect(await savedColors(page)).toEqual(DRAFT);

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => shownPalette(page)).toMatchObject(DRAFT);
  await expect(notSaved).toHaveCount(0);

  await page.goto("/studio");
  await expect.poll(() => shownPalette(page)).toMatchObject(DRAFT);
});
