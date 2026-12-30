import { expect, test, type Page } from "@playwright/test";

type HostMessage = Record<string, unknown>;

const MOCK_58_FONTS = [
  { family: "Monaco", isActive: true },
  { family: "Anonymous Pro for Powerline" },
  ...Array.from({ length: 56 }, (_, i) => ({
    family: `Mono Specimen ${String(i + 1).padStart(2, "0")}`,
  })),
];

const installMockHost = async (page: Page, initialFonts: HostMessage) => {
  await page.addInitScript((fontsPayload) => {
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
          setTimeout(() => w.__hostPush({ ...fontsPayload, requestId: msg.requestId }), 0);
        } else if (msg.type === "request-studio-draft") {
          setTimeout(
            () =>
              w.__hostPush({
                type: "studio-draft-state",
                ok: true,
                draft: null,
                hasAppliedState: false,
                requestId: msg.requestId,
              }),
            0,
          );
        } else if (msg.type === "save-studio-draft") {
          setTimeout(
            () =>
              w.__hostPush({
                type: "studio-draft-result",
                requestId: msg.requestId,
                ok: true,
                savedAt: Date.now(),
                revision: 1,
              }),
            0,
          );
        } else if (msg.type === "set-editor-font") {
          const isRestore = msg.restoreRaw === true;
          const nextFamily = isRestore ? "Menlo" : String(msg.fontFamily ?? "");
          setTimeout(
            () =>
              w.__hostPush({
                type: "set-editor-font-result",
                requestId: msg.requestId,
                ok: true,
                activeFontFamily: nextFamily,
                rawFontFamily: `'${nextFamily}', monospace`,
                hasExplicitSetting: true,
                hasWorkspaceOverride: false,
                canRestoreOriginal: !isRestore,
              }),
            0,
          );
        } else if (msg.type === "apply-theme") {
          setTimeout(
            () =>
              w.__hostPush({
                type: "apply-result",
                requestId: msg.requestId,
                ok: true,
                live: msg.live === true,
                colorsOnly: msg.colorsOnly === true,
                appliedAt: Date.now(),
              }),
            0,
          );
        }
      },
    });
  }, initialFonts);
};

const postedMessages = (page: Page) =>
  page.evaluate(() => (window as unknown as { __posted: Array<Record<string, unknown>> }).__posted);

const hostPush = (page: Page, data: HostMessage) =>
  page.evaluate(
    (d) => (window as unknown as { __hostPush: (x: unknown) => void }).__hostPush(d),
    data,
  );

