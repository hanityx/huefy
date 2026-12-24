import { test, expect } from "@playwright/test";
import {
  collectLayoutAndDockTelemetry,
  createMockVsCodeExtensionInitScript,
  isExternalFontRequest,
  readBundledFontStatus,
} from "../../scripts/qa/qa-helpers.mjs";

import type { MonacoLivePreviewTelemetry } from "../../src/features/editor/monacoLivePreview";

declare global {
  interface Window {
    __huefyMonacoTelemetry?: MonacoLivePreviewTelemetry;
    __huefyMockInstalledThemeOptions?: { failNext: boolean; hold: boolean; release?: () => void };
  }
}

test.describe("Studio dock E2E", () => {
  test("bundles Geist Sans and Geist Mono locally with zero external font CDN requests", async ({
    page,
    baseURL,
  }) => {
    const localOrigin = new URL(baseURL ?? "http://127.0.0.1:4174").origin;
    const externalFontRequests: string[] = [];

    page.on("request", (req) => {
      if (isExternalFontRequest(req.url(), localOrigin, req.resourceType())) {
        externalFontRequests.push(req.url());
      }
    });

    await page.goto("/studio", { waitUntil: "networkidle" });
    await page.locator(".monaco-editor .view-lines").waitFor({ state: "visible", timeout: 20_000 });

    const fonts = await readBundledFontStatus(page);
    expect(externalFontRequests, "External font CDN request detected").toHaveLength(0);
    expect(
      fonts.hasGeistSans,
      `Geist Sans not loaded: ${JSON.stringify(fonts.loadedFamilies)}`,
    ).toBe(true);
    expect(
      fonts.hasGeistMono,
      `Geist Mono not loaded: ${JSON.stringify(fonts.loadedFamilies)}`,
    ).toBe(true);
    expect(fonts.monacoFontFamily?.toLowerCase()).toContain("geist mono");

    await expect
      .poll(() => page.evaluate(() => window.__huefyMonacoTelemetry?.remeasureFontsCalls ?? 0))
      .toBeGreaterThan(0);
  });

  test("a 30-step drag keeps Monaco and its minimap in sync and commits only once @check-drag", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/studio", { waitUntil: "networkidle" });
    const editor = page.locator(".monaco-editor").first();
    await expect(editor.locator(".view-line").first()).toBeVisible();
    const orb = page.getByRole("slider", { name: "Color composer" });
    const box = (await orb.boundingBox())!;
    const before = await page.evaluate(() => window.__huefyMonacoTelemetry!);
    const steps = 30;
    const move = (step: number) => {
      const ratio = step / steps;
      const angle = Math.PI * (-0.8 + 1.75 * ratio);
      const radius = box.width * 0.34 * (0.72 + 0.28 * Math.sin(ratio * Math.PI));
      return page.mouse.move(
        box.x + box.width / 2 + Math.cos(angle) * radius,
        box.y + box.height / 2 + Math.sin(angle) * radius,
      );
    };
    // Secondary buttons must not start a drag, and another pointer cannot
    // steal or cancel the current one while the color field has capture.
    await orb.dispatchEvent("pointerdown", { pointerType: "mouse", button: 2, pointerId: 77 });
    await expect(orb).toHaveAttribute("data-dragging", "false");
    await move(0);
    await page.mouse.down();
    await orb.dispatchEvent("pointerdown", { pointerType: "touch", pointerId: 77 });
    await orb.dispatchEvent("lostpointercapture", { pointerType: "touch", pointerId: 77 });
    await expect(orb).toHaveAttribute("data-dragging", "true");

    // Sampling the canvas itself catches a missed paint even when the minimap
    // container, editor CSS variables and selected color already agree.
    const recording = await editor.evaluateHandle((root) => {
      const canvas = root.querySelector<HTMLCanvasElement>(".minimap canvas")!;
      const ctx = canvas.getContext("2d")!;
      const chip = (name: string) =>
        document
          .querySelector(`[role="button"][aria-label^="${name} color #"]`)!
          .getAttribute("aria-label")!
          .match(/#[\da-f]{6}/i)![0]
          .toUpperCase();
      const rgb = (hex: string) =>
        "rgb(" +
        hex
          .slice(1)
          .match(/../g)!
          .map((c) => parseInt(c, 16))
          .join(", ") +
        ")";
      const background = (selector: string) =>
        getComputedStyle(root.querySelector(selector)!).backgroundColor;
      const frames = [] as Array<{
        live: boolean;
        commits: number;
        tick: string | null;
        background: string;
        keyword: string;
        matches: boolean;
      }>;
      const wheel = document.querySelector("[data-active-tick]")!;
      let released = false;
      let remaining = 4;
      window.addEventListener(
        "pointerup",
        () => {
          released = true;
        },
        { capture: true, once: true },
      );
      const sample = () => {
        const telemetry = window.__huefyMonacoTelemetry!;
        const bg = rgb(chip("Background"));
        const keyword = rgb(chip("Keyword"));
        const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
        const token = root.querySelector('.view-line span[class*="mtk"]');
        frames.push({
          live: telemetry.livePreviewActive,
          commits: telemetry.commitsTotal,
          tick: wheel.getAttribute("data-active-tick"),
          background: bg,
          keyword,
          matches:
            root.isConnected &&
            canvas.isConnected &&
            wheel.isConnected &&
            a === 255 &&
            `rgb(${r}, ${g}, ${b})` === bg &&
            background(".minimap") === bg &&
            background(".margin") === bg &&
            background(".lines-content") === bg &&
            token !== null &&
            getComputedStyle(token).color === keyword,
        });
        if (!released || --remaining > 0) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
      return frames;
    });

    for (let step = 1; step <= steps; step++) {
      await move(step);
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
    }
    const readSurfaces = () =>
      editor.evaluate((root) => {
        const style = (selector: string) => getComputedStyle(root.querySelector(selector)!);
        return {
          minimap: root.querySelector<HTMLCanvasElement>(".minimap canvas")!.toDataURL(),
          gutter: style(".margin-view-overlays .current-line").backgroundColor,
          line: style(".view-overlays .current-line").backgroundColor,
          guide: style(".core-guide-indent").boxShadow,
          numbers: style(".line-numbers").color,
          scrollbar: style(".scrollbar.vertical .slider").backgroundColor,
          paints: window.__huefyMonacoTelemetry!.paintsTotal,
        };
      });
    // Let the final move settle before releasing at exactly the same point.
    await page.evaluate(
      () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    );
    const held = await readSurfaces();
    await page.mouse.up();
    await expect(orb).toHaveAttribute("data-dragging", "false");
    await expect
      .poll(() => recording.evaluate((frames) => frames.filter((f) => !f.live).length))
      .toBe(4);
    const frames = await recording.jsonValue();
    await recording.dispose();
    const live = frames.filter((frame) => frame.live);
    expect(frames.filter((frame) => !frame.matches)).toEqual([]);
    expect(live.every((frame) => frame.commits === before.commitsTotal)).toBe(true);
    expect(new Set(live.map((f) => f.keyword)).size).toBeGreaterThan(1);
    expect(new Set(live.map((f) => f.background)).size).toBeGreaterThan(1);
    const minActiveTicks = test.info().project.name === "webkit-mobile" ? 2 : 4;
    expect(new Set(live.map((f) => f.tick)).size).toBeGreaterThanOrEqual(minActiveTicks);
    expect(held.paints - before.paintsTotal).toBeLessThanOrEqual(steps + 1);
    expect(frames.at(-1)?.commits).toBe(before.commitsTotal + 1);
    expect(await readSurfaces()).toEqual(held);
    expect(errors).toEqual([]);
  });

  test("Original is read-only and Edited regains the space released by the dock @check-original", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/studio");
    const editor = page.locator(".monaco-editor").first();
    const line = editor.locator(".view-line").first();
    await expect(line).toBeVisible({ timeout: 20_000 });
    const dock = page.locator('[data-appearance][aria-label="Color composer"]');
    const orb = dock.getByRole("slider", { name: "Color composer" });
    await expect(orb).toBeInViewport({ ratio: 1 });
    expect(await orb.boundingBox()).toMatchObject({ width: 92, height: 92 });
    const initial = (await editor.boundingBox())!;
    expect(initial.y + initial.height).toBeLessThanOrEqual((await dock.boundingBox())!.y);

    const originalText = await line.textContent();
    const input = editor.getByRole("textbox", { name: "Builder preview" });
    for (const mode of ["Original", "Edited"]) {
      await page.getByRole("button", { name: mode, exact: true }).click();
      await input.focus();
      await page.keyboard.press("Home");
      await page.keyboard.press(mode === "Original" ? "x" : "y");
      await page.keyboard.press("Escape");
    }
    await expect.poll(() => line.textContent()).toBe("y" + originalText);

    await page.getByRole("button", { name: "Expand composer", exact: true }).click();
    await expect.poll(() => orb.boundingBox()).toMatchObject({ width: 176, height: 176 });
    await expect
      .poll(async () => (await editor.boundingBox())!.height)
      .toBeGreaterThan(initial.height);
    const expanded = (await editor.boundingBox())!;
    expect(expanded.x + expanded.width).toBeLessThanOrEqual((await dock.boundingBox())!.x);
  });

  test("dragging one of several identical colors only repaints its own tokens", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto("/studio");
    await page.getByRole("button", { name: "Expand composer" }).click();
    const select = async (role: string) => {
      await page.getByRole("button", { name: new RegExp("^" + role + " color #") }).click();
      const hex = page.getByRole("textbox", { name: "HEX · " + role });
      await hex.fill("#667788");
      await hex.press("Enter");
    };
    await select("Keyword");
    await select("String");
    const firstLine = page.locator(".monaco-editor .view-line").first();
    const keyword = firstLine.locator('span[class*="mtk"]').first();
    const string = firstLine.locator('span[class*="mtk"]').filter({ hasText: "node:perf_hooks" });
    const shared = "rgb(102, 119, 136)";
    const wheel = page.getByRole("slider", { name: "Color composer" });
    for (const withForeground of [false, true]) {
      if (withForeground) {
        await select("Text color");
        await select("String");
      }
      await expect(keyword).toHaveCSS("color", shared);
      await expect(string).toHaveCSS("color", shared);
      await wheel.hover();
      await page.mouse.down();
      await expect(string).not.toHaveCSS("color", shared);
      await expect(keyword).toHaveCSS("color", shared);
      await page.mouse.up();
      await expect(keyword).toHaveCSS("color", shared);
      await expect(string).not.toHaveCSS("color", shared);
    }
  });

  test("Pure White Light Mode (#FFFFFF), real clipboard HEX copy/paste, keyboard shortcuts, and Studio sheets render cleanly", async ({
    page,
    context,
    browserName,
  }) => {
    if (browserName === "chromium") {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    }

    await page.goto("/studio", { waitUntil: "networkidle" });
    await page.locator(".monaco-editor .view-lines").waitFor({ state: "visible", timeout: 20_000 });
    await expect(page.getByRole("slider", { name: "Color composer" }).first()).toBeVisible();

    // Watch-dial tick rings + illuminated ticks
    const tickRings = await page
      .locator('[aria-label="Color composer"] svg[viewBox="0 0 112 112"] circle[stroke-dasharray]')
      .count();
    expect(tickRings, "Hue Orb watch-dial tick rings missing").toBeGreaterThanOrEqual(2);

    const illuminatedTicks = await page
      .locator('[aria-label="Color composer"] svg line[data-tick-angle]')
      .count();
    expect(illuminatedTicks, "Hue Orb illuminated active ticks missing").toBeGreaterThanOrEqual(3);

    // The glass sits above the color field but never intercepts a pick.
    const wheel = page.getByRole("slider", { name: "Color composer" });
    const orbPseudo = await wheel.evaluate((orbEl) => {
      const after = getComputedStyle(orbEl, "::after");
      const glass = orbEl.querySelector("span")!;
      return {
        afterContent: after.content,
        afterWidth: parseFloat(after.width),
        transitions: [
          after,
          ...Array.from(orbEl.querySelectorAll("svg *"), (el) => getComputedStyle(el)),
        ].map((style) => style.transitionProperty),
        reflection: getComputedStyle(glass, "::before").backgroundImage,
        pointerEvents: getComputedStyle(glass).pointerEvents,
      };
    });
    expect(orbPseudo.afterContent, "Hue Orb ::after bead pseudo-element missing").not.toBe("none");
    expect(
      orbPseudo.afterWidth,
      "Hue Orb ::after bead width should be >= 14px",
    ).toBeGreaterThanOrEqual(14);
    expect(orbPseudo.reflection).toContain("radial-gradient(");
    expect(orbPseudo.pointerEvents).toBe("none");
    expect(orbPseudo.transitions.join(",")).not.toMatch(/stroke|box-shadow/);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect
      .poll(() => wheel.evaluate((el) => getComputedStyle(el, "::after").transitionDuration))
      .toBe("0s");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect(wheel.locator("canvas")).toBeVisible();

    // 1-click HEX copy + REAL independent paste round-trip (Chromium clipboard permissions) + WCAG milestone badge
    const hexBtn = page.locator("button[data-hex]").first();
    const expectedHex = (await hexBtn.getAttribute("data-hex")) ?? "";
    expect(expectedHex).toMatch(/^#[0-9a-f]{6}$/i);
    if (browserName === "chromium") {
      await hexBtn.click();
      await expect(hexBtn).toHaveAttribute("data-copied", "true");
      const realClipboardText = await page.evaluate(() => navigator.clipboard.readText());
      expect(realClipboardText.toLowerCase()).toBe(expectedHex.toLowerCase());

      await page.evaluate(() => {
        const inp = document.createElement("input");
        inp.id = "e2e-paste-probe";
        inp.style.position = "fixed";
        inp.style.top = "4px";
        inp.style.left = "4px";
        inp.style.zIndex = "9999";
        document.body.appendChild(inp);
        inp.focus();
      });
      await page.keyboard.press("ControlOrMeta+V");
      const pasted = page.locator("#e2e-paste-probe");
      await expect(pasted).toHaveValue(new RegExp(`^${expectedHex}$`, "i"));
      await pasted.evaluate((input) => input.remove());
    }

    await expect(page.locator("[data-wcag][data-wcag-ratio]").first()).toBeVisible();

    // Keyboard shortcuts: number keys 1..6 do not switch candidates; Space shuffles without scrolling
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    const hexBeforeDigits = await hexBtn.getAttribute("data-hex");
    await page.keyboard.press("3");
    await page.keyboard.press("2");
    await page.keyboard.press("1");
    await expect(page.locator('[aria-label="Color composer"]').first()).toContainText("1 of 6");
    expect(await hexBtn.getAttribute("data-hex")).toBe(hexBeforeDigits);

    const palette = () => page.evaluate(() => localStorage.getItem("huefy:theme:v1"));
    await expect.poll(palette).not.toBeNull();
    const beforeShuffle = await palette();
    await page.keyboard.press("Space");
    await expect.poll(palette).not.toBe(beforeShuffle);
    expect(await page.evaluate(() => window.scrollY), "Space shortcut must not scroll page").toBe(
      0,
    );

    // Pure White (#FFFFFF) Light toggle
    await page
      .getByRole("button", { name: /^Light$/ })
      .first()
      .click();
    const lightRoot = page.locator("[data-theme='light']").first();
    await expect(lightRoot).toBeVisible();
    const readLightBgCheck = () =>
      lightRoot.evaluate((el) => {
        const style = getComputedStyle(el);
        const monaco = document.querySelector(".monaco-editor");
        // Minification may shorten #ffffff to #fff. Compare the browser's
        // parsed color, so a missing token, transparency or near-white fails.
        const tokenColor = (name: string) => {
          const probe = document.createElement("span");
          probe.style.backgroundColor = style.getPropertyValue(name);
          return probe.style.backgroundColor;
        };
        return {
          computedBg: style.backgroundColor,
          monacoBg: monaco ? getComputedStyle(monaco).backgroundColor : null,
          pageBgToken: tokenColor("--cb-page-bg"),
          stageBgToken: tokenColor("--cb-stage-bg"),
          cardBgToken: tokenColor("--cb-card-bg"),
        };
      });
    await expect
      .poll(async () => (await readLightBgCheck()).monacoBg, {
        message: "Light Studio Monaco editor must be Pure White #FFFFFF",
        timeout: 10_000,
      })
      .toBe("rgb(255, 255, 255)");
    const lightBgCheck = await readLightBgCheck();
    expect(lightBgCheck.computedBg, "Light Studio canvas must be Pure White #FFFFFF").toBe(
      "rgb(255, 255, 255)",
    );
    expect(lightBgCheck.monacoBg, "Light Studio Monaco editor must be Pure White #FFFFFF").toBe(
      "rgb(255, 255, 255)",
    );
    expect(lightBgCheck.pageBgToken).toBe("rgb(255, 255, 255)");
    expect(lightBgCheck.stageBgToken).toBe("rgb(255, 255, 255)");
    expect(lightBgCheck.cardBgToken).toBe("rgb(255, 255, 255)");

    const lightLayout = await collectLayoutAndDockTelemetry(page);
    expect(lightLayout.horizontalOverflowPx).toBe(0);
    expect(lightLayout.clippedDockChildren).toHaveLength(0);

    // Return to Dark and inspect Fine-tune, Tools, Export sheets (desktop dock tabs)
    await page
      .getByRole("button", { name: /^Dark$/ })
      .first()
      .click();
    await expect(page.locator("[data-theme='dark']").first()).toBeVisible();

    if (test.info().project.name === "chromium-desktop") {
      await page
        .getByRole("button", { name: /^Fine-tune$/ })
        .first()
        .click();
      for (const label of [
        "Background",
        "Text color",
        "Selection",
        "Active line",
        "Keyword",
        "String",
      ]) {
        await expect(page.getByRole("button", { name: label, exact: true }).first()).toBeVisible();
      }

      // Shortcuts must be ignored while focused inside Fine-tune input
      const hexBeforeInputSpace = await hexBtn.getAttribute("data-hex");
      const bgInput = page.getByRole("textbox", { name: "Background HEX value" }).first();
      await bgInput.focus();
      await page.keyboard.press("Space");
      expect(await hexBtn.getAttribute("data-hex")).toBe(hexBeforeInputSpace);

      await page
        .getByRole("button", { name: /^Tools$/ })
        .first()
        .click();
      await expect(page.getByText(/Contrast Auto-Fix/i)).toBeVisible();
      await expect(page.getByText(/Colorblind Preview/i)).toBeVisible();

      await page
        .getByRole("button", { name: /^Export$/ })
        .first()
        .click();
      await expect(
        page.getByRole("button", { name: /Download VS Code theme\.json/i }).first(),
      ).toBeVisible();
      await expect(page.getByRole("combobox", { name: "Export format" })).not.toHaveCSS(
        "background-image",
        "none",
      );
    }

    const finalLayout = await collectLayoutAndDockTelemetry(page);
    expect(finalLayout.horizontalOverflowPx).toBe(0);
    expect(finalLayout.clippedDockChildren).toHaveLength(0);
  });

  test("Extension Studio installed theme picker and 680px split pane render cleanly @desktop-only", async ({
    browser,
    baseURL,
  }) => {
    const url = baseURL ?? "http://127.0.0.1:4174";
    const extCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
    });
    await extCtx.addInitScript(createMockVsCodeExtensionInitScript());
    await extCtx.addInitScript(() => {
      window.__huefyMockInstalledThemeOptions = { failNext: true, hold: true };
    });
    const extPage = await extCtx.newPage();

    try {
      await extPage.goto(`${url}/`, { waitUntil: "networkidle" });
      await extPage
        .locator('[data-route="extension-studio"]')
        .waitFor({ state: "visible", timeout: 15_000 });

      const countThemeReads = () =>
        extPage.evaluate(() => {
          const mock = window as Window & { __huefyMockVsCodeMessages?: Array<{ type: string }> };
          return (
            mock.__huefyMockVsCodeMessages?.filter(
              (message) => message.type === "list-installed-themes",
            ).length ?? 0
          );
        });
      await expect(extPage.getByRole("slider", { name: "Color composer" })).toBeVisible();
      expect(await countThemeReads()).toBe(0);

      const source = extPage.getByTestId("ext-source-trigger");
      await source.click();
      const picker = extPage.getByTestId("ext-theme-picker");
      await expect(picker.getByRole("status")).toContainText("Finding installed themes");
      await extPage.evaluate(() => window.__huefyMockInstalledThemeOptions?.release?.());
      await expect(picker.getByRole("status")).toContainText("Couldn't load installed themes");
      const retry = picker.getByRole("button", { name: "Retry", exact: true });
      await retry.click();
      await expect(picker.getByRole("status")).toContainText("Finding installed themes");
      await extPage.keyboard.press("Escape");
      await expect(picker).toBeHidden();
      await source.click();
      await expect(picker.getByRole("status")).toContainText("Finding installed themes");
      await extPage.evaluate(() => window.__huefyMockInstalledThemeOptions?.release?.());
      const draculaOption = extPage.getByRole("option", { name: /Dracula Official/i });
      await draculaOption.waitFor({ state: "visible", timeout: 10_000 });
      expect(await countThemeReads()).toBe(2); // first attempt + explicit Retry, never one per reopen
      await extPage.keyboard.press("Escape");
      await source.click();
      await expect(draculaOption).toBeVisible();
      expect(await countThemeReads()).toBe(2);
      await draculaOption.hover();
      await expect(picker.locator('[style*="--pv-bg"]')).toHaveCSS("--pv-bg", /#282a36/i);

      // Existing host notifications still refresh the live list without polling on reopen.
      await extPage.evaluate(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            data: {
              type: "installed-themes",
              syncSeq: 1,
              activeThemeLabel: "QA New Theme",
              themes: [
                {
                  id: "huefy.qa::New Theme",
                  label: "QA New Theme",
                  extensionId: "huefy.qa",
                  isActive: true,
                },
              ],
            },
          }),
        );
      });
      await expect(extPage.getByRole("option", { name: /QA New Theme/ })).toBeVisible();
      await expect(draculaOption).toHaveCount(0);
      expect(await countThemeReads()).toBe(2);

      // A failed live refresh leaves usable cached choices, with clear status and Retry.
      await extPage.evaluate(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            data: {
              type: "installed-themes",
              syncSeq: 2,
              themes: [],
              error: "fixture refresh failed",
            },
          }),
        );
      });
      await expect(picker.getByRole("status")).toHaveText(
        "Couldn't refresh. Showing the previous list.",
      );
      await expect(extPage.getByRole("option", { name: /QA New Theme/ })).toBeVisible();
      await expect(picker.getByRole("button", { name: "Retry", exact: true })).toBeEnabled();

      // Resize to 680px split-pane and verify clean narrow dock
      await extPage.keyboard.press("Escape");
      await extPage.setViewportSize({ width: 680, height: 860 });
      await expect(picker).toBeHidden();
      await expect
        .poll(() => collectLayoutAndDockTelemetry(extPage))
        .toMatchObject({
          viewport: { width: 680 },
          horizontalOverflowPx: 0,
          clippedDockChildren: [],
        });

      const orphanedRolesHeader = await extPage.evaluate(() =>
        Array.from(document.querySelectorAll("*")).some((el) => {
          const txt = el.textContent?.replace(/\s+/g, " ").trim() ?? "";
          if (!/^ROLES\s*14$/i.test(txt)) return false;
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return style.display !== "none" && style.visibility !== "hidden" && rect.height > 0;
        }),
      );
      expect(orphanedRolesHeader, "Orphaned ROLES 14 header leaked into 680px split pane").toBe(
        false,
      );
    } finally {
      await extCtx.close();
    }
  });
});
