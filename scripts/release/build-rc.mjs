#!/usr/bin/env node

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { EXTENSION_DISPLAY_LOCALES } from "../../src/shared/model/i18n/types.ts";

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const EXT_DIR = path.join(REPO_ROOT, "extensions/vscode");

// The CommonJS host needs these files; everything else in node_modules stays excluded.
const VSIX_JSONC_PARSER_FILES = new Set([
  "node_modules/jsonc-parser/package.json",
  "node_modules/jsonc-parser/LICENSE.md",
  "node_modules/jsonc-parser/lib/umd/main.js",
  "node_modules/jsonc-parser/lib/umd/impl/edit.js",
  "node_modules/jsonc-parser/lib/umd/impl/format.js",
  "node_modules/jsonc-parser/lib/umd/impl/parser.js",
  "node_modules/jsonc-parser/lib/umd/impl/scanner.js",
  "node_modules/jsonc-parser/lib/umd/impl/string-intern.js",
]);
// Keep VS Code's lower-case locale suffixes; the web catalog uses canonical BCP 47 tags.
const EXTENSION_LOCALES = EXTENSION_DISPLAY_LOCALES;
const requiredExtensionLocaleFiles = (locale) => {
  const suffix = locale === "en" ? "" : "." + locale.toLowerCase();
  return [`package.nls${suffix}.json`, `l10n/bundle.l10n${suffix}.json`];
};
const NODE_MODULES_PATTERN = /(^|[\\/])node_modules([\\/]|$)/i;

const FORBIDDEN_VSIX_PATTERNS = [
  /(^|\/)\.env($|[._-])/i,
  /\.map$/i,
  /\.vsix$/i,
  NODE_MODULES_PATTERN,
  /(^|\/)\.git\//i,
  /\.DS_Store$/i,
  /(^|\/)test\//i,
  /(^|\/)out\/test\//i,
  /(^|\/)dist\/LICENSES\//i,
  /(^|\/)dist\/THIRD_PARTY_LICENSES\.md$/i,
];

const CLI_FORMATS = [
  "all",
  "bundle",
  "vscode",
  "jetbrains",
  "nvim",
  "neovim",
  "zed",
  "iterm2",
  "windows",
  "alacritty",
  "kitty",
  "ghostty",
  "cmux",
  "wezterm",
  "warp",
];

export const isDirectEntry = (metaUrl, argv1 = process.argv[1]) => {
  if (!argv1) return false;
  try {
    const metaPath = fileURLToPath(metaUrl);
    try {
      return realpathSync(metaPath) === realpathSync(argv1);
    } catch {
      return (
        path.resolve(metaPath) === path.resolve(argv1) ||
        metaUrl === pathToFileURL(path.resolve(argv1)).href
      );
    }
  } catch {
    return false;
  }
};

export const auditVsixFileList = (files) => {
  const listedPaths = files.map((file) => file.trim()).filter(Boolean);
  const fileSet = new Set(listedPaths);
  const forbidden = [];
  for (const file of listedPaths) {
    for (const pattern of FORBIDDEN_VSIX_PATTERNS) {
      if (pattern === NODE_MODULES_PATTERN && VSIX_JSONC_PARSER_FILES.has(file)) continue;
      if (pattern.test(file)) {
        forbidden.push({ file, pattern: String(pattern) });
        break;
      }
    }
  }

  const missingJsoncParserFiles = [...VSIX_JSONC_PARSER_FILES].filter((file) => !fileSet.has(file));
  const expectedLocaleFiles = new Set(EXTENSION_LOCALES.flatMap(requiredExtensionLocaleFiles));
  const missingLocaleFiles = [...expectedLocaleFiles].filter((file) => !fileSet.has(file));
  const unexpectedLocaleFiles = listedPaths.filter(
    (file) =>
      /^(?:package\.nls|l10n\/bundle\.l10n)(?:\.[^/]+)?\.json$/i.test(file) &&
      !expectedLocaleFiles.has(file),
  );
  const requiredPresent = {
    packageJson: fileSet.has("package.json"),
    extensionJs: fileSet.has("out/extension.js"),
    webviewIndex: fileSet.has("dist/index.html"),
    localization: missingLocaleFiles.length === 0 && unexpectedLocaleFiles.length === 0,
    jsoncParser: missingJsoncParserFiles.length === 0,
  };
  return {
    ok: forbidden.length === 0 && Object.values(requiredPresent).every(Boolean),
    totalFiles: listedPaths.length,
    forbidden,
    requiredPresent,
    missingJsoncParserFiles,
    missingLocaleFiles,
    unexpectedLocaleFiles,
  };
};

