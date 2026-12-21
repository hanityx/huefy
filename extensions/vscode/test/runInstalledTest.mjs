// Exercise an installed package, not --extensionDevelopmentPath or a webview mock.
import { execFileSync, execSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, chromium } from "@playwright/test";
import { resolveCliPathFromVSCodeExecutablePath } from "@vscode/test-electron";
import { resolveTestHost, testHostArgs } from "./hostOptions.mjs";

if (!process.argv[2]) throw new Error("Pass the candidate .vsix path as the first argument.");
const vsix = resolve(process.argv[2]);
const upgradeFrom = process.env.HUEFY_UPGRADE_FROM;

async function verifyPackage(file, expectedHash) {
  const digest = createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
  console.log("VSIX SHA256", digest, file);
  if (expectedHash !== undefined) expect(digest).toBe(expectedHash);
}

await verifyPackage(vsix, process.env.HUEFY_CANDIDATE_SHA256);
if (upgradeFrom) await verifyPackage(upgradeFrom, process.env.HUEFY_PREVIOUS_SHA256);

const executable = await resolveTestHost();
const cli = resolveCliPathFromVSCodeExecutablePath(executable);
const runCli = (args) => {
  const options = { timeout: 60_000, encoding: "utf8" };
  if (process.platform !== "win32") return execFileSync(cli, args, options);

  // Windows distributes the CLI as code.cmd. Keep paths out of the shell command.
  const env = { ...process.env };
  const command = [cli, ...args].map((arg, index) => {
    const name = `HUEFY_CLI_ARG_${index}`;
    env[name] = arg;
    return `"%${name}%"`;
  });
  return execSync(command.join(" "), { ...options, env });
};
const key = "editor.semanticTokenColorCustomizations";
const read = async (file) => JSON.parse(await readFile(file, "utf8"));
const write = (file, value) => writeFile(file, JSON.stringify(value, null, 2));

async function command(page, name) {
  await page.keyboard.press("F1");
  const picker = page.locator(".quick-input-widget:visible");
  await picker.locator("input").fill(">" + name);
  await picker.getByText(name, { exact: true }).first().click();
}

async function withEditor(args, action) {
  const code = spawn(executable, [...args, "--remote-debugging-port=0"], {
    stdio: ["ignore", "ignore", "pipe"],
  });
  const exit = once(code, "exit");
  let url;
  code.stderr.on("data", (chunk) => {
    url ??= chunk.toString().match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/\S+)/)?.[1];
  });
  let browser;
  try {
    await expect
      .poll(
        () => {
          if (code.exitCode !== null || code.signalCode) {
            throw new Error(`VS Code exited before startup: ${code.signalCode ?? code.exitCode}`);
          }
          return url;
        },
        { timeout: 30_000 },
      )
      .toBeTruthy();
    browser = await chromium.connectOverCDP(url);
    const context = browser.contexts()[0];
    const page = context.pages()[0] ?? (await context.waitForEvent("page"));
    page.setDefaultTimeout(12000);
    const tokens = page
      .locator(".monaco-editor .view-lines span")
      .getByText("welcome", { exact: true });
    const check = async (color, style) => {
      // Semantic styling can arrive after the initial TextMate paint on restart.
      // Require both declaration and call to match in the same frame.
      await expect
        .poll(
          () =>
            tokens.evaluateAll((nodes) =>
              nodes.map((node) => {
                const css = getComputedStyle(node);
                return [css.color, css.fontStyle];
              }),
            ),
          { timeout: 45_000 },
        )
        .toEqual([
          [color, style],
          [color, style],
        ]);
      console.log("editor", color, style);
    };
    await action(page, check);
  } finally {
    await browser?.close();
    code.kill();
    await exit;
  }
}

