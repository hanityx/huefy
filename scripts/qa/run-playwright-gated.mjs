import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const FEED_MIN_BY_PROJECT = { "chromium-desktop": 26, "webkit-mobile": 26 };

const DEFAULT_MIN_BY_PROJECT = { "chromium-desktop": 199, "webkit-mobile": 190 };

// Floors catch a truncated run. A different passing test cannot replace a required journey.
const WEB_JOURNEYS = [
  "check-home",
  "check-original",
  "check-autosave",
  "check-recovery-pin",
  "check-pin-restore-before",
  "check-pin-restore-after",
  "check-pin-restore-none",
  "check-source-change",
  "check-merge",
  "check-conflict",
  "check-packs",
  "check-pause",
  "check-draft-export",
  "check-reload",
  "check-export",
  "check-drag",
  "check-revert",
  "check-pin",
  "check-web-lightness",
  "check-web-chroma",
  "check-extension-lightness",
  "check-extension-chroma",
];
const FEED_JOURNEYS = [
  "check-recover",
  "check-concurrent",
  "check-same-post",
  "check-resave",
  "check-backup",
  "check-expiry",
  "check-v1-upgrade",
  "check-legacy",
  "check-quota",
  "check-publish",
  "check-delete",
];

export const summarizePlaywrightJsonReport = (
  report,
  minByProject = DEFAULT_MIN_BY_PROJECT,
  { requiredTags = [] } = {},
) => {
  const byProject = {};
  const passedTags = new Set();
  const ensureProject = (name) => {
    if (!byProject[name]) {
      byProject[name] = { executed: 0, passed: 0, failed: 0, skipped: 0, flaky: 0 };
    }
    return byProject[name];
  };

  const walkSuites = (suites) => {
    if (!Array.isArray(suites)) return;
    for (const suite of suites) {
      if (Array.isArray(suite.specs)) {
        for (const spec of suite.specs) {
          for (const testItem of spec.tests ?? []) {
            const proj = testItem.projectName || "default";
            const bucket = ensureProject(proj);
            const finalStatus = testItem.results?.at(-1)?.status;
            if (!finalStatus || finalStatus === "skipped" || testItem.status === "skipped") {
              bucket.skipped += 1;
              continue;
            }
            bucket.executed += 1;
            // The last attempt alone turns failed-then-passed tests into clean passes.
            if (testItem.status === "flaky") bucket.flaky += 1;
            else if (
              testItem.status === "expected" &&
              finalStatus === (testItem.expectedStatus ?? "passed")
            ) {
              bucket.passed += 1;
              if (finalStatus === "passed") {
                for (const tag of spec.tags ?? []) passedTags.add(`${proj}:${tag}`);
              }
            } else bucket.failed += 1;
          }
        }
      }
      walkSuites(suite.suites);
    }
  };

  walkSuites(report?.suites);

  const issues = [];
  for (const [projectName, minExecuted] of Object.entries(minByProject)) {
    const stats = byProject[projectName] ?? {
      executed: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      flaky: 0,
    };
    if (stats.executed < minExecuted) {
      issues.push(
        `Project "${projectName}" executed ${stats.executed} test(s), below required minimum ${minExecuted}`,
      );
    }
    if (stats.skipped) {
      issues.push(`Project "${projectName}" skipped ${stats.skipped} required test(s)`);
    }
    for (const tag of requiredTags) {
      if (!passedTags.has(`${projectName}:${tag}`)) {
        issues.push(`Project "${projectName}" did not pass ${tag}`);
      }
    }
    if (stats.flaky > 0) {
      issues.push(`Project "${projectName}" had ${stats.flaky} flaky test(s)`);
    }
    if (stats.failed > 0) {
      issues.push(`Project "${projectName}" had ${stats.failed} failed test(s)`);
    }
  }

  return {
    ok: issues.length === 0,
    byProject,
    minByProject,
    issues,
  };
};

const parseArgs = (argv) => {
  const feedFixture = argv.includes("--feed-fixture") || process.env.HUEFY_QA_FEED_FIXTURE === "1";
  const smoke = argv.includes("--smoke");
  const prefix = feedFixture ? "feed-" : smoke ? "smoke-" : "";
  const args = {
    summaryOut: path.join(process.cwd(), "output", "playwright", `${prefix}gated-summary.json`),
    jsonReportPath: path.join(process.cwd(), "output", "playwright", `${prefix}results.json`),
    feedFixture,
    smoke,
    targets: feedFixture ? ["tests/e2e"] : ["tests/e2e", "tests/visual"],
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--summary-out" && argv[i + 1]) {
      args.summaryOut = path.resolve(argv[++i]);
    } else if (token === "--json-report" && argv[i + 1]) {
      args.jsonReportPath = path.resolve(argv[++i]);
    }
  }
  return args;
};

const main = () => {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(path.dirname(args.jsonReportPath), { recursive: true });
  fs.mkdirSync(path.dirname(args.summaryOut), { recursive: true });
  if (fs.existsSync(args.jsonReportPath)) {
    fs.rmSync(args.jsonReportPath, { force: true });
  }

  const cliPath = path.join(process.cwd(), "node_modules", "@playwright", "test", "cli.js");
  if (!fs.existsSync(cliPath)) {
    console.error(`Missing Playwright CLI at ${cliPath}`);
    process.exit(1);
  }

  const pwArgs = [cliPath, "test", ...args.targets, "--reporter=list,json"];
  if (args.smoke) pwArgs.push("--grep", "@check-", "--workers=2");
  const run = spawnSync(process.execPath, pwArgs, {
    cwd: process.cwd(),
    env: {
      ...process.env,
      HUEFY_QA_FEED_FIXTURE: args.feedFixture ? "1" : "0",
      PLAYWRIGHT_JSON_OUTPUT_NAME: args.jsonReportPath,
      PLAYWRIGHT_HTML_OPEN: "never",
    },
    stdio: "inherit",
  });

  if (!fs.existsSync(args.jsonReportPath)) {
    console.error(`Playwright JSON report was not written to ${args.jsonReportPath}`);
    process.exit(1);
  }

  const rawReport = JSON.parse(fs.readFileSync(args.jsonReportPath, "utf8"));
  const requiredTags = args.feedFixture ? FEED_JOURNEYS : WEB_JOURNEYS;
  // The live feed replaces the local smoke and excludes one offline-only remix.
  const minimum = args.smoke
    ? { "chromium-desktop": requiredTags.length, "webkit-mobile": requiredTags.length }
    : process.env.HUEFY_FEED_LIVE
      ? { "chromium-desktop": 198, "webkit-mobile": 189 }
      : DEFAULT_MIN_BY_PROJECT;
  const summary = summarizePlaywrightJsonReport(
    rawReport,
    args.feedFixture ? FEED_MIN_BY_PROJECT : minimum,
    { requiredTags },
  );
  const fullSummary = {
    generatedAt: new Date().toISOString(),
    platform: process.platform,
    playwrightExitCode: run.status ?? 1,
    targets: args.targets,
    ...summary,
    ok: run.status === 0 && summary.ok,
  };

  fs.writeFileSync(args.summaryOut, `${JSON.stringify(fullSummary, null, 2)}\n`, "utf8");
  console.log("\n=== HUEFY PLAYWRIGHT GATED SUMMARY ===");
  console.log(JSON.stringify(fullSummary, null, 2));

  if (!fullSummary.ok) {
    process.exitCode = 1;
  }
};

const isDirectEntry = () => {
  if (!process.argv[1]) return false;
  return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
};

if (isDirectEntry()) {
  main();
}
