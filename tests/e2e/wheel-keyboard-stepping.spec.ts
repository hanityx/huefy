import { expect, test, type Locator, type Page } from "@playwright/test";
import { oklch, rgb, wcagContrast } from "culori";
import { createMockVsCodeExtensionInitScript } from "../../scripts/qa/qa-helpers.mjs";

const parseReadout = async (scope: Locator) => {
  const slider = scope.getByRole("slider", { name: "Color composer" });
  const valueText = (await slider.getAttribute("aria-valuetext")) ?? "";
  const match = valueText.match(/Hue (\d+), depth (\d+)/);
  if (!match) throw new Error(`Unexpected aria-valuetext: ${valueText}`);
  const hueText = await scope.locator("small:text-is('H') + em").textContent();
  const chromaText = await scope.locator("small:text-is('C') + em").textContent();
  const hex = await scope.locator("button[data-hex]").getAttribute("data-hex");
  return {
    ariaHue: Number(match[1]),
    depth: Number(match[2]),
    valuenow: Number(await slider.getAttribute("aria-valuenow")),
    displayHue: Number((hueText ?? "").replace("°", "")),
    chroma: Number(chromaText ?? "0"),
    hex: hex ?? "",
  };
};

const wrapHue = (hue: number) => ((hue % 360) + 360) % 360;

async function openStudio(page: Page, studio: "Web" | "Extension") {
  await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "en"));
  if (studio === "Extension") await page.addInitScript(createMockVsCodeExtensionInitScript());
  await page.goto(studio === "Web" ? "/studio" : "/");
  return page.locator(studio === "Web" ? "body" : '[data-route="extension-studio"]');
}

async function palette(scope: Locator): Promise<Record<string, string>> {
  const chips = scope.getByRole("button", { name: / color #[\da-f]{6}/i });
  const colors = await chips.evaluateAll((buttons) =>
    Object.fromEntries(
      buttons.map((button) => {
        const [, role, hex] = button
          .getAttribute("aria-label")!
          .match(/^(.+) color (#[\da-f]{6})/i)!;
        return [role, hex];
      }),
    ),
  );
  expect(Object.keys(colors)).toHaveLength(14);
  return colors;
}

async function dragWheel(slider: Locator, endX: number) {
  const page = slider.page();
  const box = await slider.boundingBox();
  if (!box) throw new Error("Missing wheel bounding box");
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * endX, box.y + box.height * 0.65, { steps: 6 });
  await page.mouse.up();
}

async function checkWheelEdits(scope: Locator, role: string) {
  const page = scope.page();
  const slider = scope.getByRole("slider", { name: "Color composer" });
  const lock = scope.getByTestId("composer-active-lock");

  const original = await palette(scope);
  await lock.click();
  const locked = await parseReadout(scope);
  expect(locked.hex).toBe(original[role]);
  await slider.focus();
  for (const key of ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Shift+ArrowRight"]) {
    await page.keyboard.press(key);
    expect(await parseReadout(scope)).toEqual(locked);
    expect(await palette(scope)).toEqual(original);
  }
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: `${role} is locked. Unlock it to adjust it with the wheel.` })
      .first(),
  ).toBeAttached();

  await dragWheel(slider, 0.8);
  expect((await parseReadout(scope)).hex).toBe(locked.hex);
  expect.soft(await palette(scope), "Locked drag").toEqual(original);

  await lock.click();
  const unlocked = await palette(scope);
  await slider.press("ArrowRight");
  const stepped = await parseReadout(scope);
  expect(stepped.displayHue).toBe(wrapHue(locked.displayHue + 5));
  expect(stepped.hex).not.toBe(locked.hex);
  expect(await palette(scope)).toEqual({ ...unlocked, [role]: stepped.hex });

  // A different endpoint catches accidental regeneration even if the locked drag already did it.
  await dragWheel(slider, 0.2);
  const edited = await parseReadout(scope);
  expect(edited.hex).not.toBe(stepped.hex);
  expect(await palette(scope), "Unlocked drag").toEqual({ ...unlocked, [role]: edited.hex });
}

async function checkSliders(scope: Locator, hex: string) {
  const color = oklch(hex)!;
  for (const [name, expected] of [
    ["Lightness", color.l],
    ["Chroma", color.c],
  ] as const) {
    const slider = scope.getByRole("slider", { name, exact: true });
    expect.soft(Number(await slider.inputValue()), `${hex} ${name}`).toBeCloseTo(expected, 2);
  }
}