test("at 421x673 with 58 installed fonts, clicking the center of Restore original hits Restore original (never Export)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 421, height: 673 });
  await installMockHost(page, {
    type: "installed-fonts",
    ok: true,
    fonts: MOCK_58_FONTS,
    activeFontFamily: "Monaco",
    rawFontFamily: "'Monaco', monospace",
    hasExplicitSetting: true,
    hasWorkspaceOverride: false,
    canRestoreOriginal: true,
  });

  await page.goto("/");
  const trigger = page.getByTestId("ext-font-trigger");
  await expect(trigger).toContainText("Monaco");

  await trigger.click();
  const menu = page.getByTestId("ext-font-menu");
  const restore = page.getByTestId("ext-font-restore");
  await expect(menu).toBeVisible();
  await expect(restore).toBeVisible();

  const hitCheck = await page.evaluate(() => {
    const restoreEl = document.querySelector<HTMLElement>('[data-testid="ext-font-restore"]');
    const menuEl = document.querySelector<HTMLElement>('[data-testid="ext-font-menu"]');
    const railEl = document.querySelector<HTMLElement>('[role="toolbar"]');
    if (!restoreEl || !menuEl || !railEl) {
      throw new Error("Missing font menu, restore button, or dock rail");
    }
    const rBox = restoreEl.getBoundingClientRect();
    const mBox = menuEl.getBoundingClientRect();
    const railBox = railEl.getBoundingClientRect();
    const cx = rBox.left + rBox.width / 2;
    const cy = rBox.top + rBox.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    return {
      cx,
      cy,
      restoreBottom: rBox.bottom,
      menuBottom: mBox.bottom,
      railTop: railBox.top,
      hitsRestore: Boolean(hit && restoreEl.contains(hit)),
      hitText: hit?.textContent?.trim() ?? null,
    };
  });

  expect(hitCheck.hitsRestore, `Center hit was: ${hitCheck.hitText}`).toBe(true);
  expect(hitCheck.restoreBottom).toBeLessThanOrEqual(673);
  expect(hitCheck.menuBottom).toBeLessThanOrEqual(hitCheck.railTop);

  // Also verify on a short pane just above the 440px tab-hide breakpoint (421x460),
  // where the menu overlaps the dock visually, the portaled menu stays above the dock
  // so Restore original center still wins hit testing inside the viewport.
  await page.setViewportSize({ width: 421, height: 460 });
  const shortPaneHit = await page.evaluate(() => {
    const restoreEl = document.querySelector<HTMLElement>('[data-testid="ext-font-restore"]');
    if (!restoreEl) throw new Error("Missing restore button");
    const rBox = restoreEl.getBoundingClientRect();
    const cx = rBox.left + rBox.width / 2;
    const cy = rBox.top + rBox.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    return {
      bottom: rBox.bottom,
      hitsRestore: Boolean(hit && restoreEl.contains(hit)),
      hitText: hit?.textContent?.trim() ?? null,
    };
  });
  expect(shortPaneHit.hitsRestore, `Short pane hit was: ${shortPaneHit.hitText}`).toBe(true);
  expect(shortPaneHit.bottom).toBeLessThanOrEqual(460);

  // Restore to 421x673 and click the exact center of Restore original with a real pointer click.
  await page.setViewportSize({ width: 421, height: 673 });
  // The menu moves on the page's own resize event, which can arrive after the call above returns.
  await expect
    .poll(async () => {
      const menuBox = await menu.boundingBox();
      const railBox = await page.locator('[role="toolbar"]').first().boundingBox();
      return menuBox && railBox && menuBox.y + menuBox.height <= railBox.y;
    })
    .toBe(true);
  const finalCenter = await page.evaluate(() => {
    const restoreEl = document.querySelector<HTMLElement>('[data-testid="ext-font-restore"]');
    if (!restoreEl) throw new Error("Missing restore button");
    const rBox = restoreEl.getBoundingClientRect();
    return { cx: rBox.left + rBox.width / 2, cy: rBox.top + rBox.height / 2 };
  });
  await page.mouse.click(finalCenter.cx, finalCenter.cy);

  const fontMsgs = (await postedMessages(page)).filter((m) => m.type === "set-editor-font");
  expect(fontMsgs).toHaveLength(1);
  expect(fontMsgs[0]).toMatchObject({ type: "set-editor-font", restoreRaw: true });
  await expect(page.getByRole("region", { name: /export/i })).toHaveCount(0);
});

for (const scenario of [
  { width: 421, height: 673, fontFamily: "Anonymous Pro for Powerline" },
  { width: 320, height: 600, fontFamily: "Monaco" },
]) {
  test(`immediate reopen after selecting "${scenario.fontFamily}" at ${scenario.width}x${scenario.height} keeps Restore original above the active font toast`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: scenario.width, height: scenario.height });
    await installMockHost(page, {
      type: "installed-fonts",
      ok: true,
      fonts: MOCK_58_FONTS,
      activeFontFamily: "Menlo",
      rawFontFamily: "'Menlo', monospace",
      hasExplicitSetting: true,
      hasWorkspaceOverride: false,
      canRestoreOriginal: false,
    });

    await page.goto("/");
    const trigger = page.getByTestId("ext-font-trigger");
    await expect(trigger).toBeVisible();

    // Select font -> host replies immediately -> .srToast ("Font: ...") is now actively visible!
    await trigger.click();
    const option = page.locator(`[role="option"][data-font-family="${scenario.fontFamily}"]`);
    await expect(option).toBeVisible();
    await option.click();

    const fontToast = page.getByRole("status").filter({ hasText: scenario.fontFamily });
    await expect(fontToast).toBeVisible();

    // Immediately reopen the font menu while the toast is still actively visible.
    await trigger.click();
    const restore = page.getByTestId("ext-font-restore");
    await expect(restore).toBeVisible();
    await expect(fontToast).toBeVisible();

    const hit = await page.evaluate(() => {
      const restoreEl = document.querySelector<HTMLElement>('[data-testid="ext-font-restore"]');
      if (!restoreEl) throw new Error("Missing restore button");
      const rBox = restoreEl.getBoundingClientRect();
      const cx = rBox.left + rBox.width / 2;
      const cy = rBox.top + rBox.height / 2;
      const target = document.elementFromPoint(cx, cy);
      return {
        cx,
        cy,
        hitsRestore: Boolean(target && restoreEl.contains(target)),
        hitTag: target?.tagName ?? null,
        hitText: target?.textContent?.trim() ?? null,
      };
    });

    expect(hit.hitsRestore, `Center hit was ${hit.hitTag}: ${hit.hitText}`).toBe(true);

    // Real pointer click at the center of Restore original must fire restore immediately.
    await page.mouse.click(hit.cx, hit.cy);
    const restoreMsgs = (await postedMessages(page)).filter(
      (m) => m.type === "set-editor-font" && m.restoreRaw === true,
    );
    expect(restoreMsgs).toHaveLength(1);
    await expect(page.getByRole("region", { name: /export/i })).toHaveCount(0);
  });
}

