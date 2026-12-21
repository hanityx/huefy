import { runTests } from "@vscode/test-electron";
import { resolveTestHost, testHostArgs } from "./hostOptions.mjs";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extensionDevelopmentPath = path.resolve(__dirname, "..");
const extensionTestsPath = path.resolve(__dirname, "..", "out", "test", "isolatedRunner.js");

const writeJson = async (filePath, value) => {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
};

const readJson = async (filePath) => {
  const raw = await fs.readFile(filePath, "utf8");
  return JSON.parse(raw);
};

async function main() {
  const qaRoot =
    process.env.HUEFY_QA_ROOT && process.env.HUEFY_QA_ROOT.trim().length > 0
      ? path.resolve(process.env.HUEFY_QA_ROOT.trim())
      : await fs.mkdtemp(path.join(os.tmpdir(), "huefy-isolated-host-qa-"));

  const userDataDir = path.join(qaRoot, "user-data");
  const extensionsDir = path.join(qaRoot, "extensions");
  const workspaceDir = path.join(qaRoot, "workspace");
  const userSettingsPath = path.join(userDataDir, "User", "settings.json");
  const workspaceSettingsPath = path.join(workspaceDir, ".vscode", "settings.json");
  const receiptPath = path.join(qaRoot, "receipt.json");

  const receipt = {
    qaRoot,
    platform: process.platform,
    arch: process.arch,
    startedAt: new Date().toISOString(),
    verifiedHostLaunches: 0,
    verifiedTwoProcessRecovery: false,
    seedPassed: false,
    recoverPassed: false,
    error: null,
  };

  try {
    await fs.rm(userDataDir, { recursive: true, force: true });
    await fs.rm(extensionsDir, { recursive: true, force: true });
    await fs.rm(workspaceDir, { recursive: true, force: true });

    await fs.mkdir(path.join(userDataDir, "User"), { recursive: true });
    await fs.mkdir(extensionsDir, { recursive: true });
    await fs.mkdir(path.join(workspaceDir, ".vscode"), { recursive: true });

    await writeJson(userSettingsPath, {
      "huefy.applyMode": "slot",
      "workbench.colorTheme": "Default Dark Modern",
      "workbench.colorCustomizations": {
        "editor.background": "#1a1b26",
        "sideBar.background": "#16161e",
        "terminal.background": "#12121a",
      },
      "editor.tokenColorCustomizations": {
        textMateRules: [
          {
            scope: "comment",
            settings: { fontStyle: "italic", foreground: "#565f89" },
          },
        ],
      },
      "editor.semanticTokenColorCustomizations": {
        enabled: true,
        rules: {
          function: { foreground: "#7aa2f7", italic: true },
          keyword: "#569cd6",
        },
      },
      "editor.fontFamily": "UserGlobalMono",
      "editor.fontSize": 15,
      "terminal.integrated.fontSize": 13,
      "extensions.ignoreRecommendations": true,
      "security.workspace.trust.enabled": false,
    });

    await writeJson(workspaceSettingsPath, {
      "editor.fontFamily": "WorkspaceOnlyMono",
      "editor.fontSize": 19,
    });

    const vscodeExecutablePath = await resolveTestHost();
    receipt.vscodeExecutablePath = vscodeExecutablePath;

    const baseLaunchArgs = [
      workspaceDir,
      "--user-data-dir",
      userDataDir,
      "--extensions-dir",
      extensionsDir,
      ...testHostArgs,
    ];

    // Process 1: Seed host (colorsOnly under slot mode + live key addition + draft save)
    await runTests({
      vscodeExecutablePath,
      extensionDevelopmentPath,
      extensionTestsPath,
      launchArgs: baseLaunchArgs,
      extensionTestsEnv: {
        HUEFY_ISOLATED_PHASE: "seed",
        HUEFY_ISOLATED_QA_ROOT: qaRoot,
      },
    });
    receipt.verifiedHostLaunches += 1;
    receipt.seedPassed = true;

    // Simulate external user edits while VS Code is closed between processes
    const betweenSettings = await readJson(userSettingsPath);
    betweenSettings["workbench.colorCustomizations"] = {
      ...(betweenSettings["workbench.colorCustomizations"] ?? {}),
      "activityBar.background": "#223344",
    };
    const existingToken = betweenSettings["editor.tokenColorCustomizations"] ?? {};
    const existingRules = Array.isArray(existingToken.textMateRules)
      ? existingToken.textMateRules
      : [];
    betweenSettings["editor.tokenColorCustomizations"] = {
      ...existingToken,
      textMateRules: [
        ...existingRules,
        {
          scope: "markup.bold",
          settings: { fontStyle: "bold" },
        },
      ],
    };
    betweenSettings["editor.semanticTokenColorCustomizations"].rules.keyword.italic = true;
    await writeJson(userSettingsPath, betweenSettings);

    // Process 2: Recover host (journal + draft recovery + revert preserving external & workspace edits)
    await runTests({
      vscodeExecutablePath,
      extensionDevelopmentPath,
      extensionTestsPath,
      launchArgs: baseLaunchArgs,
      extensionTestsEnv: {
        HUEFY_ISOLATED_PHASE: "recover",
        HUEFY_ISOLATED_QA_ROOT: qaRoot,
      },
    });
    receipt.verifiedHostLaunches += 1;
    receipt.recoverPassed = true;
    receipt.verifiedTwoProcessRecovery = true;
    receipt.finishedAt = new Date().toISOString();
    await writeJson(receiptPath, receipt);
    console.log("[runIsolatedTest] PASS:", JSON.stringify(receipt));
  } catch (error) {
    receipt.finishedAt = new Date().toISOString();
    receipt.error = String(error);
    await writeJson(receiptPath, receipt);
    console.error("[runIsolatedTest] FAIL:", error);
    process.exit(1);
  }
}

main();
