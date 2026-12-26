import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";

const overrides = {
  background: "#121418",
  foreground: "#dde1e7",
  selection: "#262a31",
  activeLine: "#181b20",
  keyword: "#81c1e6",
  function: "#86d2c5",
  string: "#e0b3dc",
  number: "#a5c2f5",
  comment: "#8b979f",
  type: "#9d3e9f",
  variable: "#d3e0e8",
  operator: "#98afbc",
  property: "#b0ceee",
  error: "#fe7780",
};

const recipe = {
  schema: 1,
  name: "Remix regression fixture",
  hue: 235,
  appearance: "dark",
  mood: "safe",
  seed: 2562042279,
  overrides,
};

const basePicker = (page: Page) =>
  page.getByRole("button", { name: "Choose base or sample theme", exact: true });

async function assertReplay(page: Page, expected: typeof recipe, filename: string) {
  // Both actions live in the desktop toolbar. Mobile sharing is exercised below.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(basePicker(page)).toContainText(expected.name);
  const applyLink = page.getByRole("link", { name: "Apply in VS Code" });
  await expect
    .poll(() => applyRecipe(applyLink))
    .toMatchObject({
      seed: expected.seed,
      overrides: expected.overrides,
    });
  const transfer = await applyRecipe(applyLink);

  await page.getByRole("button", { name: "Export", exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /Download VS Code theme\.json/ }).click(),
  ]);
  const downloadPath = await download.path();
  if (!downloadPath) throw new Error("VS Code theme download did not produce a file");
  const theme = JSON.parse(await readFile(downloadPath, "utf8"));
  expect(theme.colors["editor.background"].toLowerCase()).toBe(expected.overrides.background);
  const keyword = theme.tokenColors.find((rule: { scope?: string[] }) =>
    rule.scope?.includes("keyword"),
  );
  expect(keyword?.settings.foreground.toLowerCase()).toBe(expected.overrides.keyword);
  expect({
    applyName: transfer.name,
    exportedName: theme.name,
    filename: download.suggestedFilename(),
  }).toEqual({ applyName: expected.name, exportedName: expected.name, filename });
}

test("Studio uses shared recipe colors for both Apply and the downloaded theme", async ({
  page,
}) => {
  await page.goto(recipePath());
  await assertReplay(page, recipe, "remix-regression-fixture-color-theme.json");
});

test("a new Remix replaces the previous sample name and colors in Apply and export @check-export", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  await basePicker(page).click();
  await page.getByRole("button", { name: /^Nord Blue-gray/ }).click();
  await expect(basePicker(page)).toContainText("Nord");
  const applyLink = page.getByRole("link", { name: "Apply in VS Code" });
  await expect.poll(async () => (await applyRecipe(applyLink)).name).toBe("Nord");
  const next = {
    ...recipe,
    name: "Midnight Ember",
    overrides: { ...overrides, background: "#240d18", keyword: "#ffb977" },
  };
  await page.goto(recipePath(next.overrides, next.name));
  await assertReplay(page, next, "midnight-ember-color-theme.json");
});

test("Feed card Remix preserves the encoded palette in Studio and export @local-feed", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/feed_ranked", async (route) => {
    await route.fulfill({
      status: 503,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "POST, OPTIONS",
      },
      json: [],
    });
  });
  await page.goto("/themes");
  const remix = page.getByRole("link", { name: "Open in Studio: Slate Studio" });
  const href = await remix.getAttribute("href");
  if (!href) throw new Error("Slate Studio catalog Remix link has no href");
  const raw = new URL(href, page.url()).searchParams.get("recipe");
  if (!raw) throw new Error("Slate Studio catalog Remix link has no recipe");
  const expected = JSON.parse(Buffer.from(raw, "base64").toString("utf8"));
  expect(expected.overrides.keyword).toBe("#81c1e6");
  await remix.focus();
  await page.keyboard.press("Enter");
  expect(expected.name).toBe("Slate Studio");
  await assertReplay(page, expected, "slate-studio-color-theme.json");
});

