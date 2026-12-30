import { defineConfig, devices } from "@playwright/test";
import { resolveChromiumExecutablePath } from "./scripts/qa/preview-server.mjs";

const feedFixture = process.env.HUEFY_QA_FEED_FIXTURE === "1";
// Select the right tests at discovery. A skip in a selected test is a coverage gap.
const feedMode = process.env.HUEFY_FEED_LIVE ? /@local-feed/ : /@live-feed/;
const excluded = feedFixture ? [] : [/@feed-fixture/, feedMode];
const BASE_URL = feedFixture
  ? "http://127.0.0.1:4175"
  : (process.env.HUEFY_QA_URL ?? "http://127.0.0.1:4174");
const preview = new URL(BASE_URL);
const runPreview =
  (feedFixture || !process.env.PLAYWRIGHT_NO_WEBSERVER) &&
  preview.protocol === "http:" &&
  ["127.0.0.1", "localhost"].includes(preview.hostname) &&
  Boolean(preview.port);

const chromiumExecutablePath = resolveChromiumExecutablePath();
const chromiumLaunchOptions = chromiumExecutablePath
  ? { executablePath: chromiumExecutablePath }
  : undefined;

const vite = "node ./node_modules/vite/bin/vite.js";
const fixtureOutput = "--outDir output/playwright/feed-dist";
const build = feedFixture
  ? `${vite} build ${fixtureOutput} && `
  : process.env.HUEFY_PLAYWRIGHT_SKIP_BUILD === "1"
    ? ""
    : "npm run build && ";
// A fixture preview uses its own build and port, even when the normal preview is open.
const previewArgs = feedFixture ? `${fixtureOutput} --bypass-lock` : "";
const webServerCommand = `${build}${vite} preview ${previewArgs} --host ${preview.hostname} --port ${preview.port} --strictPort`;

export default defineConfig({
  testDir: "./tests",
  testMatch: /.*\.spec\.ts/,
  ...(feedFixture ? { grep: /@feed-fixture/ } : {}),
  outputDir: feedFixture ? "./output/playwright/feed-results" : "./output/playwright/results",
  snapshotPathTemplate: "{testDir}/visual-baselines/{arg}{ext}",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: [["list"], ["html", { outputFolder: "output/playwright/report", open: "never" }]],
  expect: {
    timeout: 10_000,
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.015,
      threshold: 0.1,
    },
  },
  use: {
    baseURL: BASE_URL,
    colorScheme: "dark",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "on-first-retry",
  },
  projects: [
    {
      name: "chromium-desktop",
      grepInvert: [...excluded, /@mobile-only/],
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1512, height: 982 },
        ...(chromiumLaunchOptions ? { launchOptions: chromiumLaunchOptions } : {}),
      },
    },
    {
      name: "webkit-mobile",
      timeout: 60_000,
      grepInvert: [...excluded, /@desktop-only/],
      // Desktop-only VS Code keyboard and native font menus run in Electron.
      testIgnore: [
        "**/extension-apply-keyboard.spec.ts",
        "**/webview-font-restore.spec.ts",
        "**/webview-revert-and-font-menu.spec.ts",
      ],
      use: {
        ...devices["iPhone 14"],
      },
    },
    {
      name: "api",
      testMatch: /tests\/api\/.*\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        ...(chromiumLaunchOptions ? { launchOptions: chromiumLaunchOptions } : {}),
      },
    },
  ],
  webServer: runPreview
    ? {
        command: webServerCommand,
        url: BASE_URL,
        reuseExistingServer: !feedFixture && !process.env.CI,
        env: feedFixture
          ? {
              VITE_SUPABASE_URL: "https://supabase.test",
              VITE_SUPABASE_ANON_KEY: "fixture",
              SENTRY_AUTH_TOKEN: "",
            }
          : undefined,
        timeout: 120_000,
        stdout: "ignore",
        stderr: "pipe",
      }
    : undefined,
});
