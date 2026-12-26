import { expect, test, type Page } from "@playwright/test";

test.use({ locale: "en-US" });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const composer = (page: Page) => page.getByLabel("Color composer", { exact: true }).first();
const appearance = (page: Page) => page.locator("[data-theme]").first();
const history = (page: Page) => page.getByRole("banner");

async function openSheet(page: Page, name: "Sources" | "Fine-tune" | "Tools" | "Export") {
  await page.getByRole("toolbar").getByRole("button", { name, exact: true }).click();
  return page.getByRole("region", { name, exact: true });
}

const backgroundOf = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("huefy:theme:v1") ?? "null")?.ui.background);

test.describe("Studio panel on a desktop", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/studio");
  });

  test("Sources filters sample themes, keeps the search while closed and applies one as a new source", async ({
    page,
  }) => {
    let sources = await openSheet(page, "Sources");
    const search = sources.getByRole("searchbox");
    const themes = sources.locator("button:has(strong)");
    await expect(themes.first()).toBeVisible();
    const total = await themes.count();
    await expect(
      sources.getByText(`Base / Sample themes · ${total}`, { exact: true }),
    ).toBeVisible();

    await search.fill("no such theme");
    await expect(sources.getByText("No themes found.", { exact: true })).toBeVisible();
    await expect(sources.getByText(`Base / Sample themes · 0 / ${total}`)).toBeVisible();

    await search.fill("github");
    await button(page, "Light").first().scrollIntoViewIfNeeded();
    await sources.getByRole("button", { name: "Light", exact: true }).click();
    const matches = await themes.count();
    expect(matches).toBeGreaterThan(0);
    expect(matches).toBeLessThan(total);

    await page.keyboard.press("Escape");
    await expect(sources).toHaveCount(0);
    sources = await openSheet(page, "Sources");
    await expect(search).toHaveValue("github");
    await expect(sources.getByRole("button", { name: "Light", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(themes).toHaveCount(matches);

    await expect(appearance(page)).toHaveAttribute("data-theme", "dark");
    const label = (await themes.first().locator("strong").textContent())!;
    await themes.first().click();
    await expect(themes.first()).toHaveAttribute("aria-current", "true");
    await expect(composer(page).locator("strong").first()).toHaveText(label);
    await expect(composer(page).getByText(/^from /)).not.toContainText("edit");
    await expect(appearance(page)).toHaveAttribute("data-theme", "light");
    await expect(button(page, "Choose base or sample theme")).not.toContainText("Huefy");

    await history(page).getByRole("button", { name: "Undo", exact: true }).click();
    await expect(appearance(page)).toHaveAttribute("data-theme", "dark");
    await expect(themes.first()).not.toHaveAttribute("aria-current", "true");
  });

  test("Pins stay in step between the composer tray and Sources, up to the limit", async ({
    page,
  }) => {
    const sources = await openSheet(page, "Sources");
    await expect(sources.getByText("No pins yet.", { exact: true })).toBeVisible();
    const tray = composer(page).getByRole("group", { name: "Pins", exact: true });
    await expect(tray).toHaveCount(0);

    const pin = button(page, "Pin this theme").first();
    for (let count = 1; count <= 10; count += 1) {
      await expect(pin).toBeEnabled();
      await pin.click();
      await expect(sources.getByText(`Pins · ${count}`, { exact: true })).toBeVisible();
    }
    await expect(pin).toBeDisabled();
    await expect(tray.getByRole("button", { name: /Delete pin$/ })).toHaveCount(10);

    await page.setViewportSize({ width: 390, height: 844 });
    const tabs = page.getByRole("group", { name: "Studio mobile sections", exact: true });
    await tabs.getByRole("button", { name: "Colors", exact: true }).click();
    const phonePin = tabs.locator("..").getByRole("button", { name: "Pin", exact: true });
    await expect(phonePin).toBeDisabled();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(sources).toBeVisible();

    await sources.getByRole("button", { name: "Delete pin", exact: true }).first().click();
    await expect(tray.getByRole("button", { name: /Delete pin$/ })).toHaveCount(9);
    await expect(pin).toBeEnabled();
    await tray
      .getByRole("button", { name: /Delete pin$/ })
      .first()
      .click();
    await expect(sources.getByText("Pins · 8", { exact: true })).toBeVisible();
  });

  test("Reset sample restores the chosen code sample", async ({ page }) => {
    const sources = await openSheet(page, "Sources");
    await sources.getByRole("combobox", { name: "Code samples" }).selectOption("css");
    const lines = page.locator(".monaco-editor .view-lines").first();
    await expect(lines).toContainText(":root", { timeout: 20_000 });
    await lines.click();
    await page.keyboard.type("typedbyhand");
    await expect(lines).toContainText("typedbyhand");
    await sources.getByRole("button", { name: "Reset sample", exact: true }).click();
    await expect(lines).not.toContainText("typedbyhand");
    await expect(lines).toContainText(":root");
  });

  test("Fine-tune counts edits, resets one role and selects it in the composer", async ({
    page,
  }) => {
    const sheet = await openSheet(page, "Fine-tune");
    const undo = history(page).getByRole("button", { name: "Undo", exact: true });
    const summary = sheet.getByText(/^14 roles/);
    await expect(summary).toHaveText("14 roles · 0 edited · 0 below AA");
    await expect(composer(page).getByText("from Huefy", { exact: true })).toBeVisible();

    const hex = sheet.getByRole("textbox", { name: "Keyword HEX value", exact: true });
    const original = await hex.inputValue();
    await hex.fill(original.toLowerCase());
    await hex.press("Enter");
    await expect(undo).toBeDisabled();

    // Between 3:1 and 4.5:1, so only the AA text limit counts it.
    await hex.fill("#6b6b6b");
    await hex.press("Enter");
    await expect(summary).toHaveText("14 roles · 1 edited · 1 below AA");
    await expect(composer(page).getByText("from Huefy · 1 edit", { exact: true })).toBeVisible();
    const selection = sheet.getByRole("textbox", { name: "Selection HEX value", exact: true });
    await selection.fill("#445566");
    await selection.press("Enter");
    await expect(summary).toHaveText("14 roles · 2 edited · 1 below AA");
    await expect(composer(page).getByText("from Huefy · 2 edits", { exact: true })).toBeVisible();

    await sheet.getByRole("button", { name: "Reset Keyword", exact: true }).click();
    await expect(summary).toHaveText("14 roles · 1 edited · 0 below AA");
    await expect(hex).toHaveValue(original);
    await expect(sheet.getByRole("button", { name: "Reset Keyword", exact: true })).toHaveCount(0);

    const role = sheet.getByRole("button", { name: "String", exact: true });
    await role.click();
    await expect(role).toHaveAttribute("aria-pressed", "true");
    await expect(composer(page).getByTestId("composer-active-lock")).toHaveAccessibleName(
      /^String · /,
    );
  });

  test("Reset covers an imported original edited too slightly to change a visible color", async ({
    page,
  }) => {
    const sources = await openSheet(page, "Sources");
    const theme = {
      name: "Slight edit",
      colors: { "editor.background": "#191d24", "editor.selectionBackground": "#6f7bb640" },
    };
    await sources.getByLabel("Drop or choose a theme JSON or JSONC file").setInputFiles({
      name: "slight.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(theme)),
    });
    const reset = composer(page).getByRole("button", { name: "Discard changes - revert to base" });
    await expect(composer(page).getByText("from Slight edit", { exact: true })).toBeVisible();
    await expect(reset).toHaveCount(0);

    const sheet = await openSheet(page, "Fine-tune");
    const selection = sheet.getByRole("textbox", { name: "Selection source RGB", exact: true });
    await selection.fill("#6f7bb7");
    await selection.press("Enter");
    await expect(reset).toBeEnabled();
    await expect(sheet.getByText(/^14 roles/)).toHaveText(/ · 0 edited · /);
    await reset.click();
    await expect(selection).toHaveValue("#6f7bb6");
    await expect(reset).toHaveCount(0);
  });

  test("Tools generates the other appearance and undoes it in place", async ({ page }) => {
    const tools = await openSheet(page, "Tools");
    const undo = tools.getByRole("button", { name: "Undo", exact: true });
    await expect(undo).toBeDisabled();
    await tools.getByRole("button", { name: "Generate Light pair", exact: true }).click();
    await expect(appearance(page)).toHaveAttribute("data-theme", "light");
    await expect(tools.getByRole("button", { name: "Generate Dark pair" })).toBeVisible();
    await undo.click();
    await expect(appearance(page)).toHaveAttribute("data-theme", "dark");
    await expect(undo).toBeDisabled();
  });

  test("Tools fixes unreadable text in one undoable step", async ({ page }) => {
    const sheet = await openSheet(page, "Fine-tune");
    const hex = sheet.getByRole("textbox", { name: "Keyword HEX value", exact: true });
    await hex.fill("#222222");
    await hex.press("Enter");
    const tools = await openSheet(page, "Tools");
    await expect(tools.locator("code", { hasText: /^#/ })).toHaveCount(1);
    await tools.getByRole("button", { name: "Fix 1 role", exact: true }).click();
    await expect(tools.locator("code", { hasText: /^#/ })).toHaveCount(0);
    await tools.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(tools.getByRole("button", { name: "Fix 1 role", exact: true })).toBeEnabled();
  });

  test("choosing a sample theme or a token role saves the choice", async ({ page }) => {
    const saved = () =>
      page.evaluate(() => ({
        theme: localStorage.getItem("huefy:famous-theme:v1"),
        role: JSON.parse(localStorage.getItem("huefy:preview:v1") ?? "null")?.activeTokenKey,
      }));
    const sources = await openSheet(page, "Sources");
    await sources.getByRole("searchbox").fill("Dracula");
    await sources.locator("button:has(strong)").first().click();
    const sheet = await openSheet(page, "Fine-tune");
    await sheet.getByRole("button", { name: "String", exact: true }).click();
    await expect.poll(saved).toEqual({ theme: "dracula", role: "string" });
    // Editor surfaces are not token roles; the saved token stays.
    await sheet.getByRole("button", { name: "Selection", exact: true }).click();
    await expect.poll(saved).toEqual({ theme: "dracula", role: "string" });
    await page.reload();
    await expect(composer(page)).toBeVisible();
    await expect.poll(saved).toEqual({ theme: "dracula", role: "string" });
  });

  test("Export offers the full export panel", async ({ page }) => {
    const sheet = await openSheet(page, "Export");
    await expect(sheet.getByRole("combobox").first()).toBeVisible();
    await expect(sheet.getByRole("button", { name: /Download VS Code theme\.json/ })).toBeVisible();
  });
});

test("Sources clicked while the panel is still loading opens once it is there", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/BuilderPanel-*.js", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/studio", { waitUntil: "commit" });
  await button(page, "Choose base or sample theme").click();
  await expect(composer(page)).toHaveCount(0);
  release();
  await expect(page.getByRole("region", { name: "Sources", exact: true })).toBeVisible();
});

test("the phone Sources and Colors tabs drive the same theme, pins and pair", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/studio");
  const tabs = page.getByRole("group", { name: "Studio mobile sections", exact: true });
  const sheet = tabs.locator("..");
  const before = await backgroundOf(page);

  await tabs.getByRole("button", { name: "Sources", exact: true }).click();
  await sheet.getByRole("searchbox").fill("Dracula");
  await sheet.locator("button:has(strong)").first().click();
  await expect.poll(() => backgroundOf(page)).toBe("#282a36");
  expect(before).not.toBe("#282a36");

  await tabs.getByRole("button", { name: "Colors", exact: true }).click();
  await sheet.getByRole("button", { name: "Pin", exact: true }).click();
  await sheet.getByRole("button", { name: "Flip pair", exact: true }).click();
  await expect(appearance(page)).toHaveAttribute("data-theme", "light");

  await tabs.getByRole("button", { name: "Sources", exact: true }).click();
  await expect(sheet.getByRole("searchbox")).toHaveValue("Dracula");
  await expect(sheet.getByText("Pins · 1", { exact: true })).toBeVisible();
  await sheet.getByRole("button", { name: "Dracula", exact: true }).click();
  await expect.poll(() => backgroundOf(page)).toBe("#282a36");
  await sheet.getByRole("button", { name: "Delete pin", exact: true }).click();
  await expect(sheet.getByText("No pins yet.", { exact: true })).toBeVisible();
});
