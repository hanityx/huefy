import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

test.use({ locale: "en-US" });

const sources = (p: Page) => p.getByRole("region", { name: "Sources", exact: true });
const choose = (p: Page) =>
  p.getByRole("button", { name: "Choose base or sample theme", exact: true });
const area = (p: Page) => p.getByRole("region", { name: "Edit imported original", exact: true });
const exportOriginal = (p: Page) =>
  area(p).getByRole("button", { name: "Download edited original", exact: true });

const upload = async (p: Page, source: object) => {
  if (!(await sources(p).isVisible())) await choose(p).click();
  await sources(p)
    .getByLabel("Drop or choose a theme JSON or JSONC file")
    .setInputFiles({
      name: "local-source.jsonc",
      mimeType: "application/jsonc",
      buffer: Buffer.from(
        "// self-contained theme for this isolated browser\n" + JSON.stringify(source, null, 2),
      ),
    });
};

const openFine = async (p: Page) => {
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "Fine-tune", exact: true }).first().click();
};

const exportedOriginal = async (p: Page) => {
  const [file] = await Promise.all([p.waitForEvent("download"), exportOriginal(p).click()]);
  return JSON.parse(await readFile((await file.path())!, "utf8"));
};

const previewBackground = (p: Page) =>
  p
    .locator(".monaco-editor .monaco-editor-background")
    .first()
    .evaluate((el) => getComputedStyle(el).backgroundColor);

test("a comment-only edit survives pin, switch, reload and reimport without recoloring the workbench @check-pin", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  const downloadTheme = async () => {
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Download VS Code theme\.json/ }).click(),
    ]);
    await page.keyboard.press("Escape");
    return JSON.parse(await readFile((await file.path())!, "utf8"));
  };
  const original = await downloadTheme();
  const comment = page.locator(".view-line").getByText(/sliding-window\s+rate\s+limiter/);
  const originalHex: string = original.semanticTokenColors.comment.foreground;
  const channels = [1, 3, 5].map((start) => parseInt(originalHex.slice(start, start + 2), 16));
  const originalColor = `rgb(${channels.join(", ")})`;
  await expect(comment).toHaveCSS("color", originalColor);
  await comment.click();
  const hex = page.getByRole("textbox", { name: "HEX · Comment", exact: true });
  const color = "#e68c52";
  await hex.fill(color);
  await hex.press("Enter");
  const expected = structuredClone(original);
  const rule = expected.tokenColors.find((r: { scope: string[] }) => r.scope.includes("comment"));
  rule.settings.foreground = color;
  expected.semanticTokenColors.comment.foreground = color;
  expect(await downloadTheme()).toEqual(expected);

  await page.getByRole("button", { name: "Pin this theme", exact: true }).first().click();
  await choose(page).click();
  await sources(page)
    .getByRole("button", { name: /Dracula/i })
    .first()
    .click();
  await expect(choose(page)).toContainText(/Dracula/i);
  await page.keyboard.press("Escape");
  await page
    .getByRole("group", { name: "Pins", exact: true })
    .getByRole("button", { name: original.name, exact: true })
    .click();
  const editedCount = page.getByRole("button", { name: "Edited 1", exact: true });
  await expect(editedCount).toBeVisible();
  await expect(choose(page)).toContainText(original.name);
  await page.reload();
  await expect(editedCount).toBeVisible();
  await expect(choose(page)).toContainText(original.name);
  await page.getByRole("button", { name: "Original", exact: true }).click();
  await expect(comment).toHaveCSS("color", originalColor);
  await comment.click();
  await expect(
    page.getByText("Original " + originalHex.toUpperCase(), { exact: true }),
  ).toBeVisible();
  await expect(hex).toHaveValue("#E68C52");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.getByText("Export · Edited", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await editedCount.click();
  await expect(comment).toHaveCSS("color", "rgb(230, 140, 82)");
  expect(await downloadTheme()).toEqual(expected);

  await upload(page, original);
  await openFine(page);
  const sourceHex = area(page).getByRole("textbox", { name: "Comment source RGB" });
  await sourceHex.fill(color);
  await sourceHex.press("Enter");
  expect(await exportedOriginal(page)).toEqual(expected);
});