async function applyRecipe(link: Locator) {
  const href = await link.getAttribute("href");
  const raw = href && new URL(href).searchParams.get("r");
  if (!raw) throw new Error("Expected a serialized Apply recipe");
  return JSON.parse(Buffer.from(raw, "base64").toString("utf8")) as typeof recipe;
}

async function currentPalette(page: Page) {
  const link = page.getByRole("link", { name: "Apply in VS Code", includeHidden: true }).first();
  return (await applyRecipe(link)).overrides;
}

function recipePath(colors: Partial<typeof overrides> = overrides, name = recipe.name) {
  const raw = Buffer.from(JSON.stringify({ ...recipe, name, overrides: colors })).toString(
    "base64",
  );
  return `/studio?recipe=${encodeURIComponent(raw)}`;
}

test("an import after Remix keeps its own Original and one edited color across reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const parentId = "d0090020-4e7f-4f7b-a5bc-491d46012054";
  const encoded = Buffer.from(JSON.stringify({ ...recipe, id: parentId })).toString("base64");
  await page.goto(`/studio?recipe=${encodeURIComponent(encoded)}&locks=keyword&v=studio`);
  await expect.poll(() => currentPalette(page)).toEqual(overrides);
  const lock = page.getByRole("button", { name: /^Keyword color / });
  await expect(lock).toHaveAttribute("aria-pressed", "true");
  const link = page.getByRole("link", { name: /^Apply (Huefy palette )?in VS Code$/ });
  expect(await applyRecipe(link)).toMatchObject({ parentId });
  await basePicker(page).click();
  const source = {
    name: "Winter Ink",
    colors: { "editor.background": "#182022", "editor.foreground": "#bcc4dd" },
    tokenColors: [{ scope: "keyword", settings: { foreground: "#66dd88" } }],
  };
  await page.getByLabel("Drop or choose a theme JSON or JSONC file").setInputFiles({
    name: "winter-ink.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(source)),
  });
  await expect(basePicker(page)).toContainText(source.name);
  await page.keyboard.press("Escape");
  const keyword = page.locator(".view-line").getByText("import", { exact: true }).first();
  await expect(keyword).toHaveCSS("color", "rgb(102, 221, 136)");
  await expect(lock).toHaveAttribute("aria-pressed", "false");
  expect(await applyRecipe(link)).toMatchObject({ parentId: null });
  expect(new URL(page.url()).searchParams.get("v")).toBe("studio");
  const palette = async () => (await applyRecipe(link)).overrides;
  const imported = await palette();
  await keyword.click();
  const field = page.getByRole("textbox", { name: "HEX · Keyword", exact: true });
  await field.fill("#ff8800");
  await field.press("Enter");

  const background = page.locator(".monaco-editor .monaco-editor-background").first();
  const edited = page.getByRole("button", { name: /^Edited\b/ });
  const compare = async () => {
    await expect.poll(palette).toEqual({ ...imported, keyword: "#ff8800" });
    await expect(keyword).toHaveCSS("color", "rgb(255, 136, 0)");
    await expect(background).toHaveCSS("background-color", "rgb(24, 32, 34)");
    await page.getByRole("button", { name: "Original", exact: true }).click();
    // The background should match both views. Wait for Monaco to leave Edited first.
    await expect(keyword).not.toHaveCSS("color", "rgb(255, 136, 0)");
    await Promise.all([
      expect.soft(basePicker(page)).toContainText(source.name),
      expect.soft(edited).toHaveAccessibleName("Edited 1"),
      expect.soft(keyword).toHaveCSS("color", "rgb(102, 221, 136)"),
      expect.soft(background).toHaveCSS("background-color", "rgb(24, 32, 34)"),
    ]);
    await edited.click();
    await expect(keyword).toHaveCSS("color", "rgb(255, 136, 0)");
    await expect(background).toHaveCSS("background-color", "rgb(24, 32, 34)");
  };
  await compare();
  await page.reload();
  await compare();
});

