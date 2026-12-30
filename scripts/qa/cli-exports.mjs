import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { validateByTargetId, validateCrossTargetConsistency } from "./export-validators.mjs";
import {
  buildFixtureSurfaceExpectation,
  exportTargets,
  parityTargets,
  targetIdFromFilename,
  terminalTargets,
} from "./export-targets.mjs";

const execFileAsync = promisify(execFile);

const canonicalizeJson = (value) => {
  if (Array.isArray(value)) return value.map(canonicalizeJson);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = canonicalizeJson(value[key]);
    }
    return out;
  }
  return value;
};

const normalizeTextContent = (text) =>
  String(text ?? "")
    .replace(/\r\n/g, "\n")
    .trim();

const startMockSupabaseRpcServer = async (rows) => {
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
        if (pathname.endsWith("/rest/v1/rpc/theme_detail")) {
          const match = rows.filter((r) => r.id === body.theme);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(match));
          return;
        }
        if (pathname.endsWith("/rest/v1/rpc/themes_by_handle")) {
          const match = rows.filter((r) => r.handle === body.profile_handle);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(match));
          return;
        }
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Not found" }));
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
    });
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
};

const themeToRecipeOverrides = (theme) => {
  if (!theme?.ui || !theme?.tokens) return null;
  return {
    background: theme.ui.background,
    foreground: theme.ui.foreground,
    selection: theme.ui.selection,
    activeLine: theme.ui.activeLine,
    keyword: theme.tokens.keyword.color,
    string: theme.tokens.string.color,
    number: theme.tokens.number.color,
    comment: theme.tokens.comment.color,
    type: theme.tokens.type.color,
    function: theme.tokens.function.color,
    variable: theme.tokens.variable.color,
    operator: theme.tokens.operator.color,
    property: theme.tokens.property.color,
    error: theme.tokens.error.color,
  };
};

const compareWebVsCliMode = ({ mode, webResults, cliTargets, issues }) => {
  for (const targetId of parityTargets) {
    const webEntry = webResults?.[targetId];
    const cliEntry = cliTargets?.[targetId];
    if (!webEntry?.parsed || typeof webEntry.content !== "string") {
      issues.push(`web-vs-cli-${mode}(${targetId}): missing Web artifact`);
      continue;
    }
    if (!cliEntry?.parsed || typeof cliEntry.content !== "string") {
      issues.push(`web-vs-cli-${mode}(${targetId}): missing CLI artifact`);
      continue;
    }

    if (targetId === "vscodejson" || targetId === "windowsterminal" || targetId === "zed") {
      const webCanonical = JSON.stringify(canonicalizeJson(JSON.parse(webEntry.content)));
      const cliCanonical = JSON.stringify(canonicalizeJson(JSON.parse(cliEntry.content)));
      if (webCanonical !== cliCanonical) {
        issues.push(
          `web-vs-cli-${mode}(${targetId}): full normalized JSON content diverged between Web download and CLI output (webBytes=${webCanonical.length}, cliBytes=${cliCanonical.length})`,
        );
      }
    } else {
      const webNorm = normalizeTextContent(webEntry.content);
      const cliNorm = normalizeTextContent(cliEntry.content);
      if (webNorm !== cliNorm) {
        issues.push(
          `web-vs-cli-${mode}(${targetId}): full normalized content diverged between Web download and CLI output (webLen=${webNorm.length}, cliLen=${cliNorm.length})`,
        );
      }
    }
  }
};

function checkExportDirectory(directory, label, targets, issues, expectedPalette = null) {
  const missing = new Set(targets);
  for (const filename of fs.readdirSync(directory)) {
    const target = targetIdFromFilename(filename);
    if (!missing.delete(target)) {
      issues.push(`${label}: unexpected or duplicate file ${filename}`);
      continue;
    }
    const content = fs.readFileSync(path.join(directory, filename), "utf8");
    const validation = validateByTargetId(target, content, { expectedPalette });
    issues.push(...validation.issues.map((message) => `${label}(${target}): ${message}`));
  }
  for (const target of missing) issues.push(`${label}: missing ${target} file`);
}

