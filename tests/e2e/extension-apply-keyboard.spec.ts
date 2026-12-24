import { expect, test } from "@playwright/test";
import { createMockVsCodeExtensionInitScript } from "../../scripts/qa/qa-helpers.mjs";

test("wide VS Code Studio Apply is keyboard accessible without advertising an unbound command key", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: "dark",
  });
  await context.addInitScript(createMockVsCodeExtensionInitScript());
  try {
    const page = await context.newPage();
    await page.goto(baseURL ?? "http://127.0.0.1:4174");
    const studio = page.locator('[data-route="extension-studio"]');
    const apply = studio.getByRole("button", { name: "Apply", exact: true });
    const fineTune = studio.getByRole("button", { name: "Fine-tune", exact: true });
    const requests = () =>
      page.evaluate(() => {
        const fixture = window as Window & {
          __huefyMockVsCodeMessages?: Array<{ type: string; live?: boolean }>;
        };
        return (
          fixture.__huefyMockVsCodeMessages?.filter(
            (message) => message.type === "apply-theme" && !message.live,
          ).length ?? 0
        );
      });
    const edit = async (value: string) => {
      await fineTune.click();
      const input = studio.getByRole("textbox", { name: "Background HEX value", exact: true });
      await input.fill(value);
      await input.press("Tab");
      await fineTune.click();
    };

    await expect(apply).toHaveText("Apply");
    await edit("#234768");
    expect(await requests()).toBe(0);
    await apply.focus();
    await expect(apply).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(requests).toBe(1);

    await edit("#345975");
    await apply.focus();
    await expect(apply).toBeFocused();
    await page.keyboard.press("Space");
    await expect.poll(requests).toBe(2);
  } finally {
    await context.close();
  }
});
