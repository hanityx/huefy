import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { isDirectEntry as isOgDirectEntry } from "../../../scripts/build-static-theme-og.mjs";
import { auditVsixFileList, computeSourceTreeSha256 } from "../../../scripts/release/build-rc.mjs";
import { evaluateSizeReport } from "../../../scripts/report-dist-size.mjs";
import { getExtensionWebviewBuildSpec } from "../../../scripts/sync-extension-webview-dist.mjs";
import {
  buildFeedHref,
  buildStudioHref,
  parseProductRoute,
} from "../../../src/shared/infra/productRoute";
import { EXTENSION_DISPLAY_LOCALES } from "../../../src/shared/model/i18n/types";
import { normalizeViteBase } from "../../../vite.config";

const tempDirs: string[] = [];
const makeTempDir = (prefix: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("release, packaging, and build contracts", () => {
  it("uses canonical pathToFileURL direct-entry guard for build-static-theme-og.mjs", () => {
    const spaced = path.resolve("/tmp/huefy space path/build-static-theme-og.mjs");
    expect(isOgDirectEntry(pathToFileURL(spaced).href, spaced)).toBe(true);
    expect(isOgDirectEntry(pathToFileURL(spaced).href, "/tmp/different.mjs")).toBe(false);

    const spacedRoot = makeTempDir("huefy space test ");
    const scriptsDir = path.join(spacedRoot, "scripts");
    const outDir = path.join(spacedRoot, "og-out");
    mkdirSync(scriptsDir, { recursive: true });
    cpSync(
      path.resolve("scripts/build-static-theme-og.mjs"),
      path.join(scriptsDir, "build-static-theme-og.mjs"),
    );
    cpSync(path.resolve("scripts/load-local-env.mjs"), path.join(scriptsDir, "load-local-env.mjs"));
    cpSync(
      path.resolve("scripts/supabase-live-smoke-diagnostics.mjs"),
      path.join(scriptsDir, "supabase-live-smoke-diagnostics.mjs"),
    );

    const res = spawnSync(
      process.execPath,
      [
        path.join(scriptsDir, "build-static-theme-og.mjs"),
        "--fixture-sample",
        "--out-dir",
        outDir,
        "--site-url",
        "https://huefy.tech",
      ],
      { cwd: spacedRoot, encoding: "utf8" },
    );
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('"staticThemeOg": "PASS"');
    const manifest = JSON.parse(readFileSync(path.join(outDir, "manifest.json"), "utf8"));
    expect(manifest.themes).toHaveLength(1);

    const src = readFileSync("scripts/build-static-theme-og.mjs", "utf8");
    expect(src).not.toContain("`file://${process.argv[1]}`");
    expect(src).toContain("pathToFileURL");
  });

  const nlsFiles = EXTENSION_DISPLAY_LOCALES.flatMap((locale) => {
    const suffix = locale === "en" ? "" : "." + locale.toLowerCase();
    return [`package.nls${suffix}.json`, `l10n/bundle.l10n${suffix}.json`];
  });
  const requiredVsixFiles = [
    "package.json",
    "out/extension.js",
    "dist/index.html",
    ...nlsFiles,
    "node_modules/jsonc-parser/package.json",
    "node_modules/jsonc-parser/LICENSE.md",
    "node_modules/jsonc-parser/lib/umd/main.js",
    "node_modules/jsonc-parser/lib/umd/impl/edit.js",
    "node_modules/jsonc-parser/lib/umd/impl/format.js",
    "node_modules/jsonc-parser/lib/umd/impl/parser.js",
    "node_modules/jsonc-parser/lib/umd/impl/scanner.js",
    "node_modules/jsonc-parser/lib/umd/impl/string-intern.js",
  ];

  it.each(
    [
      ["package.nls.qaa.json"],
      ["l10n/bundle.l10n.qaa.json"],
      ["package.nls.qaa.json", "l10n/bundle.l10n.qaa.json"],
      ["package.nls.zh-CN.json"],
    ].map((files) => ({ files })),
  )("rejects unregistered, partial or wrong-case resource: $files", ({ files }) => {
    expect(auditVsixFileList([...requiredVsixFiles, ...files])).toMatchObject({
      ok: false,
      requiredPresent: { localization: false },
      unexpectedLocaleFiles: files,
    });
  });

  it("requires the exact packaged jsonc-parser runtime", () => {
    expect(auditVsixFileList([...requiredVsixFiles, "README.md"])).toMatchObject({
      ok: true,
      forbidden: [],
      requiredPresent: { jsoncParser: true },
      missingJsoncParserFiles: [],
    });
  });

  it.each(requiredVsixFiles.filter((file) => file.startsWith("node_modules/")))(
    "rejects a VSIX without %s",
    (missing) => {
      expect(auditVsixFileList(requiredVsixFiles.filter((file) => file !== missing))).toMatchObject(
        {
          ok: false,
          forbidden: [],
          requiredPresent: { jsoncParser: false },
          missingJsoncParserFiles: [missing],
        },
      );
    },
  );

  it.each(nlsFiles)("rejects a VSIX without localization resource %s", (missing) => {
    expect(auditVsixFileList(requiredVsixFiles.filter((file) => file !== missing))).toMatchObject({
      ok: false,
      requiredPresent: { localization: false },
      missingLocaleFiles: [missing],
    });
  });

  it("rejects unexpected dependency payloads and other forbidden files", () => {
    const unexpected = [
      "node_modules/other-package/index.js",
      "node_modules/jsonc-parser/lib/umd/impl/extra.js",
      "node_modules/jsonc-parser/lib/umd/main.js.map",
      "node_modules/jsonc-parser/lib/esm/main.js",
      "node_modules/jsonc-parser/lib/umd/impl/../main.js",
      "node_modules\\jsonc-parser\\lib\\umd\\main.js",
      ".env.local",
      "out/extension.js.map",
    ];
    expect(auditVsixFileList([...requiredVsixFiles, ...unexpected])).toMatchObject({
      ok: false,
      forbidden: unexpected.map((file) => expect.objectContaining({ file })),
    });
  });

  it("stops CI before packaging a rejected list and discards stale artifacts", () => {
    const root = makeTempDir("huefy CI ");
    const ext = path.join(root, "extensions/vscode");
    const vsce = path.join(root, "node_modules/@vscode/vsce");
    mkdirSync(ext, { recursive: true });
    mkdirSync(vsce, { recursive: true });
    cpSync("scripts/release", path.join(root, "scripts/release"), { recursive: true });
    mkdirSync(path.join(root, "src/shared/model/i18n"), { recursive: true });
    cpSync("src/shared/model/i18n/types.ts", path.join(root, "src/shared/model/i18n/types.ts"));

    const staged = [...requiredVsixFiles, "node_modules/foreign/index.js"].join("\r\n");
    writeFileSync(path.join(ext, "staged.txt"), staged);
    writeFileSync(
      path.join(vsce, "vsce"),
      [
        'const fs = require("node:fs");',
        'if (process.argv[2] === "ls") process.stdout.write(fs.readFileSync("staged.txt"));',
        'else fs.writeFileSync("package.called", "yes");',
      ].join("\n"),
    );

    const vsix = path.join(root, "huefy-Linux.vsix");
    const manifest = path.join(root, "ci-manifest-Linux.json");
    for (const file of [vsix, manifest]) writeFileSync(file, "stale");
    const result = spawnSync(process.execPath, ["scripts/release/build-ci-candidate.mjs"], {
      cwd: root,
      env: { ...process.env, RUNNER_OS: "Linux", HUEFY_CI_OUT: root },
      encoding: "utf8",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("vsce ls audit failed:");
    expect(result.stderr).toContain("node_modules/foreign/index.js");
    expect(readFileSync(path.join(root, "vsce-ls-Linux.txt"), "utf8")).toBe(staged);
    expect(existsSync(path.join(ext, "package.called"))).toBe(false);
    expect(existsSync(vsix)).toBe(false);
    expect(existsSync(manifest)).toBe(false);
  });

  it("forbids unpinned npx vsce fallback in build-rc.mjs", () => {
    const buildRcSrc = readFileSync("scripts/release/build-rc.mjs", "utf8");
    expect(buildRcSrc).not.toContain('npx",');
    expect(buildRcSrc).not.toContain('@vscode/vsce"');
    expect(buildRcSrc).toContain("resolvePinnedVscePath");
    expect(buildRcSrc).toContain("resolveExtensionTscPath");
  });

  it("computes a deterministic sourceTreeSha256 across tracked and untracked non-ignored files", async () => {
    const cwd = makeTempDir("huefy source tree ");
    execFileSync("git", ["init", "-q"], { cwd });
    writeFileSync(path.join(cwd, ".gitignore"), "dist/\n");
    writeFileSync(path.join(cwd, "tracked.ts"), "original");
    execFileSync("git", ["add", ".gitignore", "tracked.ts"], { cwd });
    const untracked = path.join(cwd, "new file.ts");
    writeFileSync(untracked, "new");
    const first = await computeSourceTreeSha256(cwd);
    expect(first.sourceTreeSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(first.sourceFileCount).toBe(3);
    mkdirSync(path.join(cwd, "dist"));
    writeFileSync(path.join(cwd, "dist", "bundle.js"), "ignored");
    expect(await computeSourceTreeSha256(cwd)).toEqual(first);
    writeFileSync(untracked, "edited");
    const second = await computeSourceTreeSha256(cwd);
    expect(second.sourceTreeSha256).not.toBe(first.sourceTreeSha256);
    writeFileSync(path.join(cwd, "tracked.ts"), "changed");
    expect((await computeSourceTreeSha256(cwd)).sourceTreeSha256).not.toBe(second.sourceTreeSha256);
  });

  it("uses portable Node build scripts, keeps check scripts offline-safe, and pins @vscode/vsce locally", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
      scripts: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(pkg.scripts.build).not.toContain("bash");
    expect(pkg.scripts.build).not.toContain("with-nvm");
    expect(pkg.devDependencies["@vscode/vsce"]).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.scripts["extension:package"]).not.toContain("npx @vscode/vsce");
    expect(pkg.scripts["extension:package"]).toContain("@vscode/vsce");
    expect(pkg.scripts.check).toContain("npm run test");
    expect(pkg.scripts["check:full"]).toContain("npm run check");
    expect(pkg.scripts["check:full"]).not.toContain("test:api");
    expect(pkg.scripts["og:static:fixture-smoke"]).toContain("--fixture-sample");

    const webviewSpec = getExtensionWebviewBuildSpec();
    expect(webviewSpec.command).toBe(process.execPath);
    expect(webviewSpec.args[0]).toMatch(/vite\.js$/);
    expect(webviewSpec.args.slice(1)).toEqual([
      "build",
      path.resolve("src/webview"),
      "--config",
      path.resolve("vite.config.ts"),
      "--outDir",
      path.resolve("extensions/vscode/dist"),
      "--emptyOutDir",
    ]);
    expect(webviewSpec.env.HUEFY_EXTENSION_WEBVIEW).toBe("1");
    expect(webviewSpec.env.HUEFY_VITE_BASE).toBe("./");
    expect(webviewSpec.env.VITE_SUPABASE_URL).toBe("");
  });

  it("normalizes Vite subpath base and routes cleanly under /huefy/", () => {
    expect(normalizeViteBase(undefined)).toBe("/");
    expect(normalizeViteBase("./")).toBe("./");
    expect(normalizeViteBase("/huefy")).toBe("/huefy/");
    expect(normalizeViteBase("huefy/")).toBe("/huefy/");

    expect(buildFeedHref("/huefy")).toBe("/huefy/themes");
    expect(buildStudioHref("abc", "/huefy")).toBe("/huefy/studio?recipe=abc");
    expect(parseProductRoute({ pathname: "/huefy/" }, "/huefy")).toEqual({ variant: "feed" });
    expect(parseProductRoute({ pathname: "/huefy/studio" }, "/huefy")).toEqual({
      variant: "studio",
    });
    expect(parseProductRoute({ pathname: "/huefy/theme/titanium-ice" }, "/huefy")).toEqual({
      variant: "theme",
      themeId: "titanium-ice",
    });
  });

  it("enforces dist and VSIX size budgets in scripts/report-dist-size.mjs", async () => {
    const dir = makeTempDir("huefy-size-");
    const distDir = path.join(dir, "dist");
    const vsixPath = path.join(dir, "huefy-0.1.0.vsix");
    mkdirSync(distDir, { recursive: true });
    writeFileSync(path.join(distDir, "index.js"), "x".repeat(1024));
    writeFileSync(vsixPath, "y".repeat(2048));

    const okReport = await evaluateSizeReport({
      cwd: dir,
      distDir,
      vsixPath,
      distBudgetBytes: 4096,
      vsixBudgetBytes: 4096,
      requireVsix: true,
    });
    expect(okReport.ok).toBe(true);
    expect(okReport.vsixBytes).toBe(2048);

    const overBudget = await evaluateSizeReport({
      cwd: dir,
      distDir,
      vsixPath,
      distBudgetBytes: 512,
      vsixBudgetBytes: 1024,
      requireVsix: true,
    });
    expect(overBudget.ok).toBe(false);
    expect(overBudget.failures).toHaveLength(2);
  });
});
