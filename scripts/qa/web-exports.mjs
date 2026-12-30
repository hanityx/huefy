import fs from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import {
  hexColorsMatch,
  validateByTargetId,
  validateCrossTargetConsistency,
} from "./export-validators.mjs";
import { buildFixtureSurfaceExpectation, parityTargets } from "./export-targets.mjs";

const WEB_DOWNLOAD_FORMATS = [...parityTargets, "terminalbundle"];
const ALL_WEB_FORMATS = [...WEB_DOWNLOAD_FORMATS, "settings"];

export const runWebExportsForMode = async ({ page, mode, samplesDir }) => {
  const modeDir = path.join(samplesDir, `web-${mode}`);
  fs.mkdirSync(modeDir, { recursive: true });

  const issues = [];
  const results = {};
  const sampleFiles = [];

  // Wait for Studio to persist this mode before comparing downloads with the draft.
  const readDraft = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem("huefy:theme:v1") ?? "null"));
  await expect.poll(readDraft).not.toBeNull();
  const activeMode = page.locator(`[data-theme="${mode}"]`).first();
  if (!(await activeMode.isVisible())) {
    const previousBackground = (await readDraft()).ui.background;
    await page
      .getByRole("button", { name: mode === "light" ? "Light" : "Dark", exact: true })
      .first()
      .click();
    await expect(activeMode).toBeVisible();
    await expect.poll(async () => (await readDraft()).ui.background).not.toBe(previousBackground);
  }
  const activeTheme = await readDraft();

  const openExportPanel = async () => {
    const select = page
      .locator("select")
      .filter({ has: page.locator('option[value="ghostty"]') })
      .first();
    if (!(await select.isVisible())) {
      await page
        .getByRole("button", { name: /^Export$/ })
        .first()
        .click();
      await select.waitFor({ state: "visible", timeout: 10_000 });
    }
    return {
      select,
      primaryActionBtn: select.locator("xpath=ancestor::section[1]").locator("button").last(),
    };
  };

  let { select: selectLocator, primaryActionBtn } = await openExportPanel();

  const availableOptions = await selectLocator.evaluate((el) =>
    Array.from(el.options).map((opt) => opt.value),
  );
  for (const expectedOpt of ALL_WEB_FORMATS) {
    if (!availableOptions.includes(expectedOpt)) {
      issues.push(`web-${mode}: ExportPanel select missing option "${expectedOpt}"`);
    }
  }

  const fixtureSurfaceExpectation = buildFixtureSurfaceExpectation(activeTheme);

  const validate = (target, content, file = {}) => {
    const {
      ok,
      issues: errors,
      parsed,
    } = validateByTargetId(target, content, {
      expectedTheme: activeTheme,
      expectedPalette: fixtureSurfaceExpectation,
    });
    results[target] = {
      ok,
      ...file,
      bytes: Buffer.byteLength(content, "utf8"),
      issues: errors,
      parsed,
      content,
    };
    issues.push(...errors.map((message) => `web-${mode}: ${message}`));
  };

  let downloadsOnPage = 0;
  for (const formatId of WEB_DOWNLOAD_FORMATS) {
    if (!availableOptions.includes(formatId)) continue;
    // Chromium throttles after 10 downloads per document; reload before hitting the cap.
    if (downloadsOnPage > 0 && downloadsOnPage % 8 === 0) {
      await page.reload({ waitUntil: "networkidle" });
      ({ select: selectLocator, primaryActionBtn } = await openExportPanel());
    }
    await selectLocator.selectOption(formatId);
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 10_000 }),
      primaryActionBtn.click(),
    ]);
    downloadsOnPage += 1;
    const suggestedName = download.suggestedFilename();
    const outPath = path.join(modeDir, suggestedName);
    await download.saveAs(outPath);
    const content = fs.readFileSync(outPath, "utf8");
    validate(formatId, content, { filename: suggestedName, filePath: outPath });
    sampleFiles.push({ mode: `web-${mode}`, target: formatId, filePath: outPath });
  }

  await selectLocator.selectOption("settings");
  await primaryActionBtn.click();
  await expect(
    page.getByText("Copied VS Code settings snippet", { exact: true }).first(),
  ).toBeVisible();
  validate("settings", await page.evaluate(() => navigator.clipboard.readText()));

  const consistency = validateCrossTargetConsistency(results);
  if (!consistency.ok) {
    issues.push(...consistency.issues.map((m) => `web-${mode}: ${m}`));
  }
  const terminalAnsi = results.ghostty?.parsed?.ansi;
  for (const target of ["settings", "vscodejson"]) {
    const ansi = results[target]?.parsed?.ansi;
    if (!ansi || !terminalAnsi) continue;
    for (let i = 0; i < 16; i += 1) {
      if (!hexColorsMatch(ansi[i], terminalAnsi[i])) {
        issues.push(
          `web-${mode}: ${target}.ansi[${i}] (${ansi[i]}) != ghostty.ansi[${i}] (${terminalAnsi[i]})`,
        );
      }
    }
  }

  const expectedParent = mode === "light" ? "Default" : "Darcula";
  const jbParent = results.jetbrains?.parsed?.parentScheme;
  if (jbParent !== expectedParent) {
    issues.push(
      `web-${mode}: JetBrains parent_scheme expected "${expectedParent}", got ${JSON.stringify(jbParent)}`,
    );
  }
  const vsType = results.vscodejson?.parsed?.type;
  if (vsType !== mode) {
    issues.push(
      `web-${mode}: VS Code theme type expected "${mode}", got ${JSON.stringify(vsType)}`,
    );
  }

  return {
    mode,
    ok: issues.length === 0,
    issues,
    activeTheme,
    results,
    consistency,
    sampleFiles,
  };
};
