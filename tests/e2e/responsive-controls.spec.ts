import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

// Tests with Korean labels explicitly set the app locale below.
test.use({ locale: "en-US" });

test("the narrow Feed header has separate tap targets for Studio and appearance", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "ko"));
  await page.goto("/");
  const header = page.getByRole("banner");
  const theme = header.getByTestId("feed-theme-toggle");
  await expect(theme).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 360, 390, 768]) {
    await page.setViewportSize({ width, height: 740 });
    const edges = await header.locator("a:visible, button:visible").evaluateAll((nodes) =>
      nodes.map((node) => {
        const { left, right } = node.getBoundingClientRect();
        return { left, right };
      }),
    );
    for (let i = 1; i < edges.length; i++) {
      expect(edges[i].left, "header targets must not overlap at " + width).toBeGreaterThanOrEqual(
        edges[i - 1].right,
      );
    }
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await theme.click();
  await expect(theme).toHaveAttribute("aria-pressed", "true");
  await header.getByRole("link", { name: "Huefy" }).click();
  await expect(page).toHaveURL(/\/studio/);
});

test("Studio keeps mobile tabs reachable while the source panel scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await page.goto("/studio");
  const tabs = page.getByRole("group", { name: "Studio mobile sections" });
  const sources = tabs.getByRole("button", { name: "Sources" });
  await expect(tabs.getByRole("button")).toHaveCount(3);
  await expect(tabs.locator("..")).toHaveCSS("background-color", /^rgb\(/);
  await expect(sources).toBeInViewport({ ratio: 1 });
  await sources.click({ timeout: 2000 });
  const file = page.getByLabel("Drop or choose a theme JSON or JSONC file");
  await file.scrollIntoViewIfNeeded();
  await expect(file).toBeInViewport();
  await expect(sources).toBeInViewport({ ratio: 1 });
  await tabs.getByRole("button", { name: "Preview" }).click();
  await expect(file).toHaveCount(0);
});

test("Studio keeps the feedback and open panel visible in short landscape windows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "ko"));
  await page.goto("/studio");
  await page.getByRole("button", { name: "2번 옵션 적용" }).click();
  await expect
    .soft(page.getByRole("status").filter({ hasText: "옵션 적용됨" }))
    .toBeInViewport({ ratio: 1, timeout: 1200 });
  for (const [width, height] of [
    [667, 375],
    [844, 390],
    [1024, 600],
  ]) {
    await page.setViewportSize({ width, height });
    const button = page.getByRole("button", { name: "소스", exact: true });
    await button.focus();
    await page.keyboard.press("Enter");
    const panel = page.getByRole("region", { name: "소스", exact: true });
    await expect
      .soft(panel, "source panel at " + width)
      .toBeInViewport({ ratio: 1, timeout: 1000 });
    await page.keyboard.press("Escape");
    await expect(button).toBeFocused();
  }
});

test("touching a theme preview restores focus to that card after dismissal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const card = page.getByRole("article").first();
  const opener = card.getByRole("button", { name: /preview:/i });
  await card.hover();
  await opener.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("expanded mobile composer exposes the last color, feedback and return control", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "ko"));
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/studio");
  const expand = page.getByRole("button", { name: "컴포저 펼치기" });
  const close = page.getByRole("button", { name: "아래 독으로" });
  for (const [width, height] of [
    [320, 568],
    [568, 320],
  ]) {
    await page.setViewportSize({ width, height });
    await expand.click();
    const composer = page.locator("[data-appearance]").filter({ has: close }).last();
    await expect.soft(composer).toBeInViewport({ ratio: 1, timeout: 1000 });
    await page.getByRole("button", { name: "2번 옵션 적용" }).click();
    await expect
      .soft(page.getByRole("status").filter({ hasText: "옵션 적용됨" }))
      .toBeInViewport({ ratio: 1, timeout: 1000 });
    const last = composer.getByRole("button", { name: /색 #/ }).last();
    await last.click({ timeout: 2000 });
    await expect(last).toHaveAttribute("aria-current", "true");
    await close.click();
    await expect(page.getByRole("button", { name: "미리보기", exact: true })).toBeInViewport();
  }
});

test("a mobile user can undo an accidental palette edit and download their previous source edit", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "ko"));
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/studio");
  const header = page.getByRole("banner");
  const undo = header.getByRole("button", { name: "되돌리기", exact: true });
  const redo = header.getByRole("button", { name: "다시 적용", exact: true });
  const source = {
    name: "Midnight",
    colors: { "editor.background": "#191d24", "editor.selectionBackground": "#6f7bb640" },
  };
  const tabs = page
    .getByRole("group")
    .filter({ has: page.getByRole("button", { name: "색상", exact: true }) });
  await tabs.getByRole("button", { name: "소스", exact: true }).click();
  await page
    .locator("input[type=file]:visible")
    .first()
    .setInputFiles({
      name: "test.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(source)),
    });
  await tabs.getByRole("button", { name: "색상", exact: true }).click();
  const selection = page.getByRole("textbox", { name: "선택 영역 원본 RGB" });
  await selection.fill("#8093b2");
  await selection.press("Enter");
  const download = page.getByRole("button", { name: "원본 보존으로 다운로드" });
  await expect(download).toBeEnabled();
  await page.getByRole("button", { name: "2번 옵션 적용" }).click();
  await expect(download).toBeDisabled();
  await expect(undo).toBeVisible({ timeout: 2000 });
  await undo.click();
  await expect(selection).toHaveValue("#8093b2");
  await expect(download).toBeEnabled();
  await redo.click();
  await expect(download).toBeDisabled();
  await undo.click();
  const [saved] = await Promise.all([page.waitForEvent("download"), download.click()]);
  expect(JSON.parse(await readFile((await saved.path())!, "utf8"))).toEqual({
    ...source,
    colors: { ...source.colors, "editor.selectionBackground": "#8093b240" },
  });
});
