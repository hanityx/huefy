import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const a = {
  name: "History Moss A",
  customMetadata: { owner: "synthetic portable history fixture" },
  colors: {
    "editor.background": "#293d2d",
    "editor.foreground": "#f3eedb",
    "editor.selectionBackground": "#6f7bb640",
    "terminal.selectionBackground": "#6f7bb640",
  },
  tokenColors: [
    { scope: ["comment", "keyword"], settings: { foreground: "#af938b", fontStyle: "italic" } },
  ],
  semanticTokenColors: { function: { foreground: "#92c5e4", fontStyle: "bold" } },
};
const b = {
  name: "History Violet B",
  colors: { "editor.background": "#402942", "editor.foreground": "#fbdefe" },
};
const aEdited = { ...a, colors: { ...a.colors, "editor.selectionBackground": "#7489a240" } };

const choose = (page: Page) =>
  page.getByRole("button", { name: "Choose base or sample theme", exact: true });
const sources = (page: Page) => page.getByRole("region", { name: "Sources", exact: true });
const original = (page: Page) =>
  page.getByRole("region", { name: "Edit imported original", exact: true });
const originalDownload = (page: Page) =>
  original(page).getByRole("button", { name: "Download edited original", exact: true });

async function upload(page: Page, document: typeof a | typeof b) {
  if (!(await sources(page).isVisible())) await choose(page).click();
  await sources(page)
    .getByLabel("Drop or choose a theme JSON or JSONC file", { exact: true })
    .setInputFiles({
      name: document.name + ".jsonc",
      mimeType: "application/jsonc",
      buffer: Buffer.from(
        "// Synthetic original with comments and independent color scopes\n" +
          JSON.stringify(document, null, 2),
      ),
    });
}

async function openOriginal(page: Page) {
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Fine-tune", exact: true }).first().click();
  await expect(original(page)).toBeVisible();
}

async function downloadOriginal(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    originalDownload(page).click(),
  ]);
  const file = await download.path();
  if (!file) throw new Error("Expected edited original file");
  return JSON.parse(await readFile(file, "utf8"));
}