async function stubClipboard(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        write: async () => {},
        writeText: async (text: string) => {
          document.documentElement.dataset.copied = text;
        },
      },
    });
  });
}

async function copiedLink(page: Page) {
  await expect(page.locator("html")).toHaveAttribute("data-copied", /recipe=/);
  const copied = await page.locator("html").getAttribute("data-copied");
  if (!copied) throw new Error("No recipe was copied");
  return new URL(copied);
}

test("full palette remixes stay editable, keeping only intentional locks across share and reload", async ({
  page,
}) => {
  await stubClipboard(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(recipePath());
  await expect.poll(() => currentPalette(page)).toEqual(overrides);
  const orb = page.getByRole("slider", { name: "Color composer" }).first();
  const keyword = page.getByRole("button", { name: /^Keyword color / }).first();
  const stringChip = page.getByRole("button", { name: /^String color / }).first();
  await keyword.click({ modifiers: ["Alt"] });
  await keyword.click();
  // Stepping the wheel while the active role is locked keeps it untouched.
  await orb.press("ArrowRight");
  expect(await currentPalette(page)).toEqual(overrides);
  // Selecting an unlocked role lets keyboard wheel steps edit it while Keyword stays locked.
  await stringChip.click();
  await orb.press("ArrowRight");
  await expect.poll(async () => (await currentPalette(page)).string).not.toBe(overrides.string);
  const edited = await currentPalette(page);
  expect(edited.keyword).toBe(overrides.keyword);
  await page.reload();
  await expect.poll(() => currentPalette(page)).toEqual(edited);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Copy link" }).click();
  const link = await copiedLink(page);
  expect(link.searchParams.get("locks")).toBe("keyword");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(link.href);
  await expect.poll(() => currentPalette(page)).toEqual(edited);
  await expect(keyword).toHaveAttribute("data-locked", "true");
  // Whole-palette regeneration still updates unlocked roles while keeping Keyword locked.
  await page.getByRole("button", { name: "Generate new candidate palettes" }).first().click();
  await expect.poll(async () => (await currentPalette(page)).string).not.toBe(edited.string);
  expect((await currentPalette(page)).keyword).toBe(overrides.keyword);
});

test("a legacy draft lock stays with its draft, not a new Remix", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((palette) => {
    if (localStorage.getItem("huefy:theme:v1")) return;
    const { background, foreground, selection, activeLine, ...colors } = palette;
    const tokens = Object.fromEntries(
      Object.entries(colors).map(([key, color]) => [key, { color }]),
    );
    localStorage.setItem(
      "huefy:theme:v1",
      JSON.stringify({
        ui: { background, foreground, selection, activeLine },
        tokens: { ...tokens, keyword: { color: "#fe0041", locked: true } },
      }),
    );
  }, overrides);
  await page.goto(recipePath());
  await expect.poll(() => currentPalette(page)).toEqual(overrides);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => (await currentPalette(page)).keyword).toBe("#fe0041");
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  const chip = page.getByRole("button", { name: /^String color / }).first();
  await chip.click({ modifiers: ["Alt"] });
  await page.reload();
  await expect(chip).toHaveAttribute("data-locked", "true");
  await expect.poll(() => currentPalette(page)).toEqual(overrides);
});

test("reloading an undone Remix keeps the old draft's token lock @check-reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    if (localStorage.getItem("huefy:theme:v1")) return;
    localStorage.setItem(
      "huefy:theme:v1",
      JSON.stringify({ tokens: { keyword: { color: "#fe0041", locked: true } } }),
    );
  });
  const saved = () =>
    page.evaluate(() => {
      const draft = JSON.parse(localStorage.getItem("huefy:theme:v1")!);
      return {
        color: draft.tokens.keyword.color,
        lockedRoles: draft.meta.lockedRoles ?? [],
      };
    });
  await page.goto(recipePath());
  await expect.poll(saved).toEqual({ color: overrides.keyword, lockedRoles: [] });
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await undo.click();
  await expect.poll(saved).toEqual({ color: "#fe0041", lockedRoles: ["keyword"] });
  await page.reload();
  await expect.poll(async () => (await currentPalette(page)).keyword).toBe("#fe0041");
  await expect(undo).toBeDisabled();
  expect(await saved()).toEqual({ color: "#fe0041", lockedRoles: ["keyword"] });
});

