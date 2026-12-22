import { expect, test, type Page } from "@playwright/test";
import { createMockVsCodeExtensionInitScript } from "../../scripts/qa/qa-helpers.mjs";

async function currentWebPalette(page: Page): Promise<Record<string, string>> {
  const href = await page
    .getByRole("link", { name: /in VS Code$/, includeHidden: true })
    .first()
    .getAttribute("href");
  const raw = href && new URL(href).searchParams.get("r");
  if (!raw) throw new Error("No Studio recipe link rendered");
  const parsed = JSON.parse(Buffer.from(raw, "base64").toString("utf8")) as {
    overrides: Record<string, string>;
  };
  return parsed.overrides;
}

test.describe("Web Studio Tools contrast honesty & composer locks", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "en"));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/studio");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

  test("distinguishes impossible AAA on #777777 (max 4.7:1) from passing before and after applying", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Fine-tune", exact: true }).click();
    const bgInput = page.getByRole("textbox", { name: "Background HEX value", exact: true });
    await bgInput.fill("#777777");
    await bgInput.press("Enter");
    await expect.poll(async () => (await currentWebPalette(page)).background).toBe("#777777");

    await page.getByRole("button", { name: "Tools", exact: true }).click();
    const tools = page.getByRole("region", { name: "Tools", exact: true });
    await tools.getByRole("button", { name: "AAA 7.0", exact: true }).click();

    const status = tools.getByRole("status").filter({ hasText: "WCAG" });
    await expect(status).toContainText("unreachable");
    await expect(status).toContainText("7.0:1");
    await expect(status).toContainText("4.7:1");

    const raiseBtn = tools.getByRole("button", { name: /Boost contrast \(\d+\) · max 4\.7:1/ });
    await expect(raiseBtn).toBeEnabled();
    await raiseBtn.click();

    await expect(status).toContainText("unreachable");
    await expect(status).toContainText("7.0:1");
    await expect(status).toContainText("4.7:1");
    const unreachableBtn = tools.getByRole("button", {
      name: "AAA unreachable (max 4.7:1)",
      exact: true,
    });
    await expect(unreachableBtn).toBeDisabled();
    await expect(tools.getByText("All passing", { exact: true })).toHaveCount(0);

    // Switching to AA 4.5 on the same #777777 + #000000 palette genuinely passes.
    await tools.getByRole("button", { name: "AA 4.5", exact: true }).click();
    await expect(status).toContainText("All roles pass WCAG AA (4.5:1).");
    await expect(tools.getByRole("button", { name: "All passing", exact: true })).toBeDisabled();
  });

  test("honors composer locks in WCAG auto-fix and Light/Dark pair, preserves draft, and avoids stale locks", async ({
    page,
  }) => {
    // Set two low-contrast roles so both fail AA.
    await page.getByRole("button", { name: "Fine-tune", exact: true }).click();
    const kwInput = page.getByRole("textbox", { name: "Keyword HEX value", exact: true });
    await kwInput.fill("#222a38");
    await kwInput.press("Enter");
    const commentInput = page.getByRole("textbox", { name: "Comment HEX value", exact: true });
    await commentInput.fill("#262e3c");
    await commentInput.press("Enter");
    await expect.poll(async () => (await currentWebPalette(page)).keyword).toBe("#222a38");

    // In All mode the lock targets the reference color, initially Keyword.
    const lockBtn = page.getByTestId("composer-active-lock");
    await lockBtn.click();
    await expect(lockBtn).toHaveAttribute("aria-pressed", "true");

    // Open Tools -> AA should warn about 1 locked role while fixing unlocked Comment.
    await page.getByRole("button", { name: "Tools", exact: true }).click();
    const tools = page.getByRole("region", { name: "Tools", exact: true });
    const status = tools.getByRole("status").filter({ hasText: "WCAG" });
    await expect(status).toContainText("Unlock to auto-fix");
    await expect(status).toContainText("Locked colors below WCAG AA (4.5:1): 1.");

    await tools.getByRole("button", { name: "Fix 1 role", exact: true }).click();
    await expect.poll(async () => (await currentWebPalette(page)).comment).not.toBe("#262e3c");
    expect((await currentWebPalette(page)).keyword).toBe("#222a38");

    // Now 0 fixable roles remain, yet locked Keyword still fails AA -> must NOT say All passing.
    await expect(status).toContainText("Unlock to auto-fix");
    await expect(
      tools.getByRole("button", { name: "1 locked below AA", exact: true }),
    ).toBeDisabled();

    // Generate Light pair must flip background while preserving locked Keyword.
    const bgBeforeFlip = (await currentWebPalette(page)).background;
    await tools.getByRole("button", { name: "Generate Light pair", exact: true }).click();
    await expect
      .poll(async () => (await currentWebPalette(page)).background)
      .not.toBe(bgBeforeFlip);
    expect((await currentWebPalette(page)).keyword).toBe("#222a38");

    // Tools edits can still be discarded back to the displayed Original.
    await expect(
      page.getByRole("button", { name: "Discard changes - revert to base", exact: true }),
    ).toBeEnabled();

    // No stale locks: editing locked Keyword in Fine-tune re-anchors the lock to the new color.
    await page.getByRole("button", { name: "Fine-tune", exact: true }).click();
    const kwInputAfter = page.getByRole("textbox", { name: "Keyword HEX value", exact: true });
    await kwInputAfter.fill("#123456");
    await kwInputAfter.press("Enter");
    await expect.poll(async () => (await currentWebPalette(page)).keyword).toBe("#123456");

    await page.getByRole("button", { name: "Generate new candidate palettes" }).first().click();
    await expect.poll(async () => (await currentWebPalette(page)).keyword).toBe("#123456");
  });
});

