import fs from "node:fs/promises";
import { parse } from "@babel/parser";
import path from "node:path";

const SOURCE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mts", ".mjs", ".cjs"];
const isSourceFile = (filePath) => SOURCE_EXTENSIONS.includes(path.extname(filePath));

const resolveCandidatePaths = (basePath) => {
  const extension = path.extname(basePath);
  if (extension === ".js") {
    return [basePath, basePath.slice(0, -3) + ".ts", basePath.slice(0, -3) + ".tsx"];
  }
  if (SOURCE_EXTENSIONS.includes(extension)) {
    return [basePath];
  }

  return [
    ...SOURCE_EXTENSIONS.map((candidateExtension) => `${basePath}${candidateExtension}`),
    ...SOURCE_EXTENSIONS.map((candidateExtension) =>
      path.join(basePath, `index${candidateExtension}`),
    ),
  ];
};

const inferAliasRoot = (fromFile) => {
  let current = path.dirname(path.resolve(fromFile));
  while (true) {
    if (path.basename(current) === "src") {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return path.resolve("src");
    }
    current = parent;
  }
};

export const extractImportSpecifiers = (source, file, { runtimeOnly = false } = {}) => {
  const { program } = parse(source, {
    sourceFilename: file,
    sourceType: "module",
    plugins: /\.[jt]sx$/.test(file) ? ["typescript", "jsx"] : ["typescript"],
    createImportExpressions: true,
  });
  const specifiers = [];
  const visit = (node) => {
    if (!node || typeof node.type !== "string") return;
    // Type-only edges matter for layering, but ship no code or notices.
    if (runtimeOnly && (node.importKind === "type" || node.exportKind === "type")) return;
    if (
      runtimeOnly &&
      node.specifiers?.length &&
      node.specifiers.every((item) => item.importKind === "type" || item.exportKind === "type")
    )
      return;
    if (node.source?.type === "StringLiteral") specifiers.push(node.source.value);
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach(visit);
      else if (child && typeof child === "object") visit(child);
    }
  };
  visit(program);
  return specifiers;
};

export const resolveImportSpecifier = (fromFile, specifier, exists, options = {}) => {
  if (!specifier.startsWith(".") && !specifier.startsWith("@/")) return null;
  const basePath = specifier.startsWith("@/")
    ? path.resolve(
        options.aliasRoot ? path.resolve(options.aliasRoot) : inferAliasRoot(fromFile),
        specifier.slice(2),
      )
    : path.resolve(path.dirname(fromFile), specifier);
  return resolveCandidatePaths(basePath).find(exists) ?? null;
};

export const listSourceFiles = async (rootDir) => {
  const files = [];

  const walk = async (currentDir) => {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    const sortedEntries = [...entries].sort((left, right) => left.name.localeCompare(right.name));

    for (const entry of sortedEntries) {
      if (entry.name === "node_modules") continue;
      const nextPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(nextPath);
        continue;
      }

      if (entry.isFile() && isSourceFile(nextPath)) {
        files.push(path.resolve(nextPath));
      }
    }
  };

  await walk(path.resolve(rootDir));
  return files;
};

export const buildImportGraph = async (
  files,
  readFile = (filePath) => fs.readFile(filePath, "utf8"),
  options = {},
) => {
  const knownFiles = new Set(files.map((filePath) => path.resolve(filePath)));
  const graph = new Map();
  const exists = (candidate) => knownFiles.has(candidate);

  for (const filePath of knownFiles) {
    const source = await readFile(filePath);
    const dependencies = extractImportSpecifiers(source, filePath)
      .map((specifier) => resolveImportSpecifier(filePath, specifier, exists, options))
      .filter((candidate) => candidate !== null);

    graph.set(filePath, [...new Set(dependencies)]);
  }

  return graph;
};

export const findImportCycles = (graph) => {
  const visited = new Set();
  const stack = [];
  const stackSet = new Set();
  const cycles = [];

  const visit = (node) => {
    visited.add(node);
    stack.push(node);
    stackSet.add(node);

    for (const dependency of graph.get(node) ?? []) {
      if (!visited.has(dependency)) {
        visit(dependency);
        continue;
      }

      if (!stackSet.has(dependency)) continue;

      const cycleStart = stack.indexOf(dependency);
      const cycle = stack.slice(cycleStart).concat(dependency);
      cycles.push(cycle);
    }

    stack.pop();
    stackSet.delete(node);
  };

  for (const node of graph.keys()) {
    if (!visited.has(node)) {
      visit(node);
    }
  }

  return cycles;
};

export const formatImportCycle = (cycle, cwd = process.cwd()) =>
  cycle
    .map((filePath) =>
      (path.relative(cwd, filePath) || path.basename(filePath)).split(path.sep).join("/"),
    )
    .join(" -> ");
