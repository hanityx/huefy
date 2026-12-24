import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import { visualizer } from "rollup-plugin-visualizer";
import { fileURLToPath, URL } from "node:url";

export const normalizeViteBase = (raw?: string): string => {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed === "/") return "/";
  if (trimmed === "./" || trimmed === ".") return "./";
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
};

const THIRD_PARTY_LICENSE_BANNER =
  "/*! Huefy (MIT License) | Third-party license notices: THIRD_PARTY_LICENSES.md */";

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const isTest = mode === "test";
  const sentryRelease =
    process.env.SENTRY_RELEASE ??
    process.env.VITE_SENTRY_RELEASE ??
    process.env.VERCEL_GIT_COMMIT_SHA;
  const isExtensionWebviewBuild = process.env.HUEFY_EXTENSION_WEBVIEW === "1";
  const sentryUploadEnabled =
    !isTest &&
    !isExtensionWebviewBuild &&
    Boolean(process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT);

  const base = normalizeViteBase(process.env.HUEFY_VITE_BASE ?? process.env.VITE_BASE_PATH);

  return {
    base,
    resolve: {
      alias: [
        ...(isExtensionWebviewBuild
          ? [
              {
                find: "@/shared/infra/editorFontLoader",
                replacement: fileURLToPath(
                  new URL("./src/shared/infra/editorFontLoader.webview.ts", import.meta.url),
                ),
              },
            ]
          : []),
        { find: "@", replacement: fileURLToPath(new URL("./src", import.meta.url)) },
      ],
    },
    plugins: isTest
      ? []
      : [
          react(),
          sentryUploadEnabled
            ? sentryVitePlugin({
                authToken: process.env.SENTRY_AUTH_TOKEN,
                org: process.env.SENTRY_ORG,
                project: process.env.SENTRY_PROJECT,
                telemetry: false,
                release: {
                  name: sentryRelease,
                  setCommits: { auto: true, ignoreEmpty: true, ignoreMissing: true },
                },
                sourcemaps: {
                  assets: "./dist/assets/**/*",
                  filesToDeleteAfterUpload: "./dist/**/*.map",
                },
                errorHandler(error) {
                  console.warn(`[sentry] source map upload skipped: ${error.message}`);
                },
              })
            : null,
          process.env.ANALYZE_BUNDLE === "1"
            ? visualizer({
                filename: "output/bundle/stats.html",
                gzipSize: true,
                brotliSize: true,
                template: "treemap",
              })
            : null,
        ].filter(Boolean),
    build: {
      // The extension host only trusts packaged font resources, not data: font URLs.
      // Keep Vite's usual size policy for all other assets and the public build.
      ...(isExtensionWebviewBuild
        ? {
            assetsInlineLimit: (filePath: string) =>
              /\.(?:woff2?|otf|ttf)$/i.test(filePath) ? false : undefined,
          }
        : {}),
      // Preserve the browser support floor from Vite 7 across bundler upgrades.
      target: ["chrome107", "edge107", "firefox104", "safari16"],
      modulePreload:
        base === "./"
          ? true
          : {
              // Don't pre-cache a failure on the entry's eager imports before any
              // recovery can run. Keep the lazy-route preload waterfall parallel.
              resolveDependencies: (_name, deps, { hostType }) => (hostType === "html" ? [] : deps),
            },
      sourcemap: sentryUploadEnabled ? "hidden" : false,
      // Keep the existing relative VSIX split. Embed the initial palette engine
      // in the public entry to avoid a blocking fetch without adding HTML hints.
      rolldownOptions: {
        output: {
          postBanner: THIRD_PARTY_LICENSE_BANNER,
          ...(base === "./"
            ? {
                codeSplitting: {
                  groups: [{ name: "culori", test: /[\\/]node_modules[\\/]culori[\\/]/ }],
                },
              }
            : {}),
        },
      },
    },
    worker: {
      rolldownOptions: {
        output: {
          postBanner: THIRD_PARTY_LICENSE_BANNER,
        },
      },
    },
    test: {
      include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
      coverage: {
        enabled: false,
        provider: "v8",
        reporter: ["text", "html", "json-summary"],
        thresholds: {
          lines: 60,
        },
      },
    },
  };
});
