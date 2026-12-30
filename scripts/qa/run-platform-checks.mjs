#!/usr/bin/env node

import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { validateByTargetId } from "./export-validators.mjs";
import { exportTargets, targetIdFromFilename } from "./export-targets.mjs";
import { validateWindowsTerminalAgainstOfficialSchema } from "./validators/windows-schema.mjs";

const execFileAsync = promisify(execFile);

const WINDOWS_RESERVED_BASENAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

const makeFixtureRecipe = (name, hue = 212) => ({
  schema: 1,
  name,
  hue,
  mood: "safe",
  appearance: "dark",
  seed: 0x1a2b3c,
});

const parseArgs = (argv) => {
  const args = {
    outputDir: path.join(process.cwd(), "output", "ci", "platform"),
    ajvDir: process.env.HUEFY_AJV_DIR || null,
    wtSchemaPath: process.env.HUEFY_WT_SCHEMA_PATH || null,
    requireWtSchema: process.env.HUEFY_REQUIRE_WT_SCHEMA === "1",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--output-dir" && argv[i + 1]) args.outputDir = path.resolve(argv[++i]);
    else if (token === "--ajv-dir" && argv[i + 1]) args.ajvDir = path.resolve(argv[++i]);
    else if (token === "--wt-schema" && argv[i + 1]) args.wtSchemaPath = path.resolve(argv[++i]);
    else if (token === "--require-wt-schema") args.requireWtSchema = true;
  }
  return args;
};

