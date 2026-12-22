import { expect, test, type Page } from "@playwright/test";

const recipePalette = {
  background: "#29263c",
  foreground: "#f3dfe0",
  selection: "#625169",
  activeLine: "#382e45",
  keyword: "#edb7cd",
  function: "#9fccda",
  string: "#e6d295",
  number: "#c9b8e9",
  comment: "#9f9bbb",
  type: "#fbb6aa",
  variable: "#cee9d9",
  operator: "#a9bddf",
  property: "#e7bddb",
  error: "#fe7780",
};

type Palette = typeof recipePalette;

const amber = "Pinned Amber for Discard";
const violet = "Later Violet for Discard";

const discardLabel = "Discard changes - revert to base";

type RecipeState = {
  overrides: Palette;
  seed: number;
  appearance: "dark" | "light";
  parentId: string | null;
};

async function currentRecipe(page: Page): Promise<RecipeState> {
  const href = await page
    .getByRole("link", { name: /in VS Code$/, includeHidden: true })
    .first()
    .getAttribute("href");
  const raw = href && new URL(href).searchParams.get("r");
  if (!raw) throw new Error("No Studio Apply palette rendered");
  return JSON.parse(Buffer.from(raw, "base64").toString("utf8")) as RecipeState;
}

async function currentPalette(page: Page): Promise<Palette> {
  return (await currentRecipe(page)).overrides;
}

async function importSource(page: Page, name: string, background: string) {
  const choose = page.getByRole("button", { name: "Choose base or sample theme", exact: true });
  const sources = page.getByRole("region", { name: "Sources", exact: true });
  if (!(await sources.isVisible())) await choose.click();
  await sources
    .getByLabel("Drop or choose a theme JSON or JSONC file", { exact: true })
    .setInputFiles({
      name: "discard-fixture.jsonc",
      mimeType: "application/jsonc",
      buffer: Buffer.from(
        JSON.stringify({
          name,
          colors: {
            "editor.background": background,
            "editor.foreground": "#fef0dc",
            "editor.selectionBackground": "#6f7bb640",
            "terminal.selectionBackground": "#6f7bb640",
          },
          tokenColors: [
            { scope: "string", settings: { foreground: "#c8d6a1", fontStyle: "italic" } },
          ],
        }),
      ),
    });
  await expect(choose).toContainText(name);
  await page.keyboard.press("Escape");
}

for (const { source, expanded } of [
  { source: "default", expanded: false },
  { source: "remix", expanded: true },
  { source: "imported", expanded: false },
  { source: "pinned", expanded: true },
] as const) {
  test(`Discard restores an exact ${source} source palette from the ${expanded ? "expanded composer" : "compact dock"}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const recipe = {
      schema: 1,
      name: "Made recipe for Discard",
      hue: 248,
      appearance: "dark",
      mood: "safe",
      seed: 4173,
      overrides: recipePalette,
    };
    const query = encodeURIComponent(Buffer.from(JSON.stringify(recipe)).toString("base64"));
    await page.goto(source === "remix" ? `/studio?recipe=${query}&locks=keyword` : "/studio");
    if (source === "imported") {
      await importSource(page, "Imported Moss for Discard", "#243719");
      await expect.poll(async () => (await currentPalette(page)).background).toBe("#243719");
    } else if (source === "pinned") {
      await importSource(page, amber, "#4a321b");
      await page.getByRole("button", { name: "Pin this theme", exact: true }).first().click();
      await importSource(page, violet, "#2e203e");
      const pins = page.getByRole("group", { name: "Pins", exact: true });
      await pins.getByRole("button", { name: amber, exact: true }).click();
      await expect.poll(async () => (await currentPalette(page)).background).toBe("#4a321b");
    } else if (source === "remix") {
      await expect.poll(() => currentPalette(page)).toEqual(recipePalette);
    }

    if (expanded) {
      await page.getByRole("button", { name: "Expand composer", exact: true }).click();
    }
    const base = await currentRecipe(page);
    const baseline = base.overrides;
    expect(Object.keys(baseline)).toHaveLength(14);
    for (const index of [2, 3]) {
      const previous = await currentPalette(page);
      await page
        .getByRole("button", { name: `Apply option ${index}`, exact: true })
        .first()
        .click();
      await expect.poll(() => currentPalette(page)).not.toEqual(previous);
    }

    const beforeDiscard = await currentPalette(page);
    expect(beforeDiscard).not.toEqual(baseline);
    if (source === "remix") {
      await page.reload();
      await expect.poll(() => currentPalette(page)).toEqual(beforeDiscard);
    }
    const discard = page.getByRole("button", {
      name: discardLabel,
      exact: true,
    });
    await expect(discard).toBeEnabled();
    await discard.click();
    await expect(page.getByRole("status").filter({ hasText: /^Reset to / })).toBeVisible();
    await expect
      .poll(() => currentRecipe(page))
      .toMatchObject({
        overrides: baseline,
        seed: base.seed,
        appearance: base.appearance,
        parentId: base.parentId,
      });
    await expect(discard).toHaveCount(0);
  });
}

test("Discard uses the displayed Original after Fine-tune, reload and history navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  await importSource(page, "Evergreen", "#243719");
  const base = await currentPalette(page);
  expect(base.background).toBe("#243719");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const edited = page.getByRole("button", { name: /^Edited\b/ });
  const discard = button(discardLabel);
  const background = page.locator(".monaco-editor .lines-content.monaco-editor-background").first();

  await button("Fine-tune").click();
  const field = page.getByRole("textbox", { name: "Background HEX value", exact: true });
  await field.fill("#243A55");
  await field.press("Enter");
  await page.keyboard.press("Escape");
  const first = { ...base, background: "#243a55" };
  await expect.poll(() => currentPalette(page)).toEqual(first);
  await expect(discard).toBeEnabled();
  await page.reload();
  await expect(edited).toHaveAccessibleName("Edited 1");
  await expect(discard).toBeEnabled();
  await button("Original").click();
  await expect(background).toHaveCSS("background-color", "rgb(36, 55, 25)");
  await edited.click();
  await expect(background).toHaveCSS("background-color", "rgb(36, 58, 85)");

  await button("Apply option 2").first().click();
  const second = await currentPalette(page);
  expect(second).not.toEqual(first);
  await button("Undo").click();
  await expect.poll(() => currentPalette(page)).toEqual(first);
  await expect(discard).toBeEnabled();
  await button("Redo").click();
  await expect.poll(() => currentPalette(page)).toEqual(second);
  await discard.click();
  await expect.poll(() => currentPalette(page)).toEqual(base);
  await expect(background).toHaveCSS("background-color", "rgb(36, 55, 25)");
  await expect(edited).toHaveAccessibleName("Edited");
  await expect(discard).toHaveCount(0);
  await button("Undo").click();
  await expect.poll(() => currentPalette(page)).toEqual(second);
  await discard.click();
  await page.reload();
  await expect.poll(() => currentPalette(page)).toEqual(base);
  await expect(discard).toHaveCount(0);
});
