import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { resolveChromiumExecutablePath, startStaticPreviewServer } from "./preview-server.mjs";
import { runNativeHostValidators, summarizeNativeValidators } from "./validators/native.mjs";
import { runWebExportsForMode } from "./web-exports.mjs";
import { runCliExportsVerification } from "./cli-exports.mjs";

const parseArgs = (argv) => {
  const args = {
    url: process.env.HUEFY_QA_URL ?? null,
    outputDir: path.join(process.cwd(), "output", "qa"),
    samplesDir: null,
    requireNativeValidators:
      process.env.HUEFY_REQUIRE_NATIVE_VALIDATORS === "1"
        ? true
        : process.env.HUEFY_ALLOW_MISSING_NATIVE_VALIDATORS === "1"
          ? false
          : process.platform === "darwin",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--url" && argv[i + 1]) {
      args.url = argv[++i];
    } else if (token === "--output-dir" && argv[i + 1]) {
      args.outputDir = path.resolve(argv[++i]);
    } else if (token === "--samples-dir" && argv[i + 1]) {
      args.samplesDir = path.resolve(argv[++i]);
    } else if (token === "--require-native-validators") {
      args.requireNativeValidators = true;
    } else if (token === "--allow-missing-native-validators") {
      args.requireNativeValidators = false;
    }
  }
  if (!args.samplesDir) {
    args.samplesDir = path.join(args.outputDir, "export-samples");
  }
  return args;
};

const main = async () => {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(args.outputDir, { recursive: true });
  fs.rmSync(args.samplesDir, { recursive: true, force: true });
  fs.mkdirSync(args.samplesDir, { recursive: true });

  let server = null;
  let baseUrl = args.url;
  if (!baseUrl) {
    server = await startStaticPreviewServer();
    baseUrl = server.origin;
  }

  const executablePath = resolveChromiumExecutablePath();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });

  let webDark = null;
  let webLight = null;
  let cliReport = null;
  let nativeValidators = [];

  const runModeInFreshContext = async (mode) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: "en-US",
      acceptDownloads: true,
      colorScheme: "dark",
      permissions: ["clipboard-read", "clipboard-write"],
    });
    try {
      const page = await context.newPage();
      await page.goto(`${baseUrl}/studio`, { waitUntil: "networkidle" });
      await page
        .locator(".monaco-editor .view-lines")
        .waitFor({ state: "visible", timeout: 20_000 });
      return await runWebExportsForMode({ page, mode, samplesDir: args.samplesDir });
    } finally {
      await context.close();
    }
  };

  try {
    webDark = await runModeInFreshContext("dark");
    webLight = await runModeInFreshContext("light");

    const cliPath = path.join(process.cwd(), "dist-cli", "huefy.mjs");
    cliReport = await runCliExportsVerification({
      cliPath,
      samplesDir: args.samplesDir,
      webDarkTheme: webDark.activeTheme,
      webDarkResults: webDark.results,
      webLightTheme: webLight.activeTheme,
      webLightResults: webLight.results,
    });

    const allSampleFiles = [
      ...webDark.sampleFiles,
      ...webLight.sampleFiles,
      ...cliReport.sampleFiles,
    ];
    nativeValidators = runNativeHostValidators(allSampleFiles, {
      requireNative: args.requireNativeValidators,
    });
  } finally {
    await browser.close();
    if (server) await server.close();
  }

  const nativeValidatorsSummary = summarizeNativeValidators(nativeValidators, {
    requireNative: args.requireNativeValidators,
  });
  const nativeFailed = nativeValidators.filter((r) => r.ok === false);
  const allIssues = [
    ...(webDark?.issues ?? []),
    ...(webLight?.issues ?? []),
    ...(cliReport?.issues ?? []),
    ...nativeFailed.map(
      (r) =>
        `native(${r.tool} ${r.file} [${r.status}]): ${r.stdout || r.stderr || `exit ${r.exitCode}`}`,
    ),
  ];

  const passed = allIssues.length === 0 && nativeValidatorsSummary.ok;
  const report = {
    generatedAt: new Date().toISOString(),
    passed,
    samplesDir: args.samplesDir,
    issues: allIssues,
    webDark: webDark
      ? {
          ok: webDark.ok,
          targetsValidated: Object.keys(webDark.results).length,
          issues: webDark.issues,
          consistencyOk: webDark.consistency.ok,
        }
      : null,
    webLight: webLight
      ? {
          ok: webLight.ok,
          targetsValidated: Object.keys(webLight.results).length,
          issues: webLight.issues,
          consistencyOk: webLight.consistency.ok,
        }
      : null,
    cli: cliReport
      ? {
          ok: cliReport.ok,
          issues: cliReport.issues,
          darkEmitted: cliReport.runs?.dark?.emittedCount ?? 0,
          lightEmitted: cliReport.runs?.light?.emittedCount ?? 0,
        }
      : null,
    nativeValidatorsSummary,
    nativeValidators,
  };

  const reportPath = path.join(args.outputDir, "export-contracts-report.json");
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n", "utf8");

  console.log(JSON.stringify(report, null, 2));
  if (!passed) {
    process.exitCode = 1;
  }
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