async function cycleBrowserHistory(page: Page) {
  await page.getByRole("link", { name: "Themes", exact: true }).first().click();
  await expect(page).toHaveURL(/\/themes(?:[?#].*)?$/);
  await page.goBack({ waitUntil: "commit" });
  await expect(page).toHaveURL(/\/studio(?:[?#].*)?$/);
  await page.goForward({ waitUntil: "commit" });
  await expect(page).toHaveURL(/\/themes(?:[?#].*)?$/);
  await page.goBack({ waitUntil: "commit" });
  await expect(page).toHaveURL(/\/studio(?:[?#].*)?$/);
}

async function currentPalette(page: Page): Promise<Record<string, string>> {
  const href = await page
    .getByRole("link", { name: /in VS Code$/, includeHidden: true })
    .first()
    .getAttribute("href");
  const payload = href && new URL(href).searchParams.get("r");
  if (!payload) throw new Error("Expected a projected Apply palette");
  return JSON.parse(Buffer.from(payload, "base64").toString("utf8")).overrides;
}

const savedDraft = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("huefy:theme:v1") ?? "null"));

const pin = (page: Page, name: string) =>
  page.getByRole("group", { name: "Pins", exact: true }).getByRole("button", { name, exact: true });

async function setColor(page: Page, role: "Keyword" | "Comment", color: string) {
  const field = page.getByRole("textbox", { name: "HEX · " + role, exact: true });
  if (!(await field.isVisible()))
    await page
      .getByRole("button", { name: new RegExp("^" + role + " color ") })
      .first()
      .click();
  await field.fill(color);
  await field.press("Enter");
  await expect
    .poll(() => savedDraft(page))
    .toMatchObject({ tokens: { [role.toLowerCase()]: { color } } });
}

test("keeps consecutive wheel edits after the first autosave and reload @check-autosave", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  const wheel = page.getByRole("slider", { name: "Color composer" });
  await wheel.press("ArrowRight");
  const first = await currentPalette(page);
  await expect
    .poll(() => savedDraft(page))
    .toMatchObject({ tokens: { keyword: { color: first.keyword } } });
  await wheel.press("ArrowRight");
  const second = await currentPalette(page);
  expect(second.keyword).not.toBe(first.keyword);
  await page.reload();
  expect(await currentPalette(page)).toEqual(second);
});

test("preserves the other tab's edited original after creating a recovery pin and importing again @check-recovery-pin", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  await upload(page, a);
  await openOriginal(page);
  await expect.poll(() => savedDraft(page)).toMatchObject({ name: a.name });
  const other = await context.newPage();
  await other.setViewportSize({ width: 1440, height: 900 });
  await other.goto("/studio");
  await upload(other, b);
  await expect(choose(other)).toContainText(b.name);
  await other.keyboard.press("Escape");
  await expect.poll(() => savedDraft(page)).toMatchObject({ name: b.name });
  await setColor(other, "Keyword", "#abcdef");
  const editedB = await currentPalette(other);
  const selection = original(page).getByRole("textbox", { name: "Selection source RGB" });
  await selection.fill("#7489a2");
  await selection.press("Enter");
  await page.keyboard.press("Escape");
  await expect(pin(page, a.name)).toBeVisible();
  const c = {
    name: "History Amber C",
    colors: { "editor.background": "#493810", "editor.foreground": "#ffffc8" },
  };
  await upload(page, c);
  await expect.poll(() => savedDraft(page)).toMatchObject({ name: c.name });
  await page.reload();
  await expect(choose(page)).toContainText(c.name);
  await expect(pin(page, a.name)).toBeVisible();
  await expect(pin(page, b.name)).toBeVisible();
  await pin(page, b.name).click();
  expect(await currentPalette(page)).toEqual(editedB);
});

for (const localEdit of ["before", "after", "none"]) {
  test(`reapplying the same pin replaces a sibling edit (local edit: ${localEdit}) @check-pin-restore-${localEdit}`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/studio");
    await upload(page, b);
    await expect(choose(page)).toContainText(b.name);
    await page.keyboard.press("Escape");
    const pinned = await currentPalette(page);
    await page.getByRole("button", { name: "Pin this theme", exact: true }).first().click();
    await upload(page, a);
    await expect(choose(page)).toContainText(a.name);
    await page.keyboard.press("Escape");
    await pin(page, b.name).click();
    await expect
      .poll(() => savedDraft(page))
      .toMatchObject({ name: b.name, meta: { pinId: expect.any(String) } });
    const other = await context.newPage();
    await other.setViewportSize({ width: 1440, height: 900 });
    await other.goto("/studio");
    await expect(choose(other)).toContainText(b.name);
    if (localEdit === "before") await setColor(page, "Comment", "#bb8899");
    await setColor(other, "Keyword", "#abcdef");
    if (localEdit === "after") await setColor(page, "Comment", "#bb8899");
    await pin(page, b.name).click();
    expect(await currentPalette(page)).toEqual(pinned);
    await page.reload();
    expect(await currentPalette(page)).toEqual(pinned);
    await expect(pin(page, b.name)).toHaveCount(2);
    await pin(page, b.name).last().click();
    expect((await currentPalette(page)).keyword).toBe("#abcdef");
  });
}

test("two Studio tabs keep a late original edit separate from a replacement source @check-source-change", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  await upload(page, a);
  await openOriginal(page);
  await expect.poll(() => savedDraft(page)).toMatchObject({ name: a.name });
  const next = await context.newPage();
  await next.setViewportSize({ width: 1440, height: 900 });
  await next.goto("/studio");
  await expect(choose(next)).toContainText(a.name);
  await upload(next, b);
  await expect.poll(() => savedDraft(page)).toMatchObject({ name: b.name });
  const replacement = await currentPalette(next);

  const selection = original(page).getByRole("textbox", { name: "Selection source RGB" });
  await selection.fill("#7489a2");
  await selection.press("Enter");
  const edited = await currentPalette(page);
  await page.close({ runBeforeUnload: true });

  await next.reload();
  await expect(choose(next)).toContainText(b.name);
  await expect.poll(() => currentPalette(next)).toEqual(replacement);
  await next
    .getByRole("group", { name: "Pins", exact: true })
    .getByRole("button", { name: a.name, exact: true })
    .click();
  await expect.poll(() => currentPalette(next)).toEqual(edited);
  await upload(next, a);
  await openOriginal(next);
  expect(await downloadOriginal(next)).toEqual(aEdited);
});

test("concurrent edits of two original roles survive both Studio save timers @check-merge", async ({
  page,
  context,
}) => {
  const source = { ...a, tokenColors: [{ ...a.tokenColors[0], scope: "comment" }] };
  const attach = async (tab: Page) => {
    await tab.setViewportSize({ width: 1440, height: 900 });
    await tab.goto("/studio");
    await upload(tab, source);
    await openOriginal(tab);
    await expect(originalDownload(tab)).toBeEnabled();
  };
  await attach(page);
  await expect.poll(() => savedDraft(page)).toMatchObject({ name: a.name });
  const other = await context.newPage();
  await attach(other);

  const edit = async (tab: Page, role: string, hex: string) => {
    const field = original(tab).getByRole("textbox", { name: role + " source RGB" });
    await field.fill(hex);
    await field.press("Enter");
  };
  // Queue both autosaves together. A Web Lock orders the callbacks, but
  // WebKit can still return the preceding revision to the second tab.
  await page.evaluate(
    () =>
      new Promise<void>((ready) => {
        void navigator.locks.request(
          "huefy:theme:v1",
          () =>
            new Promise<void>((release) => {
              window.addEventListener("release-saves", () => release(), { once: true });
              ready();
            }),
        );
      }),
  );
  try {
    await Promise.all([edit(page, "Selection", "#7489a2"), edit(other, "Comment", "#fdfdfd")]);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const { pending } = await navigator.locks.query();
          return pending?.filter((lock) => lock.name === "huefy:theme:v1").length;
        }),
      )
      .toBeGreaterThanOrEqual(2);
  } finally {
    await page.evaluate(() => window.dispatchEvent(new Event("release-saves")));
  }
  await expect
    .poll(() => savedDraft(page))
    .toMatchObject({
      meta: { portableSource: { edits: { selection: "#7489a2", comment: "#fdfdfd" } } },
      tokens: { comment: { color: "#fdfdfd" } },
    });
  await other.close({ runBeforeUnload: true });
  await page.reload();
  await upload(page, source);
  await openOriginal(page);
  const expected = structuredClone(source);
  expected.colors["editor.selectionBackground"] = "#7489a240";
  expected.tokenColors[0].settings.foreground = "#fdfdfd";
  expect(await downloadOriginal(page)).toEqual(expected);
});

test("original-preserving export survives same-document Feed history but a reload still needs the original", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  await upload(page, a);
  await expect(choose(page)).toContainText(a.name);
  await openOriginal(page);
  const selection = original(page).getByRole("textbox", {
    name: "Selection source RGB",
    exact: true,
  });
  await selection.fill("#7489a2");
  await selection.press("Enter");
  expect(await downloadOriginal(page)).toEqual(aEdited);
  const palette = await currentPalette(page);
  expect(Object.keys(palette)).toHaveLength(14);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.getByRole("region", { name: "Export", exact: true })).toBeVisible();

  await page.evaluate(
    () => (document.documentElement.dataset.portableHistoryFixture = "original-document"),
  );
  await cycleBrowserHistory(page);
  const documentRoot = page.locator("html");
  await expect(documentRoot).toHaveAttribute("data-portable-history-fixture", "original-document");
  await expect(choose(page)).toContainText(a.name);
  await expect.poll(() => currentPalette(page)).toEqual(palette);
  await openOriginal(page);
  await expect(originalDownload(page)).toBeEnabled();
  expect(await downloadOriginal(page)).toEqual(aEdited);

  await page.reload();
  await expect(documentRoot).not.toHaveAttribute(
    "data-portable-history-fixture",
    "original-document",
  );
  await openOriginal(page);
  await expect(originalDownload(page)).toBeDisabled();
  await expect(original(page)).toContainText("Choose the same original file again");
  await page.keyboard.press("Escape");
  await upload(page, a);
  await openOriginal(page);
  await expect(originalDownload(page)).toBeEnabled();
  expect(await downloadOriginal(page)).toEqual(aEdited);
  await expect.poll(() => currentPalette(page)).toEqual(palette);

  await page.keyboard.press("Escape");
  await upload(page, b);
  await expect(choose(page)).toContainText(b.name);
  await cycleBrowserHistory(page);
  await openOriginal(page);
  expect(await downloadOriginal(page)).toEqual(b);

  await page.keyboard.press("Escape");
  await choose(page).click();
  await sources(page)
    .getByRole("button", { name: /^Dracula\b/i })
    .first()
    .click();
  await expect(choose(page)).toContainText("Dracula");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await openOriginal(page);
  await expect(originalDownload(page)).toBeDisabled();
  await expect(original(page)).toContainText("Choose the same original file again");
});

test("valid earlier original without its saved comparison reports the recovery limit and keeps edits", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  await upload(page, a);
  await expect(choose(page)).toContainText(a.name);
  await openOriginal(page);
  const selection = original(page).getByRole("textbox", {
    name: "Selection source RGB",
    exact: true,
  });
  await selection.fill("#7489a2");
  await selection.press("Enter");
  expect(await downloadOriginal(page)).toEqual(aEdited);

  await page.keyboard.press("Escape");
  await upload(page, b);
  await expect(choose(page)).toContainText(b.name);
  await openOriginal(page);
  expect(await downloadOriginal(page)).toEqual(b);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Undo", exact: true }).click();

  const inspectSaved = () =>
    page.evaluate(() => {
      const theme = JSON.parse(localStorage.getItem("huefy:theme:v1") ?? "null");
      const comparison = JSON.parse(
        localStorage.getItem("huefy:portable-source-baseline:v1") ?? "null",
      );
      return {
        editedName: theme?.name,
        editedSelection: theme?.meta?.portableSource?.edits?.selection,
        matchesSavedComparison: theme?.meta?.portableSource?.id === comparison?.id,
        savedName: comparison?.theme?.name,
      };
    });
  const expectedSaved = {
    editedName: a.name,
    editedSelection: "#7489a2",
    matchesSavedComparison: false,
    savedName: b.name,
  };
  await expect.poll(inspectSaved).toEqual(expectedSaved);
  await page.reload();
  await expect.poll(inspectSaved).toEqual(expectedSaved);
  const beforeRetry = await currentPalette(page);
  await upload(page, a);
  const message = sources(page).getByRole("alert");
  await expect(message).toContainText("saved comparison palette is unavailable");
  await expect(message).not.toContainText("Invalid VS Code theme JSON or JSONC");
  await expect.poll(inspectSaved).toEqual(expectedSaved);
  await expect.poll(() => currentPalette(page)).toEqual(beforeRetry);

  await openOriginal(page);
  await expect(originalDownload(page)).toBeDisabled();
  await expect(original(page)).toContainText("saved comparison palette is unavailable");
  await expect(original(page)).not.toContainText("Choose the same original file again");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const generated = page
    .getByRole("region", { name: "Export", exact: true })
    .getByRole("button", { name: /Download VS Code theme\.json/ });
  const [download] = await Promise.all([page.waitForEvent("download"), generated.click()]);
  const file = await download.path();
  if (!file) throw new Error("Expected a normal palette export");
  const palette = JSON.parse(await readFile(file, "utf8"));
  expect(palette.colors["editor.background"].toLowerCase()).toBe(a.colors["editor.background"]);
  expect(palette.customMetadata).toBeUndefined();

  await page.keyboard.press("Escape");
  await upload(page, b);
  await expect(choose(page)).toContainText(b.name);
  await openOriginal(page);
  expect(await downloadOriginal(page)).toEqual(b);
});
