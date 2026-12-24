import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const DEFAULT_DIST_BUDGET_BYTES = 14 * 1024 * 1024;
export const DEFAULT_VSIX_BUDGET_BYTES = 1.5 * 1024 * 1024;

export const collectFiles = async (rootDir, cwd = process.cwd()) => {
  const entries = await fs.readdir(rootDir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(fullPath, cwd)));
      continue;
    }

    const stat = await fs.stat(fullPath);
    files.push({
      path: path.relative(cwd, fullPath).split(path.sep).join("/"),
      bytes: stat.size,
    });
  }

  return files;
};

export const formatBytes = (bytes) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
};

const resolveDefaultVsixPath = async (cwd) => {
  const extPkgPath = path.join(cwd, "extensions", "vscode", "package.json");
  try {
    const pkg = JSON.parse(await fs.readFile(extPkgPath, "utf8"));
    if (typeof pkg.name === "string" && typeof pkg.version === "string") {
      return path.join(cwd, "extensions", "vscode", `${pkg.name}-${pkg.version}.vsix`);
    }
  } catch {
    // Fall back to null if extension manifest cannot be read.
  }
  return null;
};

export const evaluateSizeReport = async ({
  cwd = process.cwd(),
  distDir = path.resolve(cwd, "dist"),
  vsixPath,
  distBudgetBytes = DEFAULT_DIST_BUDGET_BYTES,
  vsixBudgetBytes = DEFAULT_VSIX_BUDGET_BYTES,
  requireVsix = false,
} = {}) => {
  const files = await collectFiles(distDir, cwd);
  const distTotalBytes = files.reduce((sum, file) => sum + file.bytes, 0);
  const topFiles = [...files].sort((left, right) => right.bytes - left.bytes).slice(0, 10);

  const resolvedVsixPath = vsixPath
    ? path.resolve(cwd, vsixPath)
    : await resolveDefaultVsixPath(cwd);

  let vsixBytes = null;
  let vsixRelPath = null;
  if (resolvedVsixPath) {
    try {
      const stat = await fs.stat(resolvedVsixPath);
      if (stat.isFile()) {
        vsixBytes = stat.size;
        vsixRelPath = path.relative(cwd, resolvedVsixPath).split(path.sep).join("/");
      }
    } catch {
      // VSIX not packaged yet unless --require-vsix is set.
    }
  }

  const failures = [];
  if (distTotalBytes > distBudgetBytes) {
    failures.push(
      `dist total ${formatBytes(distTotalBytes)} exceeds budget ${formatBytes(distBudgetBytes)}`,
    );
  }
  if (requireVsix && vsixBytes === null) {
    failures.push(`required VSIX not found at ${resolvedVsixPath ?? "extensions/vscode/*.vsix"}`);
  }
  if (vsixBytes !== null && vsixBytes > vsixBudgetBytes) {
    failures.push(
      `VSIX ${vsixRelPath} (${formatBytes(vsixBytes)}) exceeds budget ${formatBytes(vsixBudgetBytes)}`,
    );
  }

  return {
    ok: failures.length === 0,
    distTotalBytes,
    distBudgetBytes,
    topFiles,
    vsixPath: vsixRelPath,
    vsixBytes,
    vsixBudgetBytes,
    failures,
  };
};

const parseCliArgs = (argv) => {
  const opts = {
    json: false,
    requireVsix: false,
    vsixPath: undefined,
    distBudgetBytes: DEFAULT_DIST_BUDGET_BYTES,
    vsixBudgetBytes: DEFAULT_VSIX_BUDGET_BYTES,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") opts.json = true;
    else if (arg === "--require-vsix") opts.requireVsix = true;
    else if (arg === "--vsix" && argv[i + 1]) opts.vsixPath = argv[++i];
    else if (arg === "--dist-budget-bytes" && argv[i + 1]) opts.distBudgetBytes = Number(argv[++i]);
    else if (arg === "--vsix-budget-bytes" && argv[i + 1]) opts.vsixBudgetBytes = Number(argv[++i]);
  }
  return opts;
};

const main = async () => {
  const opts = parseCliArgs(process.argv.slice(2));
  const report = await evaluateSizeReport(opts);

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `dist total: ${formatBytes(report.distTotalBytes)} (budget: ${formatBytes(report.distBudgetBytes)})`,
    );
    for (const file of report.topFiles) {
      console.log(`${formatBytes(file.bytes).padStart(10)}  ${file.path}`);
    }
    if (report.vsixBytes !== null) {
      console.log(
        `vsix total: ${formatBytes(report.vsixBytes)} (budget: ${formatBytes(report.vsixBudgetBytes)})  ${report.vsixPath}`,
      );
    } else {
      console.log("vsix total: not packaged");
    }
    for (const failure of report.failures) {
      console.error(`budget failure: ${failure}`);
    }
  }

  if (!report.ok) {
    process.exitCode = 1;
  }
};

const isDirectEntry =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  main().catch((error) => {
    console.error(`dist size report failed: ${String(error)}`);
    process.exitCode = 1;
  });
}