export const sha256File = async (filePath) => {
  const content = await readFile(filePath);
  return {
    sha256: createHash("sha256").update(content).digest("hex"),
    bytes: content.byteLength,
  };
};

const runCmd = async (cmd, args, options = {}) => {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      cwd: REPO_ROOT,
      maxBuffer: 16 * 1024 * 1024,
      ...options,
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return {
      code: typeof error.code === "number" ? error.code : 1,
      stdout: error.stdout ?? "",
      stderr: error.stderr ?? error.message ?? "",
    };
  }
};

const resolvePinnedVscePath = () => {
  const localRootVsce = path.join(REPO_ROOT, "node_modules/@vscode/vsce/vsce");
  if (existsSync(localRootVsce)) return localRootVsce;
  const localExtVsce = path.join(EXT_DIR, "node_modules/@vscode/vsce/vsce");
  if (existsSync(localExtVsce)) return localExtVsce;
  throw new Error(
    "Pinned local @vscode/vsce binary not found in node_modules/@vscode/vsce/vsce (run npm ci; unpinned npx fallback is forbidden)",
  );
};

export const packageAuditedVsix = async ({ vsixPath, listPath }) => {
  const vsceBin = resolvePinnedVscePath();
  const vsceLsRes = await runCmd(process.execPath, [vsceBin, "ls"], { cwd: EXT_DIR });
  if (vsceLsRes.code !== 0) {
    throw new Error(`vsce ls failed:\n${vsceLsRes.stderr || vsceLsRes.stdout}`);
  }
  if (listPath) await writeFile(listPath, vsceLsRes.stdout, "utf8");
  const audit = auditVsixFileList(vsceLsRes.stdout.split(/\r?\n/));
  if (!audit.ok) {
    throw new Error(`vsce ls audit failed: ${JSON.stringify(audit)}`);
  }

  const packageRes = await runCmd(process.execPath, [vsceBin, "package", "--out", vsixPath], {
    cwd: EXT_DIR,
  });
  if (packageRes.code !== 0) {
    throw new Error(`vsce package failed:\n${packageRes.stderr || packageRes.stdout}`);
  }
  const vsixStats = await stat(vsixPath);
  if (vsixStats.size < 10_000) {
    throw new Error(`Packaged VSIX unexpectedly small: ${vsixStats.size} bytes`);
  }
  return { audit, bytes: vsixStats.size };
};

const resolveExtensionTscPath = () => {
  const extTsc = path.join(EXT_DIR, "node_modules/typescript/bin/tsc");
  if (existsSync(extTsc)) return extTsc;
  const rootTsc = path.join(REPO_ROOT, "node_modules/typescript/bin/tsc");
  if (existsSync(rootTsc)) return rootTsc;
  throw new Error("Local TypeScript compiler (typescript/bin/tsc) not found");
};

export const computeSourceTreeSha256 = async (repoRoot = REPO_ROOT) => {
  const { stdout } = await execFileAsync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: repoRoot, maxBuffer: 32 * 1024 * 1024, encoding: "utf8" },
  );
  const relPaths = stdout
    .split("\0")
    .map((entry) => entry.replace(/\\/g, "/"))
    .filter((entry) => entry.length > 0 && existsSync(path.join(repoRoot, entry)))
    .sort();

  const hasher = createHash("sha256");
  for (const relPath of relPaths) {
    const content = await readFile(path.join(repoRoot, relPath));
    hasher.update(relPath, "utf8");
    hasher.update("\0");
    hasher.update(content);
    hasher.update("\0");
  }
  return {
    sourceTreeSha256: hasher.digest("hex"),
    sourceFileCount: relPaths.length,
  };
};

