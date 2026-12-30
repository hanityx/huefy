import { expect, test, type Page } from "@playwright/test";
import { createMockVsCodeExtensionInitScript } from "../../scripts/qa/qa-helpers.mjs";

type SavedDraft = {
  baseRevision?: number;
  editingTheme: {
    tokens: Record<string, { color: string }>;
    meta: { lockedRoles?: string[] };
  };
};
type TwoWindowHost = { draft: SavedDraft | null; revision: number; conflicts: number };
type HostWindow = Window & { __host: TwoWindowHost };

const lockButton = (page: Page) => page.getByTestId("composer-active-lock");
const expectLocked = (page: Page, locked: boolean) =>
  expect(lockButton(page)).toHaveAttribute("aria-pressed", String(locked));

async function openStudio(page: Page) {
  await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "en"));
  await page.goto("/");
  await expect(page.getByTestId("ext-source-trigger")).toBeVisible();
}

async function setStringColor(page: Page, hex: string) {
  const studio = page.locator('[data-route="extension-studio"]');
  await studio.getByRole("button", { name: "Fine-tune", exact: true }).click();
  const field = studio.getByRole("textbox", { name: "String HEX value", exact: true });
  await field.fill(hex);
  await field.press("Enter");
  await field.press("Escape");
}

// A host that reports a stale save and returns its own draft, as after another window's save.
async function installTwoWindowHost(page: Page) {
  await page.addInitScript(() => {
    const host: TwoWindowHost = { draft: null, revision: 0, conflicts: 0 };
    (window as unknown as HostWindow).__host = host;
    let state: unknown = {};
    const send = (data: object) =>
      setTimeout(() => window.dispatchEvent(new MessageEvent("message", { data })), 20);
    Object.assign(window, {
      acquireVsCodeApi: () => ({
        getState: () => state,
        setState: (next: unknown) => (state = next),
        postMessage: (m: { type: string; requestId: string; draft: SavedDraft }) => {
          const reply = { requestId: m.requestId, ok: true };
          if (m.type === "request-studio-draft") {
            const draft = host.draft && { ...host.draft, revision: host.revision };
            send({ ...reply, type: "studio-draft-state", draft });
          }
          if (m.type !== "save-studio-draft") return;
          if ((m.draft.baseRevision ?? 0) !== host.revision) {
            host.conflicts += 1;
            send({ ...reply, type: "studio-draft-result", ok: false, conflict: true });
            return;
          }
          host.draft = structuredClone(m.draft);
          host.revision += 1;
          send({ ...reply, type: "studio-draft-result", revision: host.revision });
        },
      }),
    });
  });
}

test("a lock and an unlock survive another window's save, and the next color edit", async ({
  page,
}) => {
  await installTwoWindowHost(page);
  await openStudio(page);
  const saved = () =>
    page.evaluate(() => {
      const { draft, conflicts } = (window as unknown as HostWindow).__host;
      const theme = draft?.editingTheme;
      return {
        conflicts,
        locks: theme?.meta.lockedRoles ?? [],
        comment: theme?.tokens.comment.color,
        string: theme?.tokens.string.color,
      };
    });
  const saveInOtherWindow = (comment: string) =>
    page.evaluate((color) => {
      const { __host } = window as unknown as HostWindow;
      __host.draft!.editingTheme.tokens.comment.color = color;
      __host.revision += 1;
    }, comment);

  await setStringColor(page, "#59d185");
  await expect.poll(saved).toMatchObject({ string: "#59d185" });
  await saveInOtherWindow("#aa5500");
  await lockButton(page).click();
  await expect
    .poll(saved)
    .toEqual({ conflicts: 1, locks: ["keyword"], comment: "#aa5500", string: "#59d185" });
  await expectLocked(page, true);

  await saveInOtherWindow("#aa6600");
  await lockButton(page).click();
  await expect
    .poll(saved)
    .toEqual({ conflicts: 2, locks: [], comment: "#aa6600", string: "#59d185" });
  await expectLocked(page, false);

  await saveInOtherWindow("#aa7700");
  await lockButton(page).click();
  await expect.poll(saved).toMatchObject({ conflicts: 3, locks: ["keyword"] });
  await setStringColor(page, "#123456");
  await expect
    .poll(saved)
    .toEqual({ conflicts: 3, locks: ["keyword"], comment: "#aa7700", string: "#123456" });
  await expectLocked(page, true);
});

test("Reset draft restores the colors and keeps the locks", async ({ page }) => {
  await page.addInitScript(createMockVsCodeExtensionInitScript());
  await openStudio(page);
  await lockButton(page).click();
  await expectLocked(page, true);
  await setStringColor(page, "#59d185");
  const chip = page.locator('[role="button"][aria-label^="String color #59d185" i]').first();
  await expect(chip).toBeAttached();

  const studio = page.locator('[data-route="extension-studio"]');
  await studio.getByRole("button", { name: "Reset draft", exact: true }).first().click();
  await expect(chip).toHaveCount(0);
  await expectLocked(page, true);
});

test("a VS Code theme change updates the colors and keeps the locks", async ({ page }) => {
  await page.addInitScript(createMockVsCodeExtensionInitScript());
  await openStudio(page);
  const changeVsCodeTheme = (themeId: string, background: string, syncSeq: number) =>
    page.evaluate((data) => window.postMessage(data, "*"), {
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq,
      themeId,
      payload: { name: themeId, colors: { "editor.background": background } },
    });
  const background = () =>
    page
      .locator("#huefy-extension-preview")
      .evaluate((el) => (el as HTMLElement).style.getPropertyValue("--huefy-preview-bg"));

  await changeVsCodeTheme("ext.dark", "#1e1e1e", 901);
  await expect.poll(background).toBe("#1e1e1e");
  await lockButton(page).click();
  await expectLocked(page, true);
  // The saved receipt comes first; an unsaved lock would hold back the theme change.
  await expect(async () => {
    await changeVsCodeTheme("ext.light", "#ffffff", 902);
    expect(await background()).toBe("#ffffff");
  }).toPass();
  await expectLocked(page, true);
});