async function run(initial) {
  const root = await mkdtemp(join(tmpdir(), "huefy-installed-"));
  const user = join(root, "profile", "User");
  const settings = join(user, "settings.json");
  const journal = join(user, "globalStorage", "huefy.huefy", "applied-state.v1.json");
  const profile = [
    "--user-data-dir",
    join(root, "profile"),
    "--extensions-dir",
    join(root, "extensions"),
  ];
  const file = join(root, "sample.ts");
  const args = [
    ...profile,
    // Like @vscode/test-electron, support Linux runners without user namespaces.
    ...(process.platform === "linux" && process.env.GITHUB_ACTIONS === "true"
      ? ["--no-sandbox", "--disable-gpu"]
      : []),
    ...testHostArgs.filter((x) => x !== "--disable-extensions"),
    "--locale=en",
    "--skip-welcome",
    "--skip-release-notes",
    "--disable-workspace-trust",
    "--disable-updates",
    file,
  ];
  const base = {
    "workbench.colorTheme": "Dark Modern",
    "workbench.colorCustomizations": { "editor.background": "#172539" },
    "workbench.startupEditor": "none",
    "extensions.autoUpdate": "off",
    "extensions.autoCheckUpdates": false,
    "editor.semanticHighlighting.enabled": true,
    "huefy.applyIterm2OnApply": false,
    [key]: { enabled: true, rules: { function: initial } },
  };
  try {
    await mkdir(user, { recursive: true });
    await write(settings, base);
    await writeFile(file, "function welcome() { return 42; }\nwelcome();\n");
    const install = (file, version) => {
      runCli([...profile, "--install-extension", resolve(file)]);
      const installed = runCli([...profile, "--list-extensions", "--show-versions"]).trim();
      if (version !== undefined) expect(installed).toBe(`huefy.huefy@${version}`);
      else expect(installed).toMatch(/^huefy\.huefy@/);
      console.log("installed", initial, installed);
      return installed;
    };
    const installCandidate = () => install(vsix, process.env.HUEFY_CANDIDATE_VERSION);
    const first = upgradeFrom
      ? install(upgradeFrom, process.env.HUEFY_PREVIOUS_VERSION)
      : installCandidate();
    await withEditor(args, async (page, check) => {
      await check("rgb(86, 156, 214)", "normal");
      // A fresh install must open Studio by itself. Invoking the command here
      // would hide a regression in the first-run experience.
      if (upgradeFrom) await command(page, "Huefy: Live Studio");
      const studio = page
        .frameLocator("iframe.webview")
        .frameLocator("iframe#active-frame")
        .locator('[data-route="extension-studio"]');
      const button = (name) => studio.getByRole("button", { name, exact: true });
      await expect(button("Live")).toHaveAttribute("aria-pressed", "false", { timeout: 15000 });
      if (!upgradeFrom) {
        const code = await page
          .locator(".monaco-editor .view-lines")
          .getByText("welcome", { exact: true })
          .first()
          .boundingBox();
        const panel = await studio.boundingBox();
        expect(panel.x).toBeGreaterThan(code.x + code.width);
        console.log("PASS: Studio opened beside the first file without a command");
      }
      await studio.getByTestId("ext-source-trigger").click();
      const picker = studio.getByTestId("ext-theme-picker");
      // The 0.1.0 picker loads the bundled theme, not the user's overrides.
      if (first === "huefy.huefy@0.1.0") await button("Use active theme").click();
      else await picker.getByTestId("picker-host-active-badge").click();
      await expect(picker).toHaveCount(0);
      await button("Fine-tune").click();
      const color = studio.getByRole("textbox", { name: "Function HEX value", exact: true });
      await expect(color).toHaveValue(/^#569cd6$/i);
      const apply = async () => {
        await color.fill("#CC5500");
        await color.press("Tab");
        await button("Fine-tune").click();
        await button("Apply").click();
        await check("rgb(204, 85, 0)", "normal");
        // The editor can repaint before VS Code has flushed settings. Closing
        // during that write can leave an unsaved settings buffer on restart.
        await expect
          .poll(async () => {
            const { semanticEntries } = await read(journal);
            return semanticEntries?.some(
              ({ path, appliedValue }) =>
                path.includes("function") &&
                (appliedValue?.foreground ?? appliedValue) === "#cc5500",
            );
          })
          .toBe(true);
        await expect
          .poll(async () => (await read(settings))[key].rules.function.foreground)
          .toBe("#cc5500");
      };
      await apply();
      if (upgradeFrom) return;
      const beforeRestart = await studio.elementHandle();
      await command(page, "Developer: Restart Extension Host");
      await expect
        .poll(() => beforeRestart.evaluate((el) => el.isConnected).catch(() => false))
        .toBe(false);
      await button("Revert").click();
      await check("rgb(86, 156, 214)", "normal");
      await expect.poll(() => read(settings)).toEqual(base);
      await button("Fine-tune").click();
      await expect(color).toHaveValue(/^#cc5500$/i);
      await button("Reset draft").click();
      await expect(color).toHaveValue(/^#569cd6$/i);
      console.log("PASS: active source, Revert kept draft, Reset draft restored source");
      await apply();
    });
    const applied = await read(settings);
    expect(applied[key].rules.function.foreground).toBe("#cc5500");
    applied[key].rules.function.italic = true;
    await write(settings, applied);
    if (upgradeFrom) expect(installCandidate()).not.toBe(first);
    await withEditor(args, async (page, check) => {
      await check("rgb(204, 85, 0)", "italic");
      await command(page, "Huefy: Revert Applied Theme");
      await check("rgb(86, 156, 214)", "italic");
      await expect.poll(async () => (await read(journal)).cleared).toBe(true);
    });
    expect(await read(settings)).toEqual({
      ...base,
      [key]: { enabled: true, rules: { function: { foreground: "#569cd6", italic: true } } },
    });
    console.log("PASS: restored settings, preserved italics, cleared journal");
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
  }
}
console.log("VS Code", runCli(["--version"]).trim());
await run("#569cd6");
await run({ foreground: "#569cd6" });
