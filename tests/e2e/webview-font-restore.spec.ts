import { expect, test, type Page } from "@playwright/test";

type HostMessage = Record<string, unknown>;

// Mock VS Code host: records every webview message and lets the test push host messages.
const installMockHost = async (page: Page, initialFonts: HostMessage) => {
  await page.addInitScript((initial) => {
    const w = window as unknown as {
      __posted: Array<Record<string, unknown>>;
      __hostPush: (data: Record<string, unknown>) => void;
      acquireVsCodeApi: () => unknown;
    };
    w.__posted = [];
    w.__hostPush = (data) => window.dispatchEvent(new MessageEvent("message", { data }));
    w.acquireVsCodeApi = () => ({
      getState: () => ({}),
      setState: () => {},
      postMessage: (value: unknown) => {
        const msg = value as Record<string, unknown>;
        w.__posted.push(msg);
        if (msg.type === "list-installed-fonts") {
          setTimeout(() => w.__hostPush({ ...initial, requestId: msg.requestId }), 0);
        }
      },
    });
  }, initialFonts);
};

const fontMessages = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __posted: Array<Record<string, unknown>> }).__posted.filter(
      (m) => m.type === "set-editor-font",
    ),
  );

const hostPush = (page: Page, data: HostMessage) =>
  page.evaluate(
    (d) => (window as unknown as { __hostPush: (x: unknown) => void }).__hostPush(d),
    data,
  );

const fonts = [{ family: "Hack" }, { family: "QA Mono" }, { family: "Fira Code" }];

test("Restore original follows the host backup after a panel reopen, even when the font looks unchanged", async ({
  page,
}) => {
  // Reopened panel: the active font is the one Huefy applied earlier, so the webview has no
  // "before" value of its own. Only the host-persisted backup can enable Restore.
  await installMockHost(page, {
    type: "installed-fonts",
    ok: true,
    fonts: [{ family: "Hack", isActive: true }, ...fonts.slice(1)],
    activeFontFamily: "Hack",
    rawFontFamily: "'Hack', 'SF Mono', monospace",
    hasExplicitSetting: true,
    hasWorkspaceOverride: false,
    canRestoreOriginal: true,
  });
  await page.goto("/");
  const trigger = page.getByTestId("ext-font-trigger");
  await expect(trigger).toContainText("Hack");

  await trigger.click();
  const restore = page.getByTestId("ext-font-restore");
  await expect(restore).toBeVisible();
  await restore.click();

  const [sent] = await fontMessages(page);
  expect(sent).toMatchObject({ type: "set-editor-font", restoreRaw: true });
  // No optimistic guess while the host decides what "original" is.
  await expect(trigger).toContainText("Hack");

  await hostPush(page, {
    type: "set-editor-font-result",
    requestId: sent!.requestId,
    ok: true,
    activeFontFamily: "Fira Code",
    rawFontFamily: "'Fira Code', monospace",
    hasExplicitSetting: true,
    hasWorkspaceOverride: false,
    canRestoreOriginal: false,
  });
  await expect(trigger).toContainText("Fira Code");
  await trigger.click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await expect(page.getByTestId("ext-font-restore")).toHaveCount(0);
});

test("a manual editor.fontFamily edit hides Restore original as soon as the host drops its backup", async ({
  page,
}) => {
  await installMockHost(page, {
    type: "installed-fonts",
    ok: true,
    fonts,
    activeFontFamily: "Menlo",
    rawFontFamily: "Menlo, Monaco, 'Courier New', monospace",
    hasExplicitSetting: false,
    hasWorkspaceOverride: false,
    canRestoreOriginal: false,
  });
  await page.goto("/");
  const trigger = page.getByTestId("ext-font-trigger");
  await expect(trigger).toContainText("Menlo");

  await trigger.click();
  await page.getByRole("option", { name: "QA Mono" }).click();
  const [sent] = await fontMessages(page);
  await hostPush(page, {
    type: "set-editor-font-result",
    requestId: sent!.requestId,
    ok: true,
    activeFontFamily: "QA Mono",
    rawFontFamily: "'QA Mono', monospace",
    hasExplicitSetting: true,
    hasWorkspaceOverride: false,
    canRestoreOriginal: true,
  });
  await expect(trigger).toContainText("QA Mono");
  await trigger.click();
  await expect(page.getByTestId("ext-font-restore")).toBeVisible();
  await page.keyboard.press("Escape");

  // The user edits settings.json; the host refreshes on onDidChangeConfiguration.
  await hostPush(page, {
    type: "installed-fonts",
    ok: true,
    fonts,
    activeFontFamily: "Victor Mono",
    rawFontFamily: "'Victor Mono', monospace",
    hasExplicitSetting: true,
    hasWorkspaceOverride: false,
    canRestoreOriginal: false,
  });
  await expect(trigger).toContainText("Victor Mono");
  await trigger.click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await expect(page.getByTestId("ext-font-restore")).toHaveCount(0);
});