const buildReleaseCandidate = async ({
  outputDir = path.join(REPO_ROOT, "output/release"),
} = {}) => {
  await mkdir(outputDir, { recursive: true });
  const extPkg = JSON.parse(await readFile(path.join(EXT_DIR, "package.json"), "utf8"));
  const version = extPkg.version;
  const vsixFilename = `huefy-${version}-rc.vsix`;
  const vsixPath = path.join(outputDir, vsixFilename);
  const { sourceTreeSha256, sourceFileCount } = await computeSourceTreeSha256(REPO_ROOT);

  const report = {
    generatedAt: new Date().toISOString(),
    version,
    sourceTreeSha256,
    sourceFileCount,
    status: "FAIL",
    checks: {},
    artifacts: [],
  };

  const tempCliDir = await mkdtemp(path.join(os.tmpdir(), "huefy-rc-cli-"));

  try {
    // 0) Verify third-party license notices are synchronized with installed bundled packages.
    const noticesRes = await runCmd(process.execPath, [
      path.join(REPO_ROOT, "scripts/generate-third-party-notices.mjs"),
      "--check",
    ]);
    if (noticesRes.code !== 0) {
      throw new Error(
        `third-party notices check failed:\n${noticesRes.stderr || noticesRes.stdout}`,
      );
    }
    report.checks.thirdPartyNotices = { pass: true, output: noticesRes.stdout.trim() };

    // 1) Build web + sync extension webview + compile extension + build CLI.
    const viteBin = path.join(REPO_ROOT, "node_modules/vite/bin/vite.js");
    const buildWeb = await runCmd(process.execPath, [viteBin, "build"], {
      env: { ...process.env, VITE_SUPABASE_URL: "", VITE_SUPABASE_ANON_KEY: "" },
    });
    if (buildWeb.code !== 0)
      throw new Error(`Web build failed:\n${buildWeb.stderr || buildWeb.stdout}`);

    const syncWebview = await runCmd(process.execPath, [
      path.join(REPO_ROOT, "scripts/sync-extension-webview-dist.mjs"),
    ]);
    if (syncWebview.code !== 0) {
      throw new Error(
        `sync-extension-webview-dist failed:\n${syncWebview.stderr || syncWebview.stdout}`,
      );
    }

    await rm(path.join(EXT_DIR, "out"), { recursive: true, force: true });
    const tscBin = resolveExtensionTscPath();
    const compileExt = await runCmd(process.execPath, [tscBin, "-p", "."], { cwd: EXT_DIR });
    if (compileExt.code !== 0) {
      throw new Error(`extension:compile failed:\n${compileExt.stderr || compileExt.stdout}`);
    }

    const buildCli = await runCmd(process.execPath, [
      viteBin,
      "build",
      "--config",
      path.join(REPO_ROOT, "cli/vite.config.ts"),
    ]);
    if (buildCli.code !== 0) {
      throw new Error(`cli:build failed:\n${buildCli.stderr || buildCli.stdout}`);
    }

    // 2) vsce ls audit + vsce package RC VSIX using pinned local binary only (never publishes).
    const { audit, bytes } = await packageAuditedVsix({ vsixPath });
    report.checks.vsceLsAudit = audit;
    report.checks.vscePackage = { pass: true, path: vsixPath, bytes };

    // 3) Open VSX preflight check (read-only).
    const ovsxRes = await runCmd(process.execPath, [
      path.join(REPO_ROOT, "scripts/ovsx-preflight.mjs"),
    ]);
    if (ovsxRes.code !== 0) {
      throw new Error(`ovsx-preflight failed:\n${ovsxRes.stderr || ovsxRes.stdout}`);
    }
    report.checks.ovsxPreflight = { pass: true, output: ovsxRes.stdout.trim() };

    // 4) Standalone CLI smoke in an isolated temp dir outside any node_modules tree.
    const cliEntry = path.join(REPO_ROOT, "dist-cli/huefy.mjs");
    const rcCliCopy = path.join(outputDir, `huefy-cli-${version}.mjs`);
    await copyFile(cliEntry, rcCliCopy);

    const isolatedCliPath = path.join(tempCliDir, `huefy-cli-${version}.mjs`);
    await copyFile(rcCliCopy, isolatedCliPath);

    const helpRes = await runCmd(process.execPath, [isolatedCliPath, "--help"], {
      cwd: tempCliDir,
    });
    if (
      helpRes.code !== 0 ||
      !helpRes.stdout.includes("huefy export") ||
      !helpRes.stdout.includes("huefy install")
    ) {
      throw new Error(
        `Isolated standalone CLI --help failed: code=${helpRes.code}\n${helpRes.stdout}\n${helpRes.stderr}`,
      );
    }

    const formatResults = {};
    for (const fmt of CLI_FORMATS) {
      const fmtDir = path.join(tempCliDir, `out-${fmt}`);
      const exportRes = await runCmd(
        process.execPath,
        [isolatedCliPath, "export", "--default", "--format", fmt, "--out", fmtDir],
        { cwd: tempCliDir },
      );
      if (exportRes.code !== 0) {
        throw new Error(
          `Isolated standalone CLI export --default --format ${fmt} failed:\n${exportRes.stderr || exportRes.stdout}`,
        );
      }
      const produced = await readdir(fmtDir);
      if (produced.length === 0) {
        throw new Error(`CLI export --default --format ${fmt} wrote 0 files`);
      }
      for (const file of produced) {
        const info = await stat(path.join(fmtDir, file));
        if (info.size === 0) {
          throw new Error(`CLI export --format ${fmt} produced empty file ${file}`);
        }
      }
      formatResults[fmt] = produced.sort();
    }
    report.checks.cliSmoke = {
      pass: true,
      isolatedStandalone: true,
      helpExitCode: helpRes.code,
      formats: formatResults,
    };

    // 5) Compute SHA-256 manifest + release notes draft.
    const artifactPaths = [vsixPath, rcCliCopy];
    const shaLines = [];
    for (const artifactPath of artifactPaths) {
      const { sha256, bytes } = await sha256File(artifactPath);
      const filename = path.basename(artifactPath);
      report.artifacts.push({ filename, sha256, bytes });
      shaLines.push(`${sha256}  ${filename}`);
    }

    const shaManifestPath = path.join(outputDir, "SHA256SUMS.txt");
    await writeFile(shaManifestPath, `${shaLines.join("\n")}\n`, "utf8");

    const releaseNotesPath = path.join(outputDir, "RELEASE_NOTES_DRAFT.md");
    const releaseNotes = [
      `# Huefy v${version} Release Candidate`,
      "",
      `Generated: ${report.generatedAt}`,
      `Source Tree SHA-256: \`${sourceTreeSha256}\` (${sourceFileCount} non-ignored files)`,
      "",
      "## Artifacts",
      ...report.artifacts.map(
        (a) => `- \`${a.filename}\` (${(a.bytes / 1024).toFixed(1)} KiB) — \`sha256:${a.sha256}\``,
      ),
      "",
      "## Verification Summary",
      `- VSIX file audit (\`vsce ls\`): PASS (${audit.totalFiles} files, 0 forbidden files, 0 sourcemaps)`,
      "- Third-party license notices (`scripts/generate-third-party-notices.mjs --check`): PASS",
      "- Open VSX preflight (`scripts/ovsx-preflight.mjs`): PASS",
      `- CLI \`dist-cli/huefy.mjs\` smoke (\`--help\` + \`export --default\`): PASS (${CLI_FORMATS.length} formats verified)`,
      "- Production deploy resilience: static OG falls back cleanly when backend is paused/unconfigured; `/og/theme/:id` rewrites to canonical detail route.",
      "- Supabase backend hardening: server-verified unique creator handles (`creator_handles`), serialized transactional rate-limit locks on `publish_theme` / `toggle_theme_like` / `increment_install`.",
      "",
    ].join("\n");
    await writeFile(releaseNotesPath, releaseNotes, "utf8");

    report.status = "PASS";
    await writeFile(
      path.join(outputDir, "rc-manifest.json"),
      JSON.stringify(report, null, 2),
      "utf8",
    );
  } finally {
    await rm(tempCliDir, { recursive: true, force: true }).catch(() => {});
  }

  return report;
};

if (isDirectEntry(import.meta.url)) {
  buildReleaseCandidate()
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
    })
    .catch((error) => {
      console.error(
        `build-rc=FAIL ${error instanceof Error ? error.stack || error.message : String(error)}`,
      );
      process.exit(1);
    });
}
