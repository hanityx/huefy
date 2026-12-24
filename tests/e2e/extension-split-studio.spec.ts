import { expect, test, type Page } from "@playwright/test";
import { validateStudioDraft } from "../../extensions/vscode/src/protocol/studioDraft";
import { createMockVsCodeExtensionInitScript } from "../../scripts/qa/qa-helpers.mjs";

test.use({
  locale: "en-US",
  isMobile: false,
  hasTouch: false,
  colorScheme: "dark",
  viewport: { width: 540, height: 768 },
});

test.beforeEach(async ({ page, baseURL }) => {
  await page.addInitScript(createMockVsCodeExtensionInitScript());
  await page.goto(baseURL ?? "http://127.0.0.1:4174");
  await expect(page.getByTestId("ext-source-trigger")).toBeVisible();
});

test("sample picker clears transient search on reopen and commits only a draft", async ({
  page,
}) => {
  const trigger = page.getByTestId("ext-source-trigger");
  const dialog = page.getByTestId("ext-theme-picker");
  const search = dialog.getByRole("combobox");
  const samples = dialog.getByRole("tab", { name: /Base \/ Sample/ });
  await trigger.click();
  await samples.click();
  await search.fill("no such sample");
  await expect(dialog.getByText("No matching sample themes.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Use as Source/i })).toBeDisabled();
  await search.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await expect(samples).toHaveAttribute("aria-selected", "true");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await search.fill("nord");
  const item = dialog.getByRole("option", { name: /Nord/ });
  await expect(item).toHaveAttribute("aria-selected", "true");
  await expect(item.locator("[data-roles-found]")).not.toHaveAttribute("data-roles-found", "0");
  await search.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(trigger).toContainText("Nord");
  await expect(trigger).toBeFocused();
  const sent = await page.evaluate(() =>
    (
      window as Window & { __huefyMockVsCodeMessages: { type: string }[] }
    ).__huefyMockVsCodeMessages.map((message) => message.type),
  );
  expect(sent).not.toContain("apply-theme");
  expect(sent).not.toContain("load-installed-theme");
});

test("an installed source without host measurements stays at zero after loading", async ({
  page,
}) => {
  const trigger = page.getByTestId("ext-source-trigger");
  const dialog = page.getByTestId("ext-theme-picker");
  await page.evaluate(() => {
    (
      window as Window & { __huefyMockInstalledThemeOptions?: { hold: boolean } }
    ).__huefyMockInstalledThemeOptions = { hold: true };
  });
  await trigger.click();
  await page.evaluate(() => {
    const messages = (
      window as Window & {
        __huefyMockVsCodeMessages: { type: string; requestId: string }[];
      }
    ).__huefyMockVsCodeMessages;
    const request = messages.find((msg) => msg.type === "list-installed-themes");
    if (!request) throw new Error("Expected installed-theme request");
    window.dispatchEvent(
      new MessageEvent("message", {
        data: {
          type: "installed-themes",
          requestId: request.requestId,
          themes: [
            {
              id: "dracula-theme.theme-dracula::Dracula Official",
              label: "Dracula Official",
              uiTheme: "vs-dark",
              extensionId: "dracula-theme.theme-dracula",
            },
          ],
        },
      }),
    );
  });
  const badge = dialog
    .getByRole("option", { name: /Dracula Official/ })
    .locator("[data-roles-found]");
  await expect(badge).toHaveText("0/14");
  await dialog.getByRole("combobox").press("Enter");
  await expect(trigger).toContainText("Dracula Official");
  await trigger.click();
  await expect(badge).toHaveText("0/14");
  await expect(badge).toHaveAttribute("title", /Preview unavailable/);
  // Split editors show the inline badge; opening up the second pane must agree.
  await page.setViewportSize({ width: 860, height: 768 });
  await expect(dialog.getByText(/Preview unavailable/)).toBeVisible();
  await page.keyboard.press("Escape");
});

test("picker keeps focus, arrow navigation commits the focused row and Esc closes one layer", async ({
  page,
}) => {
  const trigger = page.getByTestId("ext-source-trigger");
  const dialog = page.getByTestId("ext-theme-picker");
  const search = dialog.getByRole("combobox");
  const fine = page.getByRole("button", { name: "Fine-tune", exact: true });
  await fine.click();
  await trigger.press("Enter");
  await expect(search).toBeFocused();
  await expect(dialog.getByRole("button", { name: /Use as Source/i })).toBeEnabled();
  await expect(search).toHaveAttribute("aria-expanded", "true");
  await expect(search).toHaveAttribute(
    "aria-controls",
    (await dialog.getByRole("listbox").getAttribute("id"))!,
  );
  await search.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: /Use as Source/i })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(search).toBeFocused();
  await search.fill("No matching theme");
  await expect(search).toHaveAttribute("aria-expanded", "false");
  await expect(search).not.toHaveAttribute("aria-activedescendant");
  await search.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: /use active theme/i })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(fine).toHaveAttribute("aria-expanded", "true");

  await trigger.press("Enter");
  const options = dialog.getByRole("option");
  await expect(options.nth(1)).toBeVisible();
  await search.press("ArrowDown");
  const activeId = await search.getAttribute("aria-activedescendant");
  expect(activeId).toBeTruthy();
  await expect(dialog.getByRole("option", { selected: true })).toHaveAttribute("id", activeId!);
  const tabs = dialog.getByRole("tab");
  await tabs.first().press("ArrowDown");
  await expect(dialog.getByRole("option", { selected: true })).toHaveAttribute("id", activeId!);
  await dialog.getByRole("button", { name: /Use as Source/i }).press("ArrowUp");
  await expect(dialog.getByRole("option", { selected: true })).toHaveAttribute("id", activeId!);
  await tabs.first().press("ArrowRight");
  await expect(tabs.last()).toBeFocused();
  await expect(tabs.last()).toHaveAttribute("aria-selected", "true");
  await tabs.last().press("ArrowLeft");
  await expect(tabs.first()).toBeFocused();
  await options.first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toBeFocused();
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  const choice = await options.nth(1).locator("strong").innerText();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(trigger).toContainText(choice);
  await expect(trigger).toBeFocused();
});

