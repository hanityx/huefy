import { expect, test } from "@playwright/test";

test("typing into the code sample keeps every letter when the page is slow", async ({ page }) => {
  // React does its follow-up work in MessageChannel tasks. Delaying them is what a
  // busy computer does: the next letter arrives before the last one is processed.
  await page.addInitScript(() => {
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (...args: Parameters<typeof post>) {
      setTimeout(() => post.apply(this, args), 40);
    };
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  const lines = page.locator(".monaco-editor .view-lines").first();
  await expect(lines).not.toBeEmpty({ timeout: 20_000 });
  await lines.click();
  await page.keyboard.type("typedbyhandquickly", { delay: 15 });
  await expect(lines).toContainText("typedbyhandquickly");
});