const runAtomicRenameStressCheck = async (repoRoot, workRoot) => {
  const issues = [];
  const targetDir = path.join(workRoot, "Huefy Settings Dir", "User");
  await fsp.mkdir(targetDir, { recursive: true });
  const targetFile = path.join(targetDir, "settings.json");
  await fsp.writeFile(targetFile, `${JSON.stringify({ initial: true }, null, 2)}\n`, "utf8");

  const compiledAtomicPath = path.join(
    repoRoot,
    "extensions",
    "vscode",
    "out",
    "host",
    "atomicFile.js",
  );
  if (!fs.existsSync(compiledAtomicPath)) {
    return {
      ok: false,
      platform: process.platform,
      targetFile,
      usedProductionWriter: false,
      leftoverTmpCount: 0,
      issues: [
        `Missing compiled production writer at ${compiledAtomicPath}. Run npm run extension:compile first.`,
      ],
    };
  }

  const req = createRequire(import.meta.url);
  const { writeFileAtomic } = req(compiledAtomicPath);
  if (typeof writeFileAtomic !== "function") {
    return {
      ok: false,
      platform: process.platform,
      targetFile,
      usedProductionWriter: false,
      leftoverTmpCount: 0,
      issues: ["Compiled atomicFile.js did not export writeFileAtomic"],
    };
  }

  // Hold a brief concurrent read handle while exercising the REAL compiled production writeFileAtomic.
  const handle = await fsp.open(targetFile, "r");
  const releaseTimer = setTimeout(() => {
    handle.close().catch(() => {});
  }, 60);

  try {
    for (let i = 0; i < 6; i += 1) {
      const payload = `${JSON.stringify({ iteration: i, path: targetFile }, null, 2)}\n`;
      await writeFileAtomic(targetFile, payload);
    }
  } catch (err) {
    issues.push(
      `Production writeFileAtomic under read handle failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    clearTimeout(releaseTimer);
    await handle.close().catch(() => {});
  }

  const finalParsed = JSON.parse(await fsp.readFile(targetFile, "utf8"));
  if (finalParsed.iteration !== 5) {
    issues.push(`Expected final iteration 5, got ${finalParsed.iteration}`);
  }
  const leftovers = (await fsp.readdir(targetDir)).filter((f) => f.endsWith(".tmp"));
  if (leftovers.length > 0) {
    issues.push(`Leaked temp files after production atomic writes: ${leftovers.join(", ")}`);
  }

  return {
    ok: issues.length === 0,
    platform: process.platform,
    targetFile,
    usedProductionWriter: true,
    writerPath: compiledAtomicPath,
    leftoverTmpCount: leftovers.length,
    issues,
  };
};

const runDirectEntrySpacePathCheck = async (repoRoot, workRoot) => {
  const issues = [];
  const results = [];

  // Run direct-entry scripts (including build-static-theme-og into a temp output dir with spaces)
  // to confirm direct-entry guards execute reliably across Windows and macOS paths.
  const ogOutDir = path.join(workRoot, "Space Dir OG", "dist");
  await fsp.mkdir(ogOutDir, { recursive: true });

  const checks = [
    {
      name: "build-static-theme-og.mjs --fixture-sample",
      script: path.join(repoRoot, "scripts", "build-static-theme-og.mjs"),
      args: ["--fixture-sample", "--site-url", "https://huefy.tech/", "--out-dir", ogOutDir],
      expectOutput: (stdout) =>
        stdout.trim().length > 0 && fs.existsSync(path.join(ogOutDir, "manifest.json")),
    },
    {
      name: "ovsx-preflight.mjs",
      script: path.join(repoRoot, "scripts", "ovsx-preflight.mjs"),
      args: [],
      expectOutput: (stdout) => stdout.trim().length > 0,
    },
  ];

  for (const check of checks) {
    if (!fs.existsSync(check.script)) {
      issues.push(`Missing script: ${check.script}`);
      continue;
    }
    try {
      const { stdout, stderr } = await execFileAsync(
        process.execPath,
        [check.script, ...check.args],
        {
          cwd: repoRoot,
          encoding: "utf8",
          timeout: 30_000,
        },
      );
      const producedOutput = check.expectOutput(stdout);
      results.push({
        name: check.name,
        ok: producedOutput,
        stdoutLen: stdout.length,
        stderrLen: stderr.length,
      });
      if (!producedOutput) {
        issues.push(
          `${check.name} exited 0 with empty stdout (possible broken direct-entry guard on ${process.platform})`,
        );
      }
    } catch (err) {
      // Record stdout/stderr explicitly so a failing check is never confused with a silent no-op.
      const stdout = String(err?.stdout ?? "");
      const stderr = String(err?.stderr ?? err?.message ?? "");
      const executed = stdout.trim().length > 0 || stderr.trim().length > 0;
      results.push({
        name: check.name,
        ok: false,
        executed,
        exitCode: err?.code ?? 1,
        stdoutPreview: stdout.slice(0, 300),
        stderrPreview: stderr.slice(0, 300),
      });
      issues.push(`${check.name} exited non-zero: ${(stderr || stdout).slice(0, 200)}`);
    }
  }

  return { ok: issues.length === 0, results, issues };
};

const main = async () => {
  const args = parseArgs(process.argv.slice(2));
  const repoRoot = process.cwd();
  const cliPath = path.join(repoRoot, "dist-cli", "huefy.mjs");
  if (!fs.existsSync(cliPath)) {
    throw new Error(`Missing built CLI at ${cliPath}. Run npm run cli:build first.`);
  }

  fs.mkdirSync(args.outputDir, { recursive: true });
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "huefy platform qa "));
  const issues = [];

  try {
    // 1. CLI export --out with spaces and OS-native separators (backslashes on Windows)
    const spacedOutDir = path.join(tempRoot, "Huefy Export With Spaces", "Sub Folder");
    const offlineEnv = { ...process.env };
    delete offlineEnv.VITE_SUPABASE_URL;
    delete offlineEnv.VITE_SUPABASE_ANON_KEY;

    await execFileAsync(
      process.execPath,
      [cliPath, "export", "--default", "--format", "all", "--out", spacedOutDir],
      { env: offlineEnv, encoding: "utf8", timeout: 20_000 },
    );
    const spacedFiles = fs.readdirSync(spacedOutDir).sort();
    const expectedAllCount = exportTargets.length;
    const spacedCheck = {
      ok: spacedFiles.length === expectedAllCount,
      outDir: spacedOutDir,
      fileCount: spacedFiles.length,
      files: spacedFiles,
    };
    if (spacedFiles.length !== expectedAllCount) {
      issues.push(
        `spaced-out-dir: expected ${expectedAllCount} exported files, got ${spacedFiles.length}`,
      );
    }

    // 2. CRLF-safe parsing: CRLF recipe JSON input + CRLF line endings on all exported target files
    const crlfRecipePath = path.join(tempRoot, "crlf recipe input.json");
    const crlfRecipeText =
      "\uFEFF" +
      JSON.stringify(makeFixtureRecipe("CRLF Harbor", 198), null, 2).replace(/\n/g, "\r\n") +
      "\r\n";
    fs.writeFileSync(crlfRecipePath, crlfRecipeText, "utf8");

    const crlfOutDir = path.join(tempRoot, "crlf-export-out");
    await execFileAsync(
      process.execPath,
      [cliPath, "export", crlfRecipePath, "--format", "all", "--out", crlfOutDir],
      { env: offlineEnv, encoding: "utf8", timeout: 20_000 },
    );

    const crlfFiles = fs.readdirSync(crlfOutDir).sort();
    const crlfTargetResults = {};
    let windowsTerminalSchemeObj = null;

    for (const filename of crlfFiles) {
      const targetId = targetIdFromFilename(filename);
      if (!targetId) {
        issues.push(`crlf-export: unrecognized filename ${filename}`);
        continue;
      }
      const rawContent = fs.readFileSync(path.join(crlfOutDir, filename), "utf8");
      const crlfContent = rawContent.replace(/\r?\n/g, "\r\n");
      const val = validateByTargetId(targetId, crlfContent);
      crlfTargetResults[targetId] = { ok: val.ok, issues: val.issues };
      if (!val.ok) {
        issues.push(...val.issues.map((m) => `crlf-validate(${targetId}): ${m}`));
      }
      if (targetId === "windowsterminal") {
        windowsTerminalSchemeObj = JSON.parse(rawContent);
      }
    }

    // 3. CLI export edge cases: non-ASCII distinct names (`한강`, `노을`) and Windows reserved device names (`NUL`, `CON`)
    const edgeFixtureDir = path.join(tempRoot, "edge-fixtures");
    const edgeOutDir = path.join(tempRoot, "edge-out");
    fs.mkdirSync(edgeFixtureDir, { recursive: true });
    fs.mkdirSync(edgeOutDir, { recursive: true });

    const hangangPath = path.join(edgeFixtureDir, "hangang.json");
    const noeulPath = path.join(edgeFixtureDir, "noeul.json");
    const nulPath = path.join(edgeFixtureDir, "nul-theme.json");
    const conPath = path.join(edgeFixtureDir, "con-theme.json");

    fs.writeFileSync(hangangPath, JSON.stringify(makeFixtureRecipe("한강", 210), null, 2), "utf8");
    fs.writeFileSync(noeulPath, JSON.stringify(makeFixtureRecipe("노을", 18), null, 2), "utf8");
    fs.writeFileSync(nulPath, JSON.stringify(makeFixtureRecipe("NUL", 150), null, 2), "utf8");
    fs.writeFileSync(conPath, JSON.stringify(makeFixtureRecipe("CON", 260), null, 2), "utf8");

    await execFileAsync(
      process.execPath,
      [cliPath, "export", hangangPath, "--format", "vscode", "--out", edgeOutDir],
      { env: offlineEnv, encoding: "utf8", timeout: 20_000 },
    );
    const afterHangang = fs.readdirSync(edgeOutDir).sort();

    await execFileAsync(
      process.execPath,
      [cliPath, "export", noeulPath, "--format", "vscode", "--out", edgeOutDir],
      { env: offlineEnv, encoding: "utf8", timeout: 20_000 },
    );
    const afterNoeul = fs.readdirSync(edgeOutDir).sort();
    const nonAsciiDistinctOk = afterNoeul.length === 2;
    if (!nonAsciiDistinctOk) {
      issues.push(
        `non-ascii-collision: exporting "한강" then "노을" into same dir produced ${afterNoeul.length} file(s) (${afterNoeul.join(", ")}) instead of 2 distinct files`,
      );
    }

    // Verify silent overwrite is refused with explicit diagnostic and unchanged bytes
    const hangangOutPath = path.join(edgeOutDir, afterHangang[0]);
    const originalHangangBytes = fs.readFileSync(hangangOutPath);
    let overwriteRefusedOk = false;
    let overwriteDiagnostic = "";
    try {
      await execFileAsync(
        process.execPath,
        [cliPath, "export", hangangPath, "--format", "vscode", "--out", edgeOutDir],
        { env: offlineEnv, encoding: "utf8", timeout: 20_000 },
      );
      issues.push("overwrite-guard: CLI silently overwrote existing export without --overwrite");
    } catch (err) {
      overwriteDiagnostic = `${String(err?.stderr ?? "")}\n${String(err?.stdout ?? "")}`.trim();
      const hasExpectedDiag = /refusing to overwrite|already exists|--overwrite/i.test(
        overwriteDiagnostic,
      );
      const afterRefusedBytes = fs.readFileSync(hangangOutPath);
      const bytesUnchanged = Buffer.compare(originalHangangBytes, afterRefusedBytes) === 0;
      overwriteRefusedOk = hasExpectedDiag && bytesUnchanged;
      if (!hasExpectedDiag) {
        issues.push(
          `overwrite-guard: unexpected error instead of overwrite refusal: ${overwriteDiagnostic.slice(0, 200)}`,
        );
      }
      if (!bytesUnchanged) {
        issues.push("overwrite-guard: existing file bytes were mutated during refused export");
      }
    }
    await execFileAsync(
      process.execPath,
      [cliPath, "export", hangangPath, "--format", "vscode", "--out", edgeOutDir, "--overwrite"],
      { env: offlineEnv, encoding: "utf8", timeout: 20_000 },
    );

    const reservedOutDir = path.join(tempRoot, "reserved-out");
    fs.mkdirSync(reservedOutDir, { recursive: true });
    await execFileAsync(
      process.execPath,
      [cliPath, "export", nulPath, "--format", "all", "--out", reservedOutDir],
      { env: offlineEnv, encoding: "utf8", timeout: 20_000 },
    );
    await execFileAsync(
      process.execPath,
      [cliPath, "export", conPath, "--format", "all", "--out", reservedOutDir],
      { env: offlineEnv, encoding: "utf8", timeout: 20_000 },
    );
    const reservedFiles = fs.readdirSync(reservedOutDir).sort();
    const badReserved = reservedFiles.filter((file) => WINDOWS_RESERVED_BASENAME_RE.test(file));
    if (badReserved.length > 0) {
      issues.push(
        `windows-reserved-names: emitted unsafe device basename(s): ${badReserved.join(", ")}`,
      );
    }

    // 4. Official Microsoft Windows Terminal JSON Schema validation
    const wtSchemaCheck = windowsTerminalSchemeObj
      ? await validateWindowsTerminalAgainstOfficialSchema({
          schemeObj: windowsTerminalSchemeObj,
          ajvDir: args.ajvDir,
          wtSchemaPath: args.wtSchemaPath,
          requireWtSchema: args.requireWtSchema,
        })
      : { ok: false, status: "missing-scheme", issues: ["No Windows Terminal scheme generated"] };
    if (!wtSchemaCheck.ok) {
      issues.push(...wtSchemaCheck.issues.map((m) => `wt-schema: ${m}`));
    }

    // 5. Real production writeFileAtomic under concurrent read-handle contention in spaced settings path
    const atomicRenameCheck = await runAtomicRenameStressCheck(repoRoot, tempRoot);
    if (!atomicRenameCheck.ok) {
      issues.push(...atomicRenameCheck.issues.map((m) => `atomic-rename: ${m}`));
    }

    // 6. Direct-entry script execution check
    const directEntryCheck = await runDirectEntrySpacePathCheck(repoRoot, tempRoot);
    if (!directEntryCheck.ok) {
      issues.push(...directEntryCheck.issues.map((m) => `direct-entry: ${m}`));
    }

    const report = {
      generatedAt: new Date().toISOString(),
      platform: process.platform,
      arch: process.arch,
      nodeVersion: process.version,
      passed: issues.length === 0,
      issues,
      checks: {
        spacedOutDir: spacedCheck,
        crlfTargets: crlfTargetResults,
        edgeNames: {
          ok: nonAsciiDistinctOk && overwriteRefusedOk && badReserved.length === 0,
          overwriteRefusedOk,
          afterHangang,
          afterNoeul,
          reservedFilesCount: reservedFiles.length,
          badReserved,
        },
        windowsTerminalOfficialSchema: wtSchemaCheck,
        atomicRename: atomicRenameCheck,
        directEntryScripts: directEntryCheck,
      },
    };

    const reportPath = path.join(args.outputDir, "platform-checks-report.json");
    fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(JSON.stringify(report, null, 2));
    if (!report.passed) {
      process.exitCode = 1;
    }
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
};

const isDirectEntry = () => {
  if (!process.argv[1]) return false;
  return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
};

if (isDirectEntry()) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
