import path from "node:path";

import {
  buildImportGraph,
  findImportCycles,
  formatImportCycle,
  listSourceFiles,
} from "./importCycleGuard.mjs";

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
const uiModule = /\/src\/(?:product|features|app)\//;
const standalone = /\/(?:src\/shared|cli|api|extensions\/vscode\/src)\//;
for (const [from, dependencies] of graph) {
  if (!standalone.test(from.split(path.sep).join("/"))) continue;
  for (const to of dependencies) {
    if (uiModule.test(to.split(path.sep).join("/"))) {
      console.error("UI dependency outside the app:", formatImportCycle([from, to]));
      process.exitCode = 1;
    }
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