export const runCliExportsVerification = async ({
  cliPath,
  samplesDir,
  webDarkTheme,
  webDarkResults,
  webLightTheme,
  webLightResults,
}) => {
  const issues = [];
  if (!fs.existsSync(cliPath)) {
    return {
      ok: false,
      issues: [`Missing compiled CLI at ${cliPath}. Run npm run cli:build first.`],
      runs: {},
      sampleFiles: [],
    };
  }

  const darkOverrides = themeToRecipeOverrides(webDarkTheme);
  const lightOverrides = themeToRecipeOverrides(webLightTheme);
  if (!darkOverrides) issues.push("cli: missing exact Web Dark theme overrides for parity test");
  if (!lightOverrides) issues.push("cli: missing exact Web Light theme overrides for parity test");

  const mockRows = [
    {
      id: "cli-dark-001",
      handle: "huefy.qa",
      name: webDarkTheme?.name || "Huefy Dark",
      recipe: {
        schema: 1,
        name: webDarkTheme?.name || "Huefy Dark",
        hue: 212,
        mood: "safe",
        appearance: "dark",
        seed: 0x1a2b3c,
        ...(darkOverrides ? { overrides: darkOverrides } : {}),
      },
      install_count: 10,
      like_count: 5,
    },
    {
      id: "cli-light-002",
      handle: "huefy.qa",
      name: webLightTheme?.name || "Huefy Light",
      recipe: {
        schema: 1,
        name: webLightTheme?.name || "Huefy Light",
        hue: 220,
        mood: "safe",
        appearance: "light",
        seed: 0x2b3c4d,
        ...(lightOverrides ? { overrides: lightOverrides } : {}),
      },
      install_count: 8,
      like_count: 4,
    },
  ];

  const mockRpc = await startMockSupabaseRpcServer(mockRows);
  const cliEnv = {
    ...process.env,
    VITE_SUPABASE_URL: mockRpc.origin,
    VITE_SUPABASE_ANON_KEY: "qa-local-anon-key",
  };

  const runs = {};
  const sampleFiles = [];
  const tempBundleDir = fs.mkdtempSync(path.join(os.tmpdir(), "huefy-cli-qa-"));

  try {
    for (const { mode, targetArg, fixtureTheme } of [
      { mode: "dark", targetArg: "cli-dark-001", fixtureTheme: webDarkTheme },
      { mode: "light", targetArg: "cli-light-002", fixtureTheme: webLightTheme },
    ]) {
      const outDir = path.join(samplesDir, `cli-${mode}`);
      fs.rmSync(outDir, { recursive: true, force: true });
      fs.mkdirSync(outDir, { recursive: true });

      await execFileAsync(
        process.execPath,
        [cliPath, "install", targetArg, "--format", "all", "--out", outDir],
        { env: cliEnv, encoding: "utf8", timeout: 15_000 },
      );

      const emittedFiles = fs.readdirSync(outDir).sort();
      const targetResults = {};
      const fixtureSurface = buildFixtureSurfaceExpectation(fixtureTheme);

      for (const filename of emittedFiles) {
        const targetId = targetIdFromFilename(filename);
        if (!targetId) {
          issues.push(`cli-${mode}: unrecognized emitted file "${filename}"`);
          continue;
        }
        const filePath = path.join(outDir, filename);
        const content = fs.readFileSync(filePath, "utf8");
        const validation = validateByTargetId(targetId, content, {
          expectedTheme: fixtureTheme,
          expectedPalette: fixtureSurface,
        });
        targetResults[targetId] = {
          ok: validation.ok,
          filename,
          filePath,
          bytes: Buffer.byteLength(content, "utf8"),
          issues: validation.issues,
          parsed: validation.parsed,
          content,
        };
        sampleFiles.push({ mode: `cli-${mode}`, target: targetId, filePath });
        if (!validation.ok) {
          issues.push(...validation.issues.map((m) => `cli-${mode}: ${m}`));
        }
      }

      for (const reqTarget of parityTargets) {
        if (!targetResults[reqTarget]) {
          issues.push(`cli-${mode}: --format all did not emit "${reqTarget}"`);
        }
      }

      const consistency = validateCrossTargetConsistency(targetResults);
      if (!consistency.ok) {
        issues.push(...consistency.issues.map((m) => `cli-${mode}: ${m}`));
      }

      runs[mode] = {
        ok: issues.filter((i) => i.startsWith(`cli-${mode}:`)).length === 0,
        emittedCount: emittedFiles.length,
        targets: targetResults,
        consistency,
      };
    }

    // Single-format stdout must be a usable file without a bundle header.
    const darkFixtureSurface = buildFixtureSurfaceExpectation(webDarkTheme);
    for (const { cliFormat, targetId } of exportTargets) {
      const singleDir = path.join(tempBundleDir, `single-${cliFormat}`);
      await execFileAsync(
        process.execPath,
        [cliPath, "install", "cli-dark-001", "--format", cliFormat, "--out", singleDir],
        { env: cliEnv, encoding: "utf8", timeout: 15_000 },
      );
      const files = fs.readdirSync(singleDir);
      if (files.length !== 1) {
        issues.push(`cli-single(${cliFormat}): expected 1 file, got ${files.length}`);
      } else {
        const content = fs.readFileSync(path.join(singleDir, files[0]), "utf8");
        const val = validateByTargetId(targetId, content, {
          expectedTheme: webDarkTheme,
          expectedPalette: darkFixtureSurface,
        });
        if (!val.ok) {
          issues.push(...val.issues.map((m) => `cli-single(${cliFormat}): ${m}`));
        }
      }

      const { stdout: rawStdout } = await execFileAsync(
        process.execPath,
        [cliPath, "install", "cli-dark-001", "--format", cliFormat],
        { env: cliEnv, encoding: "utf8", timeout: 15_000 },
      );
      if (rawStdout.startsWith("# --- ")) {
        issues.push(`cli-stdout(${cliFormat}): single-target stdout prefixed with "# --- " header`);
      }
      const stdoutVal = validateByTargetId(targetId, rawStdout, {
        expectedTheme: webDarkTheme,
        expectedPalette: darkFixtureSurface,
      });
      if (!stdoutVal.ok) {
        issues.push(...stdoutVal.issues.map((m) => `cli-stdout(${cliFormat}): ${m}`));
      }
    }

    const bundleDir = path.join(tempBundleDir, "bundle");
    await execFileAsync(
      process.execPath,
      [cliPath, "install", "cli-dark-001", "--format", "bundle", "--out", bundleDir],
      { env: cliEnv, encoding: "utf8", timeout: 15_000 },
    );
    checkExportDirectory(bundleDir, "cli-bundle", terminalTargets, issues, darkFixtureSurface);

    // Offline export has no Supabase configuration.
    const offlineDir = path.join(tempBundleDir, "offline-export");
    const offlineEnv = { ...process.env };
    delete offlineEnv.VITE_SUPABASE_URL;
    delete offlineEnv.VITE_SUPABASE_ANON_KEY;
    await execFileAsync(
      process.execPath,
      [cliPath, "export", "--default", "--format", "all", "--out", offlineDir],
      { env: offlineEnv, encoding: "utf8", timeout: 15_000 },
    );
    checkExportDirectory(offlineDir, "cli-offline-export", parityTargets, issues);

    compareWebVsCliMode({
      mode: "dark",
      webResults: webDarkResults,
      cliTargets: runs.dark?.targets,
      issues,
    });
    compareWebVsCliMode({
      mode: "light",
      webResults: webLightResults,
      cliTargets: runs.light?.targets,
      issues,
    });
  } finally {
    fs.rmSync(tempBundleDir, { recursive: true, force: true });
    await mockRpc.close();
  }

  return {
    ok: issues.length === 0,
    issues,
    runs,
    sampleFiles,
  };
};