test("a sparse legacy override remains locked while other roles regenerate", async ({ page }) => {
  await page.goto(recipePath({ keyword: "#123456" }));
  await expect.poll(async () => (await currentPalette(page)).keyword).toBe("#123456");
  const before = await currentPalette(page);
  // Keyboard wheel stepping on locked Keyword leaves it locked.
  await page.getByRole("slider", { name: "Color composer" }).first().press("ArrowRight");
  expect((await currentPalette(page)).keyword).toBe("#123456");
  // Regenerating the palette updates unlocked roles while preserving the legacy lock.
  await page.getByRole("button", { name: "Generate new candidate palettes" }).first().click();
  await expect.poll(async () => (await currentPalette(page)).string).not.toBe(before.string);
  expect((await currentPalette(page)).keyword).toBe("#123456");
});

test("mobile Copy link shares the current edit instead of the original Remix URL", async ({
  page,
}) => {
  await stubClipboard(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(recipePath());
  await expect.poll(() => currentPalette(page)).toEqual(overrides);
  await page.getByRole("button", { name: "Flip pair" }).click();
  await expect
    .poll(async () => (await currentPalette(page)).background)
    .not.toBe(overrides.background);
  const edited = await currentPalette(page);
  await page.getByRole("button", { name: "Copy link" }).click();
  const link = await copiedLink(page);
  await expect(page.getByRole("button", { name: "Recipe link copied" })).toBeVisible();
  await expect(page.getByText("Recipe link copied", { exact: true })).toHaveCount(1);
  await page.goto(link.href);
  await expect.poll(() => currentPalette(page)).toEqual(edited);
});

test("mobile clipboard denial shows one failure, then permits a fresh attempt", async ({
  page,
}) => {
  await stubClipboard(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(recipePath());
  await expect.poll(() => currentPalette(page)).toEqual(overrides);
  await page.evaluate(() => {
    const write = navigator.clipboard.writeText;
    navigator.clipboard.writeText = async () => {
      navigator.clipboard.writeText = write;
      throw new Error("Clipboard not available");
    };
    Object.defineProperty(document, "execCommand", { configurable: true, value: () => false });
  });
  await page.getByRole("button", { name: "Copy link" }).click();
  const failed = page.getByRole("button", { name: "Copy failed" });
  await expect(failed).toBeVisible();
  await expect(page.getByText("Copy failed", { exact: true })).toHaveCount(1);
  await expect(page.getByText("Recipe link copied", { exact: true })).toHaveCount(0);
  await failed.click();
  await expect(page.getByRole("button", { name: "Recipe link copied" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy link" })).toBeVisible();
});

test("the first interactive Remix frame copies the incoming palette, not the prior draft", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubClipboard(page);
  await page.addInitScript(() => {
    const replace = history.replaceState.bind(history);
    history.replaceState = (state, ...args) => {
      const recipe = state?.huefyRemix?.recipe;
      if (recipe && !sessionStorage.getItem("firstRemix")) {
        sessionStorage.setItem("firstRemix", recipe);
      }
      replace(state, ...args);
    };
    localStorage.setItem(
      "huefy:theme:v1",
      JSON.stringify({
        name: "Earlier local palette",
        tokens: { keyword: { color: "#fe0041" } },
      }),
    );
    const firstFrame = () => {
      const action = [...document.querySelectorAll("button")].find(
        (button) =>
          button.textContent?.trim() === "Copy link" &&
          !button.disabled &&
          button.getBoundingClientRect().height > 0,
      );
      if (!action) {
        requestAnimationFrame(firstFrame);
        return;
      }
      action.click();
    };
    requestAnimationFrame(firstFrame);
  });
  await page.goto(recipePath() + "&locks=keyword#preview");
  const link = await copiedLink(page);
  const first = await page.evaluate(() => sessionStorage.getItem("firstRemix"));
  expect(JSON.parse(Buffer.from(first!, "base64").toString("utf8")).overrides).toEqual(overrides);
  const raw = link.searchParams.get("recipe");
  expect(raw).toBeTruthy();
  expect(JSON.parse(Buffer.from(raw!, "base64").toString("utf8")).overrides).toEqual(overrides);
  expect(link.searchParams.get("locks")).toBe("keyword");
  await expect(page).toHaveURL(/&locks=keyword#preview$/);
});

const savedDraft = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("huefy:theme:v1") ?? "null"));

const expectKeyword = async (page: Page, hex: string) => {
  await expect.poll(async () => (await currentPalette(page)).keyword).toBe(hex);
  await expect.poll(() => savedDraft(page)).toMatchObject({ tokens: { keyword: { color: hex } } });
};

async function setKeywordHex(page: Page, hex: string) {
  const normalized = hex.toLowerCase();
  const field = page.getByRole("textbox", { name: "HEX · Keyword", exact: true });
  if (!(await field.isVisible())) {
    const chip = page.locator('[role="button"][aria-label^="Keyword color #"]:visible').first();
    await chip.scrollIntoViewIfNeeded();
    await chip.click();
  }
  await expect(field).toBeVisible();
  await field.fill(normalized);
  await field.press("Enter");
  await expectKeyword(page, normalized);
}

test("edits made on top of a shared link survive reload, Undo, Redo, and another reload", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "en"));
  await page.goto("/studio");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  const draftA = "#e05297";
  const editedC = "#ff8800";
  await setKeywordHex(page, draftA);

  await page.goto(recipePath());
  await expect.poll(() => currentPalette(page)).toEqual(overrides);
  await expectKeyword(page, overrides.keyword);

  await setKeywordHex(page, editedC);
  await page.reload();
  await expect.poll(async () => (await currentPalette(page)).keyword).toBe(editedC);

  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const redo = page.getByRole("button", { name: "Redo", exact: true });
  await expect(undo).toBeEnabled();
  await undo.click();
  await expectKeyword(page, draftA);

  await expect(redo).toBeEnabled();
  await redo.click();
  await expectKeyword(page, editedC);

  await page.reload();
  await expect.poll(async () => (await currentPalette(page)).keyword).toBe(editedC);

  // Even after reloading right after undoing to A, C stays recoverable via Undo.
  await expect(undo).toBeEnabled();
  await undo.click();
  await expectKeyword(page, draftA);
  await page.reload();
  await expect.poll(async () => (await currentPalette(page)).keyword).toBe(draftA);
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect.poll(async () => (await currentPalette(page)).keyword).toBe(editedC);
});

test("a typography-only draft survives opening a shared link across reload via Undo", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "en"));
  await page.goto("/studio");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  const initialPalette = await currentPalette(page);
  const selectEditorFont = async (fontName: string) => {
    const trigger = page.getByTestId("editor-font-trigger");
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    await page.getByRole("option", { name: new RegExp(fontName) }).click();
    await expect(trigger).toContainText(fontName);
    await expect
      .poll(() => savedDraft(page))
      .toMatchObject({ typography: { editorFontFamily: fontName } });
  };

  await selectEditorFont("Fira Code");
  await page.goto(recipePath());
  await expect.poll(() => currentPalette(page)).toEqual(overrides);
  await expectKeyword(page, overrides.keyword);

  await selectEditorFont("JetBrains Mono");
  await page.reload();
  await expect.poll(() => currentPalette(page)).toEqual(overrides);
  await expect(page.getByTestId("editor-font-trigger")).toContainText("JetBrains Mono");

  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect.poll(() => currentPalette(page)).toEqual(initialPalette);
  await expect(page.getByTestId("editor-font-trigger")).toContainText("Fira Code");
  await expect
    .poll(() => savedDraft(page))
    .toMatchObject({ typography: { editorFontFamily: "Fira Code" } });
});