test("the active uploaded original preserves unrelated theme structure and survives compare/reopen safely", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");

  await choose(page).click();
  const stock = sources(page)
    .getByRole("button", { name: /Dracula/i })
    .first();
  await stock.click();
  await expect(choose(page)).toContainText(/Dracula/i);
  const sameName = (await choose(page).textContent())!.replace(/^Base\s*/i, "").trim();
  const input = {
    name: sameName,
    customMetadata: { ownership: "huefy-fixture-doc-only-ox3v" },
    colors: {
      "editor.background": "#241935",
      "editor.selectionBackground": "#6f7bb640",
      "terminal.selectionBackground": "#6f7bb640",
      "statusBar.background": "#181521",
    },
    tokenColors: [
      { scope: ["comment", "keyword"], settings: { foreground: "#997abc", fontStyle: "italic" } },
      { scope: "string", settings: { foreground: "#d7b89f" } },
    ],
    semanticTokenColors: {
      namespace: "#c7a6e7",
      function: { foreground: "#92c5e4", fontStyle: "bold" },
    },
  };
  await upload(page, input);
  await expect.poll(() => previewBackground(page)).toBe("rgb(36, 25, 53)");
  await openFine(page);
  const background = area(page).getByRole("textbox", {
    name: "Background source RGB",
    exact: true,
  });
  const selection = area(page).getByRole("textbox", { name: "Selection source RGB", exact: true });
  await expect(selection).toHaveValue("#6f7bb6");
  await expect(area(page).getByText("Alpha kept: 40")).toBeVisible();
  await expect(area(page).getByText(/Mixed scopes cannot be edited/)).toBeVisible();
  await expect(
    area(page).getByRole("textbox", { name: "Comment source RGB", exact: true }),
  ).toHaveCount(0);
  await background.fill("#222838");
  await background.press("Enter");
  await expect(background).toBeFocused();
  await selection.fill("#7489a2");
  await selection.press("Enter");
  const expected = {
    ...input,
    colors: {
      ...input.colors,
      "editor.background": "#222838",
      "editor.selectionBackground": "#7489a240",
    },
  };
  expect(await exportedOriginal(page)).toEqual(expected);
  await selection.selectText();
  await page.keyboard.insertText("#7B8DBB80");
  await expect(selection).toHaveValue("#7B8DBB80");
  await selection.press("Enter");
  await expect(selection).toHaveAttribute("aria-invalid", "true");
  await expect(area(page).getByRole("alert")).toContainText("Enter six HEX digits");
  expect(await exportedOriginal(page)).toEqual(expected);

  const genericKeyword = page.getByRole("textbox", { name: "Keyword HEX value", exact: true });
  await genericKeyword.fill("#c9a653");
  await genericKeyword.press("Enter");
  await expect(exportOriginal(page)).toBeDisabled();
  await expect(area(page).getByText(/Other palette edits are present/)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Undo/ }).first().click();
  await openFine(page);
  expect(await exportedOriginal(page)).toEqual(expected);

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Original", exact: true }).click();
  await expect.poll(() => previewBackground(page)).toBe("rgb(36, 25, 53)");
  await page
    .getByRole("button", { name: /^Edited/ })
    .first()
    .click();
  await expect.poll(() => previewBackground(page)).toBe("rgb(34, 40, 56)");
  await page.getByRole("button", { name: /^Undo/ }).first().click();
  await openFine(page);
  expect(await exportedOriginal(page)).toEqual({
    ...expected,
    colors: {
      ...expected.colors,
      "editor.selectionBackground": "#6f7bb640",
    },
  });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Redo/ }).first().click();

  await page.reload();
  await expect.poll(() => previewBackground(page)).toBe("rgb(34, 40, 56)");
  await page.getByRole("button", { name: "Original", exact: true }).click();
  await expect.poll(() => previewBackground(page)).toBe("rgb(36, 25, 53)");
  await page
    .getByRole("button", { name: /^Edited/ })
    .first()
    .click();
  await openFine(page);
  await expect(exportOriginal(page)).toBeDisabled();
  await expect(area(page).getByText(/Choose the same original file again/)).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    "huefy-fixture-doc-only-ox3v",
  );
  await page.keyboard.press("Escape");
  await upload(page, input);
  await openFine(page);
  await expect(exportOriginal(page)).toBeEnabled();
  expect(await exportedOriginal(page)).toEqual(expected);
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("group", { name: "Studio mobile sections" })
    .getByRole("button", { name: "Colors", exact: true })
    .click();
  await expect(
    area(page).getByRole("textbox", { name: "Selection source RGB", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.keyboard.press("Escape");
  await choose(page).click();
  await stock.click();
  await openFine(page);
  await expect(area(page)).toHaveCount(0);
});

test("Apply labels and names imported palettes truthfully without opening VS Code", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  const standardApply = page.getByRole("link", { name: "Apply in VS Code", exact: true });
  const paletteApply = page.getByRole("link", {
    name: "Apply Huefy palette in VS Code",
    exact: true,
  });
  const activeRecipe = async () => {
    const [href] = await paletteApply.evaluateAll((links) =>
      links.map((link) => link.getAttribute("href")),
    );
    const r = href && new URL(href).searchParams.get("r");
    return r ? JSON.parse(Buffer.from(r, "base64").toString("utf8")) : null;
  };
  await expect(standardApply.first()).toBeVisible();
  await expect(paletteApply).toHaveCount(0);
  const sourceName = "Fixture Night Harbor";
  await upload(page, {
    name: sourceName,
    colors: {
      "editor.background": "#24283b",
      "editor.selectionBackground": "#6f7bb640",
      "terminal.selectionBackground": "#6f7bb640",
    },
  });
  await expect.poll(activeRecipe).toMatchObject({
    name: sourceName,
    overrides: { background: "#24283b" },
  });
  const displayed = page.locator("[data-appearance] strong").first();
  await expect(displayed).toHaveText(sourceName);
  await expect(standardApply).toHaveCount(0);
  await openFine(page);
  const background = area(page).getByRole("textbox", {
    name: "Background source RGB",
    exact: true,
  });
  await background.fill("#e1e0dd");
  await background.press("Enter");
  await expect.poll(activeRecipe).toMatchObject({
    name: sourceName,
    overrides: { background: "#e1e0dd" },
  });
  await expect(displayed).toHaveText(sourceName);
  await expect(exportOriginal(page)).toBeEnabled();
  await page.reload();
  await expect(displayed).toHaveText(sourceName);
  await expect.poll(activeRecipe).toMatchObject({
    name: sourceName,
    overrides: { background: "#e1e0dd" },
  });
  await openFine(page);
  await expect(exportOriginal(page)).toBeDisabled();
  await page.keyboard.press("Escape");
  await choose(page).click();
  await sources(page)
    .getByRole("button", { name: /Dracula/i })
    .first()
    .click();
  await expect(standardApply.first()).toBeVisible();
  await expect(paletteApply).toHaveCount(0);
});

test("source RGB follows Undo and Redo without closing the editor or changing the saved file on blur", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  const source = {
    name: "History fixture",
    colors: { "editor.background": "#191d24", "editor.selectionBackground": "#6f7bb640" },
  };
  await upload(page, source);
  await openFine(page);
  const field = area(page).getByRole("textbox", { name: "Selection source RGB" });
  await field.fill("#7889A5");
  await field.press("Enter");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("#7889a5");
  await page.getByRole("button", { name: /^Undo/ }).first().click();
  await expect(field).toHaveValue("#6f7bb6");
  await field.focus();
  await field.press("Tab");
  expect(await exportedOriginal(page)).toEqual(source);
  await page.getByRole("button", { name: /^Redo/ }).first().click();
  await expect(field).toHaveValue("#7889a5");
  expect(await exportedOriginal(page)).toEqual({
    ...source,
    colors: { ...source.colors, "editor.selectionBackground": "#7889a540" },
  });
});