test("host-reverted clears APPLIED timestamp to Unapplied, switches Live to Off, and stops subsequent edits from live-applying", async ({
  page,
}) => {
  await page.setViewportSize({ width: 520, height: 740 });
  await installMockHost(page, {
    type: "installed-fonts",
    ok: true,
    fonts: [{ family: "Monaco", isActive: true }],
    activeFontFamily: "Monaco",
    rawFontFamily: "'Monaco', monospace",
    hasExplicitSetting: true,
    hasWorkspaceOverride: false,
    canRestoreOriginal: false,
  });

  await page.goto("/");

  // Make a color edit via Fine-tune so the draft has a real change to apply.
  const fineTuneBtn = page.getByRole("button", { name: /^Fine-tune$/i });
  await expect(fineTuneBtn).toBeVisible();
  await fineTuneBtn.click();
  const backgroundHex = page.getByRole("textbox", { name: "Background HEX value", exact: true });
  await expect(backgroundHex).toBeVisible();
  await backgroundHex.fill("#223344");
  await backgroundHex.press("Enter");

  // Turn Live ON -> mock host acknowledges apply -> panel shows APPLIED HH:MM and LIVE On.
  const liveBtn = page.getByRole("button", { name: /^Live$/i });
  await expect(liveBtn).toHaveAttribute("aria-pressed", "false");
  await liveBtn.click();
  await expect(liveBtn).toHaveAttribute("aria-pressed", "true");

  await expect(page.getByText(/^\d{2}:\d{2}$/)).toBeVisible();
  await expect(page.getByText(/^On$/)).toBeVisible();

  const applyCountBeforeRevert = (await postedMessages(page)).filter(
    (m) => m.type === "apply-theme",
  ).length;
  expect(applyCountBeforeRevert).toBeGreaterThanOrEqual(1);

  // Simulate Command Palette `Huefy: Revert Applied Theme` host broadcast.
  await hostPush(page, {
    type: "host-reverted",
    reverted: true,
    revertedAt: Date.now(),
  });

  await expect(liveBtn).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText(/^Unapplied$/)).toBeVisible();
  await expect(page.getByText(/^Off$/)).toBeVisible();
  await expect(page.getByText(/^\d{2}:\d{2}$/)).toHaveCount(0);

  // Wait for the edited draft to reach the host before checking that Live stayed off.
  await backgroundHex.fill("#334455");
  await backgroundHex.press("Enter");
  await expect
    .poll(
      async () =>
        (await postedMessages(page)).findLast((message) => message.type === "save-studio-draft")
          ?.draft,
    )
    .toMatchObject({ editingTheme: { ui: { background: "#334455" } } });

  const applyCountAfterEdit = (await postedMessages(page)).filter(
    (m) => m.type === "apply-theme",
  ).length;
  expect(applyCountAfterEdit).toBe(applyCountBeforeRevert);
});
