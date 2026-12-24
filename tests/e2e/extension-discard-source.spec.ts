import { expect, test, type Page } from "@playwright/test";
import { createMockVsCodeExtensionInitScript } from "../../scripts/qa/qa-helpers.mjs";

const cssRoles = [
  "--huefy-preview-bg",
  "--huefy-preview-fg",
  "--huefy-preview-selection",
  "--huefy-preview-line",
  "--huefy-syntax-keyword",
  "--huefy-syntax-function",
  "--huefy-syntax-string",
  "--huefy-syntax-number",
  "--huefy-syntax-comment",
  "--huefy-syntax-type",
  "--huefy-syntax-variable",
  "--huefy-syntax-operator",
  "--huefy-syntax-property",
  "--huefy-syntax-error",
];

type DraftMessage = {
  type: string;
  live?: boolean;
  draft?: {
    editingTheme?: { ui: Record<string, string>; tokens: Record<string, { color: string }> };
  };
};

const messages = (page: Page) =>
  page.evaluate(
    () =>
      (window as Window & { __huefyMockVsCodeMessages?: DraftMessage[] })
        .__huefyMockVsCodeMessages ?? [],
  );

const latestDraft = async (page: Page) =>
  (await messages(page)).filter((receipt) => receipt.type === "save-studio-draft").at(-1)?.draft
    ?.editingTheme;

test("Extension Studio discards to its installed-source colors without applying with Live off", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 1040, height: 800 });
  await page.addInitScript(createMockVsCodeExtensionInitScript());
  await page.goto(baseURL ?? "http://127.0.0.1:4174");
  const studio = page.locator('[data-route="extension-studio"]');
  const live = studio.getByRole("button", { name: "Live", exact: true });
  await expect(live).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("ext-source-trigger").click();
  const source = page.getByTestId("ext-theme-picker");
  await source.getByRole("option", { name: /Dracula Official/ }).click();
  await expect(source).toHaveCount(0);
  await expect(page.getByTestId("ext-source-trigger")).toContainText("Dracula Official");

  const canvas = studio.locator("#huefy-extension-preview");
  const colors = () =>
    canvas.evaluate((el, roles) => roles.map((role) => el.style.getPropertyValue(role)), cssRoles);
  await expect.poll(async () => (await colors())[0]).toBe("#282a36");
  const baseline = await colors();
  expect(baseline).toHaveLength(14);
  expect(baseline.every((color) => /^#[0-9a-f]{6}$/i.test(color))).toBe(true);
  await studio.getByRole("button", { name: "Apply option 2", exact: true }).click();
  await expect.poll(colors).not.toEqual(baseline);
  const generated = await colors();
  expect(generated[0]).not.toBe(baseline[0]);
  await expect.poll(async () => (await latestDraft(page))?.ui.background).toBe(generated[0]);

  // An edit outside the wheel must not silently replace the installed reset target.
  await studio.getByRole("button", { name: "Fine-tune", exact: true }).click();
  const keyword = studio.getByRole("textbox", { name: "Keyword HEX value" });
  await keyword.fill("#5198D4");
  await keyword.press("Enter");
  await expect(keyword).toHaveValue("#5198D4");
  await keyword.press("Escape");
  await studio.getByRole("button", { name: "Apply option 3", exact: true }).click();
  await expect.poll(colors).not.toEqual(generated);

  const discard = studio.getByRole("button", { name: "Reset draft", exact: true });
  await expect(discard).toBeVisible();
  await page.setViewportSize({ width: 390, height: 769 });
  await expect(discard).toBeInViewport();
  await discard.click();
  await expect.poll(colors).toEqual(baseline);
  const expected = {
    ui: Object.fromEntries(
      ["background", "foreground", "selection", "activeLine"].map((key, index) => [
        key,
        baseline[index],
      ]),
    ),
    tokens: Object.fromEntries(
      cssRoles
        .slice(4)
        .map((role, index) => [
          role.replace("--huefy-syntax-", ""),
          { color: baseline[index + 4] },
        ]),
    ),
  };
  await expect.poll(() => latestDraft(page)).toMatchObject(expected);
  // The active picker entry must include settings overrides just like "Use active theme".
  await page.getByTestId("ext-source-trigger").click();
  await source
    .getByRole("option")
    .filter({ has: page.getByTestId("picker-host-active-badge") })
    .click();
  await expect(source).toHaveCount(0);
  expect(
    (await messages(page)).filter(({ type }) => type === "request-current-theme-snapshot"),
  ).toHaveLength(1);
  expect((await messages(page)).filter((receipt) => receipt.type === "apply-theme")).toEqual([]);
});

test("Packs pauses Live, keeps Studio’s draft and updates the host apply badge @check-pause", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 1040, height: 800 });
  await page.addInitScript(createMockVsCodeExtensionInitScript());
  await page.goto(baseURL!);
  const studio = page.locator('[data-route="extension-studio"]');
  const packs = page.locator('[data-route="extension-explore"]');
  const tab = (name: string) =>
    page.getByRole("navigation").getByRole("button", { name, exact: true });
  const background = () =>
    studio
      .locator("#huefy-extension-preview")
      .evaluate((el) => el.style.getPropertyValue("--huefy-preview-bg"));
  const editBackground = async (color: string) => {
    await studio.getByRole("button", { name: "Fine-tune", exact: true }).click();
    const hex = studio.getByRole("textbox", { name: "Background HEX value", exact: true });
    await hex.fill(color);
    await hex.press("Enter");
    await expect.poll(background).toBe(color);
    await hex.press("Escape");
  };
  const draft = "#234768";
  await editBackground(draft);
  const live = studio.getByRole("button", { name: "Live", exact: true });
  const applies = async () => (await messages(page)).filter(({ type }) => type === "apply-theme");
  await live.click();
  await expect(live).toHaveAttribute("aria-pressed", "true");
  await expect.poll(applies).toMatchObject([{ live: true }]);
  const beforeSwitch = (await messages(page)).length;
  await tab("Packs").click();
  await expect
    .poll(async () => (await messages(page)).slice(beforeSwitch).map(({ type }) => type))
    .toContain("clear-live-apply");
  await packs
    .getByRole("article")
    .first()
    .getByRole("button", { name: /^Apply theme: / })
    .click();
  await expect(packs.getByRole("status")).toContainText("Applied");
  await tab("Studio").click();
  await expect(live).toHaveAttribute("aria-pressed", "false");
  await expect(studio.getByText("Previous apply", { exact: true })).toBeVisible();
  await tab("Packs").click();
  await packs.getByRole("button", { name: "Revert", exact: true }).click();
  await expect(packs.getByRole("status")).toContainText("Draft kept");
  await tab("Studio").click();
  await expect(studio.getByText("Unapplied", { exact: true })).toBeVisible();
  expect(await background()).toEqual(draft);

  const before = await applies();
  const next = "#203655";
  await editBackground(next);
  await expect.poll(async () => (await latestDraft(page))?.ui.background).toBe(next);
  expect(await applies()).toEqual(before);
});