test("keyboard opening and closing a tool keeps focus in the edit loop", async ({ page }) => {
  const fine = page.getByRole("button", { name: "Fine-tune", exact: true });
  const firstHex = page.getByRole("textbox", { name: "Background HEX value", exact: true });
  await fine.press("Enter");
  await expect(firstHex).toBeFocused();
  const oldValue = await firstHex.inputValue();
  await firstHex.fill("#45");
  await firstHex.press("Escape");
  await expect(firstHex).toHaveValue(oldValue);
  await firstHex.press("Escape");
  await expect(firstHex).toBeHidden();
  await expect(fine).toBeFocused();
  for (const name of ["Tools", "Export"]) {
    const trigger = page.getByRole("button", { name, exact: true });
    await trigger.press("Space");
    const sheet = page.getByRole("region", { name, exact: true });
    await expect(sheet.locator(":focus")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  }
});

async function checkReachable(page: Page, layer: "dock" | "picker") {
  const root =
    layer === "picker"
      ? page.getByTestId("ext-theme-picker")
      : page.locator('[data-route="extension-studio"]');
  const blocked = await root
    .locator("button:visible, input:visible, select:visible")
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => node.getAttribute("role") !== "option")
        .flatMap((node) => {
          const { left, top, right, bottom, width, height } = node.getBoundingClientRect();
          const hit = document.elementFromPoint(left + width / 2, top + height / 2);
          if (
            left >= -1 &&
            right <= innerWidth + 1 &&
            top >= -1 &&
            bottom <= innerHeight + 1 &&
            width >= 20 &&
            hit &&
            node.contains(hit)
          )
            return [];
          return [
            { name: node.textContent || node.getAttribute("placeholder"), left, right, width },
          ];
        }),
    );
  expect(blocked, layer + " " + JSON.stringify(page.viewportSize())).toEqual([]);
}