async function fieldPixel(wheel: Locator, x: number, y: number) {
  return wheel.locator("canvas").evaluate(
    (canvas: HTMLCanvasElement, point) => {
      const pixel = canvas
        .getContext("2d")!
        .getImageData(
          Math.floor(point.x * canvas.width),
          Math.floor(point.y * canvas.height),
          1,
          1,
        );
      return Array.from(pixel.data.slice(0, 3));
    },
    { x, y },
  );
}

// Sample the composited screen, not just the canvas underneath the glass.
async function brightestChannelAt(page: Page, x: number, y: number) {
  const pixel = await page.screenshot({ clip: { x, y, width: 1, height: 1 }, scale: "css" });
  return page.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const context = document.createElement("canvas").getContext("2d")!;
    context.drawImage(image, 0, 0);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return Math.max(r, g, b);
  }, pixel.toString("base64"));
}

async function assertLockedBackgroundGovernsGeneration(
  scope: Locator,
  hex: string,
  mode: "Light" | "Dark",
  opposite: "Light" | "Dark",
) {
  const button = (name: string) => scope.getByRole("button", { name, exact: true });
  const background = scope.getByRole("button", { name: /^Background color / });
  const lock = scope.getByTestId("composer-active-lock");
  const field = scope.locator('[class*="composer-hex-row"] input');
  const wheel = scope.getByRole("slider", { name: "Color composer" });

  await background.click();
  await field.fill(hex);
  await field.press("Enter");
  await lock.click();
  await expect(button(mode)).toHaveAttribute("aria-pressed", "true");
  await expect(button(opposite)).toBeDisabled();
  await button("All").click();
  await wheel.press("ArrowRight");
  for (const next of [null, "Apply option 3", "Generate new candidate palettes"]) {
    if (next) await button(next).click();
    const colors = await palette(scope);
    expect(colors.Background).toBe(hex);
    expect(wcagContrast(hex, colors["Text color"])).toBeGreaterThanOrEqual(4.5);
  }
  await background.click();
  await lock.click();
  await expect(button(opposite)).toBeEnabled();
  await button("All").click();
}

