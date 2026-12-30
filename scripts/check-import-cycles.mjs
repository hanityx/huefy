import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildImportGraph,
  findImportCycles,
  formatImportCycle,
  listSourceFiles,
} from "./importCycleGuard.mjs";

export const IMPORT_RULES = [
  {
    name: "shared must not import screens",
    from: /^src\/shared\//,
    to: /^src\/(app|features|extension)\//,
  },
  {
    name: "features must not import screens",
    from: /^src\/features\//,
    to: /^src\/(app|extension)\//,
  },
  {
    name: "model and domain are pure",
    from: /^src\/shared\/(model|domain)\//,
    to: /^src\/shared\/(infra|ui|targets)\//,
  },
  {
    name: "model does not import domain",
    from: /^src\/shared\/model\//,
    to: /^src\/shared\/domain\//,
  },
  {
    name: "only protocol is shared with the host",
    from: /^(src|cli|api)\//,
    to: /^extensions\/vscode\/src\/(?!protocol\/)/,
  },
  {
    name: "the host does not import the web app",
    from: /^extensions\/vscode\/src\//,
    to: /^src\//,
  },
  {
    name: "protocol is the bottom of the host",
    from: /^extensions\/vscode\/src\/protocol\//,
    to: /^extensions\/vscode\/src\/(host|controllers|themeArtifacts)\//,
  },
  {
    name: "api and cli must not import screens",
    from: /^(api|cli)\//,
    to: /^src\/(app|features|extension)\//,
  },
  {
    name: "app only lazy-loads extension from LandingRoot",
    from: /^src\/app\//,
    to: /^src\/extension\//,
    exceptFrom: (fromPath) => fromPath === "src/app/LandingRoot.tsx",
  },
  {
    name: "extension must not import app",
    from: /^src\/extension\//,
    to: /^src\/app\//,
  },
  {
    name: "gallery must not import builder",
    from: /^src\/features\/gallery\//,
    to: /^src\/features\/builder\//,
  },
];

export const ALLOWLIST = new Set([]);

const toPosix = (filePath) => filePath.split(path.sep).join("/");

const inferTargetRoot = (targetDir) => {
  const posix = toPosix(path.resolve(targetDir));
  const extMatch = posix.match(/^(.*)\/extensions\/vscode\/src(?:\/.*)?$/);
  if (extMatch) return extMatch[1] || "/";
  const topMatch = posix.match(/^(.*)\/(?:src|api|cli)(?:\/.*)?$/);
  if (topMatch) return topMatch[1] || "/";
  return posix;
};

const toRepoRelative = (filePath, resolvedTargets, cwd = process.cwd()) => {
  const relToCwd = path.relative(cwd, filePath);
  if (relToCwd && !relToCwd.startsWith("..") && !path.isAbsolute(relToCwd)) {
    return toPosix(relToCwd);
  }
  const absPosix = toPosix(path.resolve(filePath));
  const matchingTarget = resolvedTargets.find((target) => {
    const normalized = toPosix(path.resolve(target));
    return absPosix === normalized || absPosix.startsWith(`${normalized}/`);
  });
  const baseDir = matchingTarget ? inferTargetRoot(matchingTarget) : inferTargetRoot(filePath);
  return toPosix(path.relative(baseDir, filePath));
};

export const checkImportDirectionRules = (graph, resolvedTargets = [], cwd = process.cwd()) => {
  const violations = [];
  const matchedAllowlist = new Set();
  const scannedPaths = new Set();

  for (const [fromAbs, dependencies] of graph) {
    const from = toRepoRelative(fromAbs, resolvedTargets, cwd);
    scannedPaths.add(from);

    for (const toAbs of dependencies) {
      const to = toRepoRelative(toAbs, resolvedTargets, cwd);
      const edge = `${from} -> ${to}`;

      for (const rule of IMPORT_RULES) {
        if (!rule.from.test(from) || !rule.to.test(to)) continue;
        if (rule.exceptFrom?.(from)) continue;
        if (ALLOWLIST.has(edge)) {
          matchedAllowlist.add(edge);
          continue;
        }
        violations.push({ rule: rule.name, edge });
      }
    }
  }

  const staleAllowlist = [];
  for (const entry of ALLOWLIST) {
    const [from] = entry.split(" -> ");
    if (scannedPaths.has(from) && !matchedAllowlist.has(entry)) {
      staleAllowlist.push(entry);
    }
  }

  return { violations, matchedAllowlist, staleAllowlist };
};

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const targets = process.argv.slice(2);
  const resolvedTargets =
    targets.length > 0 ? targets.map((target) => path.resolve(target)) : [path.resolve("src")];

  const fileLists = await Promise.all(resolvedTargets.map((target) => listSourceFiles(target)));
  const files = [...new Set(fileLists.flat())];

  if (files.length === 0) {
    console.log(
      `No source files found in ${resolvedTargets
        .map((target) => path.relative(process.cwd(), target))
        .join(", ")}`,
    );
    process.exit(0);
  }

  const graph = await buildImportGraph(files);
  const { violations, staleAllowlist } = checkImportDirectionRules(graph, resolvedTargets);

  if (violations.length > 0) {
    console.error("Import direction rule violations detected:");
    for (const { rule, edge } of violations) {
      console.error(`- [${rule}] ${edge}`);
    }
    process.exitCode = 1;
  }

  if (staleAllowlist.length > 0) {
    console.warn("Stale import direction allowlist entries (safe to remove):");
    for (const entry of staleAllowlist) {
      console.warn(`- ${entry}`);
    }
  }

  const cycles = findImportCycles(graph);
  if (cycles.length) {
    console.error("Import cycles detected:");
    cycles.forEach((cycle, index) => console.error(`${index + 1}. ${formatImportCycle(cycle)}`));
    process.exitCode = 1;
  } else if (!process.exitCode) {
    const roots = resolvedTargets.map((target) => path.relative(process.cwd(), target));
    console.log(`No import cycles found in ${roots.join(", ")}`);
  }
}