test("mobile tools show when contrast is already good and preview simulation without editing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/studio");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Colors").click();
  const token = page.locator(".view-line").getByText("import", { exact: true }).first();
  await expect(token).toHaveCSS("color", "rgb(124, 212, 198)");
  await expect(button("Contrast")).toBeDisabled();
  await button("Colorblind").click();
  await expect(token).not.toHaveCSS("color", "rgb(124, 212, 198)");
  for (const mode of ["Protan", "Deutan", "Tritan"]) {
    await expect(button(mode)).toHaveAttribute("aria-pressed", "true");
    await button(mode).click();
  }
  await expect(token).toHaveCSS("color", "rgb(124, 212, 198)");
  await expect(button("Undo")).toBeDisabled();
  const contrast = button("Contrast");
  await expect(contrast).toContainText("✓");
  await page.getByRole("button", { name: /^Keyword color #/ }).click();
  const hex = page.getByRole("textbox", { name: "HEX · Keyword", exact: true });
  await hex.fill("#1E2028");
  await hex.press("Enter");
  await expect(token).toHaveCSS("color", "rgb(30, 32, 40)");
  await expect(contrast).toBeEnabled();
  await expect(contrast).not.toContainText("✓");
  await contrast.click();
  await expect(token).not.toHaveCSS("color", "rgb(30, 32, 40)");
  await expect(contrast).toBeDisabled();
  await expect(contrast).toContainText("✓");
});

test.describe("Extension Studio Tools contrast honesty & composer locks", () => {
  test("reports unreachable AAA on #777777 honestly and honors composer locks in WCAG fix and pair flip", async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1040, height: 800 });
    await page.addInitScript(createMockVsCodeExtensionInitScript());
    await page.goto(baseURL ?? "http://127.0.0.1:4422");

    const studio = page.locator('[data-route="extension-studio"]');
    const canvas = studio.locator("#huefy-extension-preview");
    const cssVar = (name: string) =>
      canvas.evaluate((el, prop) => el.style.getPropertyValue(prop).toLowerCase(), name);

    // #777777 background with AAA 7.0
    await studio.getByRole("button", { name: "Fine-tune", exact: true }).click();
    const bgInput = studio.getByRole("textbox", { name: "Background HEX value", exact: true });
    await bgInput.fill("#777777");
    await bgInput.press("Enter");
    await expect.poll(() => cssVar("--huefy-preview-bg")).toBe("#777777");

    await studio.getByRole("button", { name: "Tools", exact: true }).click();
    const tools = studio.getByRole("region", { name: "Tools", exact: true });
    await tools.getByRole("button", { name: "AAA 7.0", exact: true }).click();

    const status = tools.getByRole("status").filter({ hasText: "WCAG" });
    await expect(status).toContainText("unreachable");
    await expect(status).toContainText("7.0:1");
    await expect(status).toContainText("4.7:1");

    await tools.getByRole("button", { name: /Boost contrast \(\d+\) · max 4\.7:1/ }).click();
    await expect(status).toContainText("unreachable");
    await expect(
      tools.getByRole("button", { name: "AAA unreachable (max 4.7:1)", exact: true }),
    ).toBeDisabled();
    await expect(tools.getByText("All passing", { exact: true })).toHaveCount(0);

    // Reset draft, create failing roles, lock Keyword, verify WCAG fix & Light pair honor lock.
    await studio.getByRole("button", { name: "Reset draft", exact: true }).click();
    await expect.poll(() => cssVar("--huefy-preview-bg")).not.toBe("#777777");

    await studio.getByRole("button", { name: "Fine-tune", exact: true }).click();
    const kwInput = studio.getByRole("textbox", { name: "Keyword HEX value", exact: true });
    await kwInput.fill("#222a38");
    await kwInput.press("Enter");
    const commentInput = studio.getByRole("textbox", { name: "Comment HEX value", exact: true });
    await commentInput.fill("#262e3c");
    await commentInput.press("Enter");
    await expect.poll(() => cssVar("--huefy-syntax-keyword")).toBe("#222a38");
    await page.keyboard.press("Escape");

    // Lock Keyword in Composer.
    const lockBtn = studio.getByTestId("composer-active-lock");
    await lockBtn.click();
    await expect(lockBtn).toHaveAttribute("aria-pressed", "true");

    await studio.getByRole("button", { name: "Tools", exact: true }).click();
    const extTools = studio.getByRole("region", { name: "Tools", exact: true });
    await extTools.getByRole("button", { name: "AA 4.5", exact: true }).click();

    const extStatus = extTools.getByRole("status").filter({ hasText: "WCAG" });
    await expect(extStatus).toContainText("Unlock to auto-fix");
    await extTools.getByRole("button", { name: "Fix 1 role", exact: true }).click();

    await expect.poll(() => cssVar("--huefy-syntax-comment")).not.toBe("#262e3c");
    expect(await cssVar("--huefy-syntax-keyword")).toBe("#222a38");
    await expect(extStatus).toContainText("Unlock to auto-fix");
    await expect(
      extTools.getByRole("button", { name: "1 locked below AA", exact: true }),
    ).toBeDisabled();

    // Generate Light pair preserves locked Keyword while flipping background.
    const bgBeforeFlip = await cssVar("--huefy-preview-bg");
    await extTools.getByRole("button", { name: "Generate Light pair", exact: true }).click();
    await expect.poll(() => cssVar("--huefy-preview-bg")).not.toBe(bgBeforeFlip);
    expect(await cssVar("--huefy-syntax-keyword")).toBe("#222a38");
  });
});