test.describe("Color composer", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
  });

  for (const surface of ["Web", "Extension"] as const) {
    test(`${surface} Studio: locked light background governs generated colors`, async ({
      page,
    }) => {
      const scope = await openStudio(page, surface);
      await scope.getByRole("button", { name: "Expand composer" }).click();
      await assertLockedBackgroundGovernsGeneration(scope, "#F2F8E9", "Light", "Dark");
    });

    test(`${surface} Studio: locked dark background governs generated colors and full lock disables generation`, async ({
      page,
    }) => {
      const scope = await openStudio(page, surface);
      await scope.getByRole("button", { name: "Expand composer" }).click();
      await assertLockedBackgroundGovernsGeneration(scope, "#19253B", "Dark", "Light");

      const button = (name: string) => scope.getByRole("button", { name, exact: true });
      const background = scope.getByRole("button", { name: /^Background color / });
      const chips = scope.getByRole("button", { name: / color #[\da-f]{6}/i });
      for (const chip of await chips.all()) await chip.click({ modifiers: ["Alt"] });
      await expect(button("All")).toBeDisabled();
      await expect(button("All")).toHaveAttribute("aria-pressed", "false");
      await expect(button("Apply option 3")).toBeDisabled();
      await expect(button("Generate new candidate palettes")).toBeDisabled();
      await background.click({ modifiers: ["Alt"] });
      await expect(button("All")).toBeEnabled();
    });

    test(`${surface} Studio: picking clears only the local reflection`, async ({ page }) => {
      const scope = await openStudio(page, surface);
      await scope.getByRole("button", { name: "Expand composer" }).click();
      const wheel = scope.getByRole("slider", { name: "Color composer" });
      await scope.getByRole("button", { name: /^String color / }).click();
      const lightness = scope.getByRole("slider", { name: "Lightness", exact: true });
      await lightness.fill("0");
      await lightness.press("Tab");

      // Compare the reflection with the actual dark shade underneath it.
      await wheel.hover();
      const box = (await wheel.boundingBox())!;
      const x = Math.round(box.x + box.width * 0.294);
      const y = Math.round(box.y + box.height * 0.163);
      const reflection = () => brightestChannelAt(page, x, y);
      await expect.poll(reflection).toBeGreaterThan(150);
      if (await page.evaluate(() => matchMedia("(any-hover: hover)").matches)) {
        await page.mouse.move(x, y);
        const unlit = await fieldPixel(wheel, (x - box.x) / box.width, (y - box.y) / box.height);
        await expect
          .poll(async () => Math.abs((await reflection()) - Math.max(...unlit)))
          .toBeLessThan(5);
      }

      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.7);
      await expect.poll(reflection).toBeGreaterThan(150);
      await page.mouse.up();
      await page.mouse.move(1, 1);
      await wheel.press("ArrowLeft");
      await expect.poll(reflection).toBeGreaterThan(150);
    });

    test(`${surface} Studio: the rendered wheel matches the picked colors across lightness slices`, async ({
      page,
    }) => {
      const scope = await openStudio(page, surface);
      await scope.getByRole("button", { name: "Expand composer" }).click();
      const wheel = scope.getByRole("slider", { name: "Color composer" });
      const lightness = scope.getByRole("slider", { name: "Lightness", exact: true });
      await scope.getByRole("button", { name: /^String color / }).click();
      const original = await palette(scope);

      for (const level of [0.24, 0.55, 0.83, 1, 0]) {
        await lightness.fill(String(level));
        await lightness.press("Tab");
        for (const [x, y] of [
          [0.5, 0.5],
          [0.5, 0.12],
          [0.76, 0.62],
          [0.17, 0.53],
        ]) {
          const painted = await fieldPixel(wheel, x, y);
          const box = (await wheel.boundingBox())!;
          await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
          const colors = await palette(scope);
          const picked = rgb(colors.String)!;
          expect(colors).toEqual({ ...original, String: colors.String });
          const actual = oklch(colors.String)!;
          if ((level === 0 || level === 1) && (x !== 0.5 || y !== 0.5)) {
            expect(actual.c).toBeGreaterThan(0.02);
            expect(actual.l > 0.5).toBe(level === 1);
          } else {
            expect(actual.l).toBeCloseTo(level, 2);
          }
          expect(Number(await lightness.inputValue())).toBeCloseTo(actual.l, 2);
          // A pointer and a raster pixel can be half a pixel apart.
          for (const [i, channel] of [picked.r, picked.g, picked.b].entries()) {
            expect(Math.abs(painted[i] - Math.round(channel * 255))).toBeLessThanOrEqual(5);
          }
        }
      }
    });

    test(`${surface} Studio: a pure white background opens a usable wheel without recoloring on selection`, async ({
      page,
    }) => {
      const scope = await openStudio(page, surface);
      await scope.getByRole("button", { name: "Expand composer" }).click();
      const background = scope.getByRole("button", { name: /^Background color / });
      await background.click();
      if (surface === "Web") {
        await scope.getByRole("button", { name: "Light", exact: true }).first().click();
      } else {
        const hex = scope.getByRole("textbox", { name: "HEX · Background" });
        await hex.fill("#FFFFFF");
        await hex.press("Enter");
      }
      const wheel = scope.getByRole("slider", { name: "Color composer" });
      const original = await palette(scope);
      expect(original.Background).toBe("#FFFFFF");
      expect(await fieldPixel(wheel, 0.5, 0.5)).toEqual([255, 255, 255]);
      const blue = await fieldPixel(wheel, 0.1, 0.5);
      expect(blue[2] - blue[0]).toBeGreaterThan(30);
      const box = (await wheel.boundingBox())!;
      const move = (x: number) => page.mouse.move(box.x + box.width * x, box.y + box.height / 2);
      await move(0.1);
      await page.mouse.down();
      const tint = await palette(scope);
      expect(tint).toEqual({ ...original, Background: tint.Background });
      expect(rgb(tint.Background)!.b - rgb(tint.Background)!.r).toBeGreaterThan(0.1);
      await move(0.9);
      await move(0.1);
      await page.mouse.up();
      expect(await palette(scope)).toEqual(tint);
      await move(0.5);
      await page.mouse.down();
      await page.mouse.up();
      expect(await palette(scope)).toEqual(original);
      await wheel.press("ArrowUp");
      expect((await palette(scope)).Background).not.toBe("#FFFFFF");
      await wheel.press("ArrowDown");
      expect(await palette(scope)).toEqual(original);
    });

    test(`${surface} Studio: All harmonizes unlocked colors; selecting a role narrows the edit`, async ({
      page,
    }) => {
      const scope = await openStudio(page, surface);
      const all = scope.getByRole("button", { name: "All", exact: true });
      const wheel = scope.getByRole("slider", { name: "Color composer" });
      const keyword = scope.getByRole("button", { name: /^Keyword color / });
      await expect(all).toHaveAttribute("aria-pressed", "true");
      const start = await palette(scope);
      await dragWheel(wheel, 0.8);
      const generated = await palette(scope);
      for (const key of [
        "Keyword",
        "String",
        "Function",
        "Background",
        "Text color",
        "Selection",
        "Active line",
      ])
        expect(generated[key]).not.toBe(start[key]);
      if (surface === "Web") {
        await page.getByRole("button", { name: "Undo", exact: true }).click();
        expect(await palette(scope)).toEqual(start);
        await page.getByRole("button", { name: "Redo", exact: true }).click();
        expect(await palette(scope)).toEqual(generated);
      }
      await keyword.click();
      await expect(all).toHaveAttribute("aria-pressed", "false");
      expect(await palette(scope)).toEqual(generated);
      await dragWheel(wheel, 0.2);
      const single = await palette(scope);
      expect(single.Keyword).not.toBe(generated.Keyword);
      expect(single).toEqual({ ...generated, Keyword: single.Keyword });
      await keyword.click();
      await all.click();
      expect(await palette(scope)).toEqual(single);
      await wheel.press("ArrowRight");
      const stepped = await palette(scope);
      expect(stepped.Keyword).toBe(single.Keyword);
      expect(stepped.String).not.toBe(single.String);
      expect(stepped.Function).not.toBe(single.Function);
      await dragWheel(wheel, 0.7);
      const last = await palette(scope);
      expect(last.Keyword).toBe(single.Keyword);
      expect(last.String).not.toBe(stepped.String);
    });

    test(`${surface} Studio: All steers the visible background after a single-role edit`, async ({
      page,
    }) => {
      const scope = await openStudio(page, surface);
      await scope.getByRole("button", { name: "Expand composer" }).click();
      const wheel = scope.getByRole("slider", { name: "Color composer" });
      const background = scope.getByRole("button", { name: /^Background color / });
      const all = scope.getByRole("button", { name: "All", exact: true });
      const editor = scope
        .locator(
          surface === "Web"
            ? ".monaco-editor .lines-content.monaco-editor-background"
            : "#huefy-extension-preview",
        )
        .first();
      await expect(editor).toBeVisible();
      const checkBackground = async () => {
        const { Background } = await palette(scope);
        const { r, g, b } = rgb(Background)!;
        const channels = [r, g, b].map((c) => Math.round(c * 255));
        await expect(editor).toHaveCSS("background-color", `rgb(${channels.join(", ")})`);
        return Background;
      };

      for (const level of [0.18, 0.94]) {
        await background.click();
        const lightness = scope.getByRole("slider", { name: "Lightness", exact: true });
        await lightness.fill(String(level));
        await lightness.press("Tab");
        const custom = await checkBackground();
        await all.click();
        expect(await checkBackground()).toBe(custom);
        const box = (await wheel.boundingBox())!;
        const move = (x: number) => page.mouse.move(box.x + box.width * x, box.y + box.height / 2);
        await move(0.9);
        await page.mouse.down();
        await expect.poll(async () => (await palette(scope)).Background).not.toBe(custom);
        const east = await checkBackground();
        await move(0.1);
        await expect.poll(async () => (await palette(scope)).Background).not.toBe(east);
        const west = await checkBackground();
        await page.mouse.up();
        expect(await checkBackground()).toBe(west);
        for (const hex of [east, west]) expect(oklch(hex)!.l > 0.5).toBe(level > 0.5);
        expect(rgb(east)!.r).toBeGreaterThan(rgb(east)!.b);
        expect(rgb(west)!.b).toBeGreaterThan(rgb(west)!.r);
      }

      await background.click();
      await background.click();
      const locked = await checkBackground();
      await all.click();
      await dragWheel(wheel, 0.8);
      expect(await checkBackground()).toBe(locked);
    });

    test(`${surface} Studio: repeated slider keys advance past 8-bit rounding`, async ({
      page,
    }) => {
      const scope = await openStudio(page, surface);
      await scope.getByRole("button", { name: "Expand composer" }).click();
      const original = await palette(scope);
      const chroma = scope.getByRole("slider", { name: "Chroma", exact: true });
      const start = Number(await chroma.inputValue());
      for (const [name, initial, step] of [
        ["Chroma", start, 0.001],
        ["Chroma", 0, 0.001],
        ["Lightness", 0, 0.01],
      ] as const) {
        const slider = scope.getByRole("slider", { name, exact: true });
        if (!initial) await slider.press("Home");
        for (let i = 0; i < 12; i++) await slider.press("ArrowRight");
        const expected = initial + 12 * step;
        expect.soft(Number(await slider.inputValue())).toBeCloseTo(expected, 4);
        await slider.press("Tab");
        const colors = await palette(scope);
        const actual = oklch(colors.Keyword)!;
        expect.soft(name === "Chroma" ? actual.c : actual.l).toBeCloseTo(expected, 2);
        expect(colors).toEqual({ ...original, Keyword: colors.Keyword });
        await checkSliders(scope, colors.Keyword);
      }
    });

    for (const [axis, role, value] of [
      ["Lightness", "Keyword", 0.7],
      ["Chroma", "Error", 0.095],
    ] as const) {
      test(`${surface} Studio: ${axis} edits only ${role}'s selected channel @check-${surface.toLowerCase()}-${axis.toLowerCase()}`, async ({
        page,
      }) => {
        const scope = await openStudio(page, surface);
        await scope.getByRole("button", { name: "Expand composer" }).click();
        const original = await palette(scope);
        if (role !== "Keyword") await scope.getByRole("button", { name: /^Error color #/ }).click();
        const field = scope.getByRole("textbox", { name: `HEX · ${role}` });
        await expect(field).toHaveValue(original[role]);
        await checkSliders(scope, original[role]);

        // In gamut at both targets; #6099B0 is OKLCH(0.65235 0.06884 225.63).
        await field.fill("#6099B0");
        await field.press("Enter");
        await expect(field).toHaveValue("#6099B0");
        await checkSliders(scope, "#6099B0");

        const slider = scope.getByRole("slider", { name: axis, exact: true });
        await slider.focus();
        await slider.fill(String(value));
        await slider.press("Tab");
        const hex = await field.inputValue();
        const actual = oklch(hex)!;
        const l = axis === "Lightness" ? value : 0.65235;
        const c = axis === "Chroma" ? value : 0.06884;
        expect.soft(Math.abs(actual.l - l), `${hex} lightness vs ${l}`).toBeLessThan(0.002);
        expect.soft(Math.abs(actual.c - c), `${hex} chroma vs ${c}`).toBeLessThan(0.002);
        expect.soft(Math.abs(actual.h! - 225.63), `${hex} hue drift`).toBeLessThan(1);
        expect(await palette(scope)).toEqual({ ...original, [role]: hex });
        await checkSliders(scope, hex);
      });
    }
  }

  for (const surface of ["Web", "Extension"] as const) {
    test(`${surface} Studio: hue steps, chroma, pointer edits and locks stay on one role`, async ({
      page,
    }) => {
      const scope = await openStudio(page, surface);
      const wheel = scope.getByRole("slider", { name: "Color composer" });
      await expect(wheel).toBeVisible();
      await scope.getByRole("button", { name: /^Keyword color / }).click();
      const start = await parseReadout(scope);
      const original = await palette(scope);
      if (surface === "Web") expect(start.displayHue).toBe(183);
      expect(start.ariaHue).toBe(start.displayHue);
      expect(start.valuenow).toBe(start.displayHue);

      // Check every detent, including the reverse path across the starting hue.
      const steps: [string, number][] = [
        ["ArrowRight", 5],
        ["ArrowRight", 10],
        ["ArrowLeft", 5],
      ];
      if (surface === "Web") {
        steps.push(
          ["ArrowLeft", 0],
          ["Shift+ArrowRight", 15],
          ["Shift+ArrowLeft", 0],
          ["Shift+ArrowLeft", -15],
        );
      } else {
        steps.push(["Shift+ArrowRight", 20], ["Shift+ArrowLeft", 5]);
      }
      let current = start;
      for (const [key, offset] of steps) {
        await wheel.press(key);
        current = await parseReadout(scope);
        const hue = wrapHue(start.displayHue + offset);
        expect(current.displayHue).toBe(hue);
        expect(current.ariaHue).toBe(hue);
        expect(current.valuenow).toBe(hue);
        if (offset !== 0) expect(current.hex).not.toBe(start.hex);
        expect(await palette(scope)).toEqual({ ...original, Keyword: current.hex });
      }

      const keys =
        surface === "Web"
          ? ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown"]
          : ["ArrowDown", "ArrowUp"];
      for (const key of keys) {
        await wheel.press(key);
        const next = await parseReadout(scope);
        const direction = key === "ArrowUp" ? 1 : -1;
        expect(next.displayHue).toBe(current.displayHue);
        expect((next.chroma - current.chroma) * direction).toBeGreaterThanOrEqual(0);
        const depthChange = (current.depth - next.depth) * direction;
        if (surface === "Web") expect(depthChange).toBeGreaterThan(0);
        else expect(depthChange).toBeGreaterThanOrEqual(0);
        current = next;
      }
      if (surface === "Web") {
        await scope.getByRole("button", { name: /^String color #/ }).click();
        const string = await parseReadout(scope);
        await wheel.press("ArrowRight");
        expect((await parseReadout(scope)).displayHue).toBe(wrapHue(string.displayHue + 5));
      }
      await checkWheelEdits(scope, surface === "Web" ? "String" : "Keyword");
    });
  }
});