test("split panes keep the source, search and live/revert/apply actions fully reachable", async ({
  page,
}) => {
  for (const [width, height] of [
    [390, 769],
    [220, 740],
    [310, 769],
    [230, 769],
    [322, 350],
    [481, 600],
    [541, 769],
    [760, 769],
    [1181, 820],
  ]) {
    await page.setViewportSize({ width, height });
    const trigger = page.getByTestId("ext-source-trigger");
    await checkReachable(page, "dock");
    await trigger.click();
    const dialog = page.getByTestId("ext-theme-picker");
    await expect(dialog.getByRole("option").first()).toBeVisible();
    await checkReachable(page, "picker");
    await expect(dialog.getByRole("combobox")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
});

test("picking a function in the preview edits its HEX, not the clipboard or other roles", async ({
  page,
}) => {
  const preview = page.locator("#huefy-extension-preview");
  const name = preview.getByText("evaluateQuota", { exact: true }).first();
  await name.click();
  const hex = page.getByRole("textbox", { name: "HEX · Function", exact: true });
  const before = await hex.inputValue();
  await hex.fill("123");
  await hex.press("Escape");
  await expect(hex).toHaveValue(before);
  await hex.fill("CC5500");
  await hex.press("Enter");
  await expect(name).toHaveCSS("color", "rgb(204, 85, 0)");
  await expect(page.locator("button[data-hex]")).toHaveAttribute("data-hex", /#cc5500/i);
  await page.getByRole("button", { name: "Original", exact: true }).click();
  await expect(page.getByText("Original " + before, { exact: true })).toBeVisible();
  await expect(hex).toHaveValue("#CC5500");
});

test("Reset draft stays clickable while Fine-tune is open in a split editor", async ({ page }) => {
  await page.getByRole("button", { name: "Fine-tune", exact: true }).click();
  const color = page.getByRole("textbox", { name: "Function HEX value", exact: true });
  const original = await color.inputValue();
  await color.fill("#CC5500");
  await color.press("Enter");
  await expect(color).toHaveValue("#CC5500");
  await page.setViewportSize({ width: 378, height: 619 });
  await page.getByRole("button", { name: "Reset draft", exact: true }).click();
  await expect(color).toHaveValue(original);
});

test("Terminal keeps the Black swatch under a stationary pointer in a narrow editor", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByTestId("extension-preview-tab-terminal").click();
  await expect(page.getByTestId("terminal-ansi-readout")).toContainText("1–6, 9–14 min");
  const black = page.getByRole("button", { name: /^0 Black · / });
  await expect(black).toHaveAttribute("aria-pressed", "false");
  await page.evaluate(() => document.fonts.ready);
  const swatches = page.locator("button[data-ansi-index]");
  await expect(swatches).toHaveCount(16);
  expect(
    await swatches.evaluateAll((buttons) =>
      buttons.every((button) => {
        const box = button.getBoundingClientRect();
        return (
          box.width >= 24 && box.height >= 24 && box.left >= 0 && box.right <= window.innerWidth
        );
      }),
    ),
  ).toBe(true);
  if (await page.evaluate(() => CSS.supports("forced-color-adjust", "none"))) {
    await expect(black.locator('[aria-hidden="true"]')).toHaveCSS("forced-color-adjust", "none");
  }
  const center = await black.evaluate((button) => {
    const rect = button.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });

  // A locator click can follow the moving button and hide a missed click.
  await page.mouse.move(center.x, center.y);
  const stayedUnderPointer = await black.evaluate(async (button, { x, y }) => {
    for (let frame = 0; frame < 12; frame++) {
      await new Promise(requestAnimationFrame);
      if (!button.contains(document.elementFromPoint(x, y))) return false;
    }
    return true;
  }, center);
  expect(stayedUnderPointer).toBe(true);
  await page.mouse.click(center.x, center.y);
  await page.mouse.move(0, 0);
  await expect(black).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("terminal-ansi-readout")).toContainText("0 Black");
});

test("Studio preview metadata stays readable without changing theme syntax tokens", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Fine-tune", exact: true }).click();
  const bg = page.getByRole("textbox", { name: "Background HEX value", exact: true });
  const comment = page.getByRole("textbox", { name: "Comment HEX value", exact: true });
  const preview = page.locator("#huefy-extension-preview");
  const label = preview.getByText("UTF-8", { exact: true });

  for (const hex of ["#24283b", "#f4f2fb"]) {
    await bg.fill(hex);
    await bg.press("Enter");
    await comment.fill(hex);
    await comment.press("Enter");
    await expect
      .poll(() =>
        preview.evaluate((node) =>
          getComputedStyle(node).getPropertyValue("--huefy-syntax-comment").trim().toLowerCase(),
        ),
      )
      .toBe(hex);

    const contrast = await label.evaluate((node) => {
      const luma = (value: string) =>
        (value.match(/\d+/g) || [])
          .slice(0, 3)
          .map(Number)
          .map((v) => v / 255)
          .reduce(
            (sum, v, i) =>
              sum +
              [0.2126, 0.7152, 0.0722][i] *
                (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
            0,
          );
      const fg = luma(getComputedStyle(node).color);
      const bg = luma(getComputedStyle(node.parentElement!).backgroundColor);
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
  }
});

test("dismissing the non-modal Studio sheet leaves an outside keyboard focus in place", async ({
  page,
}) => {
  const fine = page.getByRole("button", { name: "Fine-tune", exact: true });
  const preview = page.getByRole("region", { name: "Theme preview", exact: true });
  await fine.press("Enter");
  const sheet = page.getByRole("region", { name: "Fine-tune", exact: true });
  await expect(
    sheet.getByRole("textbox", { name: "Background HEX value", exact: true }),
  ).toBeFocused();
  const controlled = await sheet.getAttribute("id");
  expect(controlled).toBeTruthy();
  await expect(fine).toHaveAttribute("aria-controls", controlled!);
  await preview.focus();
  await preview.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(preview).toBeFocused();
});

test("Studio applies the displayed counterpart while retaining the original for comparison", async ({
  page,
}) => {
  const preview = page.locator("#huefy-extension-preview");
  const background = () =>
    preview.evaluate((el) => el.style.getPropertyValue("--huefy-preview-bg"));
  const original = await background();
  expect(original).toMatch(/^#[\da-f]{6}$/i);
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  const generate = page
    .getByRole("region", { name: "Tools", exact: true })
    .getByRole("button", { name: /^Generate (Light|Dark) pair$/ });
  const swatch = generate.locator("..").locator("[style*='--swatch-color']").first();
  const paired = await swatch.evaluate((el) => el.style.getPropertyValue("--swatch-color"));
  expect(paired).toMatch(/^#[\da-f]{6}$/i);
  expect(paired).not.toBe(original);
  await generate.click();
  await expect.poll(background).toBe(paired);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Original", exact: true }).click();
  await expect.poll(background).toBe(original);
});

test("clipboard feedback expires and reappears on a confirmed second copy", async ({ page }) => {
  await page.clock.install();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const copy = page
    .getByRole("region", { name: "Export", exact: true })
    .getByRole("button", { name: "Copy palette JSON", exact: true });
  const feedback = page.getByRole("status").filter({ hasText: /^Palette JSON copied$/ });
  await copy.click();
  await expect(feedback).toBeVisible();
  await page.clock.fastForward(4_100);
  await expect(feedback).toHaveCount(0);
  await copy.click();
  await expect(feedback).toBeVisible();
});

test("editor and syntax rows reset their own role, not the other edits", async ({ page }) => {
  await page.getByRole("button", { name: "Fine-tune", exact: true }).click();
  const sheet = page.getByRole("region", { name: "Fine-tune", exact: true });
  const selection = sheet.getByRole("textbox", { name: "Selection HEX value", exact: true });
  const keyword = sheet.getByRole("textbox", { name: "Keyword HEX value", exact: true });
  const originalSelection = await selection.inputValue();
  const originalKeyword = await keyword.inputValue();
  await selection.fill("#32496C");
  await selection.press("Enter");
  await keyword.fill("#5198D4");
  await keyword.press("Enter");
  await expect(selection).toHaveValue("#32496C");
  await expect(keyword).toHaveValue("#5198D4");
  await sheet.getByRole("button", { name: "Reset Selection", exact: true }).click();
  await expect(selection).toHaveValue(originalSelection);
  await expect(keyword).toHaveValue("#5198D4");
  await sheet.getByRole("button", { name: "Reset Keyword", exact: true }).click();
  await expect(keyword).toHaveValue(originalKeyword);
});

test("split Studio edits the real palette, and undo and redo follow gestures rather than frames", async ({
  page,
}) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const preview = page.locator("#huefy-extension-preview");
  const background = () =>
    preview.evaluate((el) => el.style.getPropertyValue("--huefy-preview-bg").trim().toUpperCase());
  const undo = button("Undo");
  const redo = button("Redo");
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();
  const original = await background();
  const chromeColors = () =>
    page.locator('[data-route="extension-studio"]').evaluate((studio) => {
      const style = getComputedStyle(studio);
      return { foreground: style.color, background: style.backgroundColor };
    });
  const chrome = await chromeColors();
  const applyColor = await button("Apply").evaluate((el) => getComputedStyle(el).backgroundColor);
  await page.evaluate(() =>
    document.documentElement.style.setProperty("--vscode-button-background", "#fa0cee"),
  );
  await button("Light").click();
  await expect.poll(background).toBe("#FFFFFF");
  expect(await chromeColors()).toEqual(chrome);
  await expect(button("Apply")).toHaveCSS("background-color", applyColor);
  await undo.click();
  await expect.poll(background).toBe(original);
  await expect(undo).toBeDisabled();
  await redo.click();
  await expect.poll(background).toBe("#FFFFFF");
  await button("Dark").click();
  await expect.poll(background).toBe("#121418");
  await button("Expand composer").click();

  const palette = () =>
    page
      .getByRole("button", { name: / color #[\da-f]{6}/i })
      .evaluateAll((chips) =>
        chips.map((chip) => chip.getAttribute("aria-label")!.match(/#[\da-f]{6}/i)![0]),
      );
  const before = await palette();
  expect(before).toHaveLength(14);
  const wheel = page.getByRole("slider", { name: "Color composer" });
  const box = (await wheel.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.6, { steps: 12 });
  await page.mouse.up();
  const after = await palette();
  expect(after).not.toEqual(before);
  await undo.click();
  expect(await palette()).toEqual(before);
  await redo.click();
  expect(await palette()).toEqual(after);

  await button("Generate new candidate palettes").click();
  const shuffled = await palette();
  expect(shuffled).not.toEqual(after);
  await button("Apply option 6").click();
  expect(await palette()).not.toEqual(shuffled);
  await undo.click();
  expect(await palette()).toEqual(shuffled);
  await page.keyboard.press("Escape");
  await expect(button("Expand composer")).toBeVisible();
});

test("Live Studio keeps the full composer available when a split editor changes width", async ({
  page,
}) => {
  const studio = page.locator('[data-route="extension-studio"]');
  const expandBtn = page.getByRole("button", { name: "Expand composer", exact: true });
  const returnBtn = page.getByRole("button", { name: "Return to dock", exact: true });

  for (const width of [320, 540, 760, 960]) {
    await page.setViewportSize({ width, height: 768 });
    await expect(studio).toHaveAttribute("data-composer-layout", "dock");
    await expandBtn.click();
    await expect(returnBtn).toBeVisible();
    await expect(page.getByRole("slider", { name: "Lightness", exact: true })).toBeVisible();
    await expect(page.getByRole("slider", { name: "Chroma", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Apply option [1-6]$/ })).toHaveCount(6);
    await returnBtn.click();
  }

  await page.setViewportSize({ width: 1280, height: 820 });
  await expect(expandBtn).toBeVisible();
  await checkReachable(page, "dock");

  // Mutate state before toggling: lock Keyword, toggle Live On, edit via candidate click.
  const lockBtn = page.getByTestId("composer-active-lock");
  await lockBtn.click();
  await expect(lockBtn).toHaveAttribute("aria-pressed", "true");

  const liveBtn = page.getByRole("button", { name: "Live", exact: true });
  const widthBefore = (await liveBtn.boundingBox())!.width;
  await liveBtn.click();
  await expect(liveBtn).toHaveAttribute("aria-pressed", "true");
  expect((await liveBtn.boundingBox())!.width).toBe(widthBefore);

  const preview = page.locator("#huefy-extension-preview");
  const option2 = page.getByRole("button", { name: "Apply option 2", exact: true });
  await option2.click();
  const editedBg = await preview.evaluate((el) => el.style.getPropertyValue("--huefy-preview-bg"));

  // Expand to right vertical panel.
  await expandBtn.click();
  await expect(studio).toHaveAttribute("data-composer-layout", "side");
  await expect(returnBtn).toBeVisible();
  await expect(page.getByRole("slider", { name: "Lightness", exact: true })).toBeVisible();
  await expect(page.getByRole("slider", { name: "Chroma", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Fine-tune", exact: true })).toBeHidden();

  // Verify 2-column split geometry: preview on left, 304px composer panel on right, no overlap,
  // and composer toast stays a compact floating HUD instead of stretching inside the right rail.
  const geometry = await page.evaluate(() => {
    const previewRect = document.querySelector("#huefy-extension-preview")!.getBoundingClientRect();
    const composerRect = document
      .querySelector(
        '[data-route="extension-studio"] [class*="color-composer"]:not([class*="color-composer-toast"])',
      )!
      .getBoundingClientRect();
    const orbRect = document
      .querySelector('[data-route="extension-studio"] [class*="color-field"]')!
      .getBoundingClientRect();
    const toastRect = document
      .querySelector('[data-route="extension-studio"] [class*="color-composer-toast"]')
      ?.getBoundingClientRect();
    return {
      previewRight: previewRect.right,
      composerLeft: composerRect.left,
      composerWidth: Math.round(composerRect.width),
      composerHeight: Math.round(composerRect.height),
      orbWidth: Math.round(orbRect.width),
      toastHeight: toastRect ? Math.round(toastRect.height) : null,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  expect(geometry.composerWidth).toBe(304);
  expect(geometry.composerHeight).toBeGreaterThan(680);
  expect(geometry.orbWidth).toBe(176);
  if (geometry.toastHeight !== null) {
    expect(geometry.toastHeight).toBeLessThan(60);
  }
  expect(geometry.previewRight).toBeLessThan(geometry.composerLeft);
  expect(geometry.overflowX).toBe(0);

  // State preserved across toggle.
  await expect(lockBtn).toHaveAttribute("aria-pressed", "true");
  await expect(liveBtn).toHaveAttribute("aria-pressed", "true");
  expect(await preview.evaluate((el) => el.style.getPropertyValue("--huefy-preview-bg"))).toBe(
    editedBg,
  );

  // Medium-wide Focus Panel (961-1180px): right panel stays intact and all controls stay reachable.
  await page.setViewportSize({ width: 1020, height: 800 });
  await expect(studio).toHaveAttribute("data-composer-layout", "side");
  await expect(page.getByRole("slider", { name: "Lightness", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Revert", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Apply", exact: true })).toBeVisible();

  // Source Picker Escape layering: first Esc closes picker only; second Esc returns to bottom dock.
  const trigger = page.getByTestId("ext-source-trigger");
  await trigger.click();
  await expect(page.getByTestId("ext-theme-picker")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("ext-theme-picker")).toBeHidden();
  await expect(studio).toHaveAttribute("data-composer-layout", "side");
  await page.keyboard.press("Escape");
  await expect(studio).toHaveAttribute("data-composer-layout", "dock");
  await expect(expandBtn).toBeVisible();
  await expect(page.getByRole("button", { name: "Fine-tune", exact: true })).toBeVisible();

  // Resizing a split editor must not close the controls or reset the draft.
  await expandBtn.click();
  await expect(studio).toHaveAttribute("data-composer-layout", "side");
  await page.setViewportSize({ width: 540, height: 768 });
  await expect(studio).toHaveAttribute("data-composer-layout", "side");
  await expect(returnBtn).toBeVisible();
  await expect(lockBtn).toHaveAttribute("aria-pressed", "true");
  await expect(liveBtn).toHaveAttribute("aria-pressed", "true");

  await page.setViewportSize({ width: 1280, height: 820 });
  await expect(studio).toHaveAttribute("data-composer-layout", "side");
  await returnBtn.click();
  await expect(studio).toHaveAttribute("data-composer-layout", "dock");
  await expect(expandBtn).toBeVisible();
  const applyPadding = await page
    .getByRole("button", { name: "Apply", exact: true })
    .evaluate((el) => {
      const style = getComputedStyle(el);
      const btnRect = el.getBoundingClientRect();
      const labelRect = el.firstElementChild?.getBoundingClientRect() ?? btnRect;
      return {
        left: style.paddingLeft,
        right: style.paddingRight,
        leftGap: Math.round(labelRect.left - btnRect.left),
        rightGap: Math.round(btnRect.right - labelRect.right),
      };
    });
  expect(applyPadding.left).toBe(applyPadding.right);
  expect(Math.abs(applyPadding.leftGap - applyPadding.rightGap)).toBeLessThanOrEqual(1);
});

test("right vertical composer panel stays localized and overflow-free across all 6 locales", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  const cases = [
    ["en-US", "Expand composer", "Return to dock"],
    ["ko-KR", "컴포저 펼치기", "아래 독으로"],
    ["ja-JP", "コンポーザーを展開", "ドックに戻す"],
    ["zh-cn", "展开配色器", "返回底部栏"],
    ["es-MX", "Expandir compositor", "Volver al dock"],
    ["pt-BR", "Expandir compositor", "Voltar ao dock"],
  ] as const;

  let activeHostLocale: string = cases[0][0];
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() !== "document") return route.continue();
    const response = await route.fetch();
    const body = (await response.text()).replace(
      "<html",
      `<html data-huefy-vscode-locale="${activeHostLocale}"`,
    );
    return route.fulfill({ response, body });
  });

  for (const [hostLocale, expandLabel, returnLabel] of cases) {
    activeHostLocale = hostLocale;
    await page.goto(baseURL ?? "http://127.0.0.1:4174");
    await expect(page.getByTestId("ext-source-trigger")).toBeVisible();
    const expandBtn = page.getByRole("button", { name: expandLabel, exact: true });
    await expect(expandBtn).toBeVisible();
    // Editing adds the reset action and changes the width of the draft status.
    const hex = page.locator('[class*="composer-hex-row"] input');
    await hex.fill("#C0AA15");
    await hex.press("Enter");
    for (const [width, height] of [
      [220, 740],
      [275, 230],
      [328, 350],
      [1181, 810],
      [1280, 820],
    ]) {
      await page.setViewportSize({ width, height });
      await checkReachable(page, "dock");
    }
    await expandBtn.click();
    await expect(page.getByRole("button", { name: returnLabel, exact: true })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, hostLocale).toBe(0);
  }
});

test("pinning after removing #9 of 10 pins generates a unique next name without duplicate #10", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const sheet = page.getByRole("region", { name: "Export", exact: true });
  const pinBtn = sheet.getByRole("button", { name: "Pin variant", exact: true });
  for (let i = 0; i < 10; i += 1) {
    await pinBtn.click();
  }
  await expect(pinBtn).toBeDisabled();
  await sheet.getByRole("button", { name: /Remove .* #9$/ }).click();
  await expect(pinBtn).toBeEnabled();
  await pinBtn.click();
  const pinLabels = await sheet.locator("button").filter({ hasText: /#\d+$/ }).allTextContents();
  expect(pinLabels).toHaveLength(10);
  expect(new Set(pinLabels).size).toBe(10);
  expect(pinLabels.some((label) => /#11$/.test(label))).toBe(true);
  expect(pinLabels.filter((label) => /#10$/.test(label))).toHaveLength(1);
});

test("Export JSON preserves the source, pin and latest edit; Copy palette JSON exports the edit @check-draft-export", async ({
  page,
}) => {
  const preview = page.locator("#huefy-extension-preview");
  const background = () =>
    preview.evaluate((el) => el.style.getPropertyValue("--huefy-preview-bg").toLowerCase());
  const edit = async (color: string) => {
    await page.getByRole("button", { name: "Fine-tune", exact: true }).click();
    const hex = page.getByRole("textbox", { name: "Background HEX value", exact: true });
    await hex.fill(color);
    await hex.press("Enter");
    await expect.poll(background).toBe(color);
    await hex.press("Escape");
  };
  const original = await background();
  const pinned = "#18304e";
  const edited = "#09284d";
  const openExport = page.getByRole("button", { name: "Export", exact: true });
  const sheet = page.getByRole("region", { name: "Export", exact: true });
  await edit(pinned);
  await openExport.click();
  await sheet.getByRole("button", { name: "Pin variant", exact: true }).click();
  await page.keyboard.press("Escape");
  await edit(edited);
  await openExport.click();
  await sheet.getByRole("button", { name: "Copy palette JSON", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Palette JSON copied$/ })).toBeVisible();
  await sheet.getByRole("button", { name: "Export JSON", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Draft JSON copied$/ })).toBeVisible();
  const payloads = await page.evaluate(() =>
    (
      window as Window & { __huefyMockVsCodeMessages: { type: string; text?: string }[] }
    ).__huefyMockVsCodeMessages
      .filter((m) => m.type === "copy-text" && typeof m.text === "string")
      .map((m) => JSON.parse(m.text!) as Record<string, unknown>),
  );
  expect(payloads).toHaveLength(2);
  expect(payloads[0]).toMatchObject({ colors: { "editor.background": edited } });
  const sourceTheme = { ui: { background: original } };
  expect(validateStudioDraft(payloads[1])).toMatchObject({
    ok: true,
    draft: {
      version: 1,
      sourceTheme,
      editingTheme: { ui: { background: edited } },
      savedVariants: [{ sourceTheme, theme: { ui: { background: pinned } } }],
    },
  });
});

test("Packs apply buttons expose distinct accessible names while keeping visible text and Packs tab fits at 220px", async ({
  page,
  baseURL,
}) => {
  await page.getByRole("navigation").getByRole("button", { name: "Packs", exact: true }).click();
  const articles = page.locator('[data-route="extension-explore"] article');
  await expect(articles).toHaveCount(12);
  const buttons = await articles.locator("button").evaluateAll((els) =>
    els.map((el) => ({
      text: el.textContent?.trim() ?? "",
      aria: el.getAttribute("aria-label") ?? "",
    })),
  );
  expect(buttons.every((b) => b.text === "Apply theme")).toBe(true);
  expect(new Set(buttons.map((b) => b.aria)).size).toBe(12);

  for (const [hostLocale, packsLabel] of [
    ["en-US", "Packs"],
    ["ja-JP", "テーマパック"],
    ["es-MX", "Paquetes"],
    ["pt-BR", "Pacotes"],
  ] as const) {
    await page.route("**/*", async (route) => {
      if (route.request().resourceType() !== "document") return route.continue();
      const response = await route.fetch();
      const body = (await response.text()).replace(
        "<html",
        `<html data-huefy-vscode-locale="${hostLocale}"`,
      );
      return route.fulfill({ response, body });
    });
    await page.setViewportSize({ width: 220, height: 740 });
    await page.goto(baseURL ?? "http://127.0.0.1:4174");
    const packsTab = page
      .getByRole("navigation")
      .getByRole("button", { name: packsLabel, exact: true });
    await expect(packsTab).toBeVisible();
    const boxInStudio = await packsTab.boundingBox();
    expect(boxInStudio, hostLocale).not.toBeNull();
    expect(boxInStudio!.x + boxInStudio!.width, hostLocale).toBeLessThanOrEqual(220.5);
    await packsTab.click();
    const boxInPacks = await packsTab.boundingBox();
    expect(boxInPacks, hostLocale).not.toBeNull();
    expect(boxInPacks!.x + boxInPacks!.width, hostLocale).toBeLessThanOrEqual(220.5);
    await page.unroute("**/*");
  }
});

test("a narrow editor switches between one role and the entire palette", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const scope = page.getByRole("combobox", { name: "ROLES" });
  const wheel = page.getByRole("slider", { name: "Color composer" });
  await expect(scope).toHaveValue("");
  await scope.selectOption({ label: "String" });
  await expect(wheel).toHaveAttribute("aria-valuetext", /^String · /);
  const hex = page.getByRole("textbox", { name: "HEX · String" });
  const start = await hex.inputValue();
  await wheel.press("ArrowRight");
  await expect(hex).not.toHaveValue(start);
  await scope.selectOption({ label: "All" });
  await expect(wheel).toHaveAttribute("aria-valuetext", /^All · /);
});

test("very short split editors keep all action centers clickable inside the viewport", async ({
  page,
}) => {
  const hex = page.locator('[class*="composer-hex-row"] input');
  await hex.fill("#CC5500");
  await hex.press("Enter");
  for (const [width, height] of [
    [488, 148],
    [402, 117],
  ]) {
    await page.setViewportSize({ width, height });
    await checkReachable(page, "dock");
  }
  await page.getByRole("button", { name: "Expand composer" }).click();
  await expect(page.getByTestId("ext-source-trigger")).toBeHidden();
  await page.keyboard.press("Escape");
  await checkReachable(page, "dock");
});
