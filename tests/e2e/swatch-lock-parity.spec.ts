import { expect, test, type Locator, type Page } from "@playwright/test";

type Method = "click" | "Enter" | "Space";

const chip = (page: Page, role: string) =>
  page.locator(`[role="button"][aria-label^="${role} color #"]:visible`).first();

async function activate(target: Locator, method: Method, direct = false) {
  if (method === "click") {
    await target.click({ modifiers: direct ? ["Shift"] : [] });
    return;
  }
  await target.focus();
  await target.press(direct ? `Shift+${method}` : method);
  // Keyboard activation must not move focus away from the swatch.
  await expect(target).toBeFocused();
}

async function expectChip(
  target: Locator,
  state: { current: boolean; locked: boolean; action: string },
) {
  if (state.current) await expect(target).toHaveAttribute("aria-current", "true");
  else await expect(target).not.toHaveAttribute("aria-current", /.*/);
  await expect(target).toHaveAttribute("aria-pressed", String(state.locked));
  if (state.locked) await expect(target).toHaveAttribute("data-locked", "true");
  else await expect(target).not.toHaveAttribute("data-locked", /.*/);
  await expect(target).toHaveAttribute(
    "aria-label",
    new RegExp(`^\\S+ color #[0-9A-F]{6}\\. ${state.action}$`),
  );
  await expect(target).toHaveAttribute("title", new RegExp(` · #[0-9A-F]{6} · ${state.action}$`));
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "en"));
  // The role swatches sit inline in the Studio composer at desktop width on every engine.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

for (const method of ["click", "Enter", "Space"] as const) {
  test(`swatch ${method} selects first, then locks, with truthful ARIA`, async ({ page }) => {
    const keyword = chip(page, "Keyword");
    const string = chip(page, "String");
    const number = chip(page, "Number");

    await expect(page.getByRole("button", { name: "All", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expectChip(keyword, { current: false, locked: false, action: "Select role" });
    await expectChip(string, { current: false, locked: false, action: "Select role" });

    // 1st activation on an inactive swatch only selects it.
    await activate(string, method);
    await expectChip(string, { current: true, locked: false, action: "Lock color" });
    await expectChip(keyword, { current: false, locked: false, action: "Select role" });

    // 2nd activation on the now-active swatch toggles its lock.
    await activate(string, method);
    await expectChip(string, { current: true, locked: true, action: "Unlock color" });
    await expect(
      page.getByRole("status").filter({ hasText: "String locked" }).first(),
    ).toBeAttached();

    // Selecting another role keeps the lock and says so.
    await activate(keyword, method);
    await expectChip(keyword, { current: true, locked: false, action: "Lock color" });
    await expectChip(string, { current: false, locked: true, action: "Locked, select role" });

    // Shift + activation locks directly without moving the selection.
    await activate(number, method, true);
    await expectChip(number, { current: false, locked: true, action: "Locked, select role" });
    await expectChip(keyword, { current: true, locked: false, action: "Lock color" });

    // A locked inactive swatch is selected first, then unlocked; other locks stay.
    await activate(string, method);
    await activate(string, method);
    await expectChip(string, { current: true, locked: false, action: "Lock color" });
    await expectChip(number, { current: false, locked: true, action: "Locked, select role" });
  });
}

test("holding Enter on an inactive swatch does not auto-repeat into a lock", async ({ page }) => {
  const string = chip(page, "String");
  await string.focus();
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expectChip(string, { current: true, locked: false, action: "Lock color" });
});
