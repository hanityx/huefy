#!/usr/bin/env node

import { existsSync, realpathSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  extractImportSpecifiers,
  listSourceFiles,
  resolveImportSpecifier,
} from "./importCycleGuard.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const LICENSE_FILE_CANDIDATES = [
  "LICENSE",
  "LICENSE.md",
  "LICENSE.txt",
  "LICENCE",
  "LICENCE.md",
  "LICENCE.txt",
  "license",
  "license.md",
  "license.txt",
];

// Curated upstream attribution metadata for the 18 SIL OFL 1.1 Fontsource packages.
// Preserves original foundry/author attribution where upstream Fontsource metadata is generic.
const FONTSOURCE_CATALOG = [
  {
    pkg: "@fontsource/geist-sans",
    family: "Geist Sans",
    loadingMode: "Bundled (UI default)",
    upstream: "Vercel (`vercel/geist-font`)",
    defaultCopyright: "(C) 2023 Vercel, made in collaboration with basement.studio",
    verbatimFile: "LICENSES/OFL-1.1-Geist-Sans.txt",
  },
  {
    pkg: "@fontsource/geist-mono",
    family: "Geist Mono",
    loadingMode: "Bundled (Editor default)",
    upstream: "Vercel (`vercel/geist-font`)",
    defaultCopyright:
      "Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font.git)",
    verbatimFile: "LICENSES/OFL-1.1-Geist-Mono.txt",
  },
  {
    pkg: "@fontsource/jetbrains-mono",
    family: "JetBrains Mono",
    loadingMode: "On-demand chunk",
    upstream: "JetBrains (`JetBrains/JetBrainsMono`)",
  },
  {
    pkg: "@fontsource/fira-code",
    family: "Fira Code",
    loadingMode: "On-demand chunk",
    upstream: "Nikita Prokopov (`tonsky/FiraCode`)",
  },
  {
    pkg: "@fontsource/cascadia-code",
    family: "Cascadia Code",
    loadingMode: "On-demand chunk",
    upstream: "Microsoft (`microsoft/cascadia-code`)",
  },
  {
    pkg: "@fontsource/monaspace-neon",
    family: "Monaspace Neon",
    loadingMode: "On-demand chunk",
    upstream: "GitHub Next (`githubnext/monaspace`)",
  },
  {
    pkg: "@fontsource/victor-mono",
    family: "Victor Mono",
    loadingMode: "On-demand chunk",
    upstream: "Rune B. (`rubjo/victor-mono`)",
  },
  {
    pkg: "@fontsource/maple-mono",
    family: "Maple Mono",
    loadingMode: "On-demand chunk",
    upstream: "Subframe7536 (`subframe7536/maple-font`)",
  },
  {
    pkg: "@fontsource/commit-mono",
    family: "Commit Mono",
    loadingMode: "On-demand chunk",
    upstream: "Eigil Nikolajsen (`eigilnikolajsen/commit-mono`)",
  },
  {
    pkg: "@fontsource/ibm-plex-mono",
    family: "IBM Plex Mono",
    loadingMode: "On-demand chunk",
    upstream: "IBM (`IBM/plex`)",
  },
  {
    pkg: "@fontsource/source-code-pro",
    family: "Source Code Pro",
    loadingMode: "On-demand chunk",
    upstream: "Adobe (`adobe-fonts/source-code-pro`)",
  },
  {
    pkg: "@fontsource/intel-one-mono",
    family: "Intel One Mono",
    loadingMode: "On-demand chunk",
    upstream: "Intel / Frere-Jones Type (`intel/intel-one-mono`)",
  },
  {
    pkg: "@fontsource/roboto-mono",
    family: "Roboto Mono",
    loadingMode: "On-demand chunk",
    upstream: "Christian Robertson / Google (`googlefonts/RobotoMono`)",
  },
  {
    pkg: "@fontsource/inconsolata",
    family: "Inconsolata",
    loadingMode: "On-demand chunk",
    upstream: "Raph Levien (`googlefonts/Inconsolata`)",
  },
  {
    pkg: "@fontsource/martian-mono",
    family: "Martian Mono",
    loadingMode: "On-demand chunk",
    upstream: "Evil Martians (`evil-martians/mono`)",
  },
  {
    pkg: "@fontsource/red-hat-mono",
    family: "Red Hat Mono",
    loadingMode: "On-demand chunk",
    upstream: "Red Hat (`RedHatOfficial/RedHatFont`)",
  },
  {
    pkg: "@fontsource/dm-mono",
    family: "DM Mono",
    loadingMode: "On-demand chunk",
    upstream: "Colophon Foundry / Google (`googlefonts/dm-mono`)",
  },
  {
    pkg: "@fontsource/azeret-mono",
    family: "Azeret Mono",
    loadingMode: "On-demand chunk",
    upstream: "Displaay (`displaay/Azeret`)",
  },
];

const FONTSOURCE_BY_PKG = new Map(FONTSOURCE_CATALOG.map((entry) => [entry.pkg, entry]));

// 30 curated MIT starter palettes in src/shared/model/famousThemes.ts (22 Dark, 8 Light).
// `copyright` lines are copied verbatim from each upstream LICENSE file (see `licenseUrl`).
const STARTER_PALETTE_ROWS = [
  {
    palettes: "**VS Code Dark+**, **VS Code Light+**, **Monokai** (built-in)",
    project: "Visual Studio Code (`theme-defaults` / built-in themes)",
    repos: ["https://github.com/microsoft/vscode"],
    copyright: ["Copyright (c) 2015 - present Microsoft Corporation"],
  },
  {
    palettes: "**Dracula**",
    project: "Dracula Official Theme",
    repos: ["https://github.com/dracula/visual-studio-code"],
    copyright: ["Copyright (c) 2016 Dracula Theme"],
  },
  {
    palettes: "**One Dark Pro**",
    project: "Atom One Dark / One Dark Pro",
    repos: ["https://github.com/Binaryify/OneDark-Pro"],
    copyright: ["Copyright (c) 2013-2022 Binaryify"],
  },
  {
    palettes: "**One Light**",
    project: "Atom One Light",
    repos: ["https://github.com/akamud/vscode-theme-onelight"],
    copyright: ["Copyright (c) 2015 Mahmoud Ali"],
  },
  {
    palettes: "**Nord**",
    project: "Nord Visual Studio Code",
    repos: ["https://github.com/nordtheme/visual-studio-code"],
    copyright: [
      "Copyright (c) 2016-present Sven Greb <development@svengreb.de> (https://www.svengreb.de)",
    ],
  },
  {
    palettes: "**Tokyo Night**, **Tokyo Night Storm**, **Tokyo Night Day**",
    project: "Tokyo Night VS Code Theme",
    repos: ["https://github.com/tokyo-night/tokyo-night-vscode-theme"],
    copyright: ["Copyright (c) 2018-present Enkia"],
  },
  {
    palettes:
      "**Catppuccin Mocha**, **Catppuccin Macchiato**, **Catppuccin Frappé**, **Catppuccin Latte**",
    project: "Catppuccin for VS Code",
    repos: ["https://github.com/catppuccin/vscode"],
    copyright: ["Copyright (c) 2021 Catppuccin"],
  },
  {
    palettes: "**GitHub Dark Default**, **GitHub Dark Dimmed**, **GitHub Light Default**",
    project: "GitHub Primer VS Code Theme",
    repos: ["https://github.com/primer/github-vscode-theme"],
    copyright: ["Copyright (c) 2020 Primer"],
  },
  {
    palettes: "**Gruvbox Dark**, **Gruvbox Light**",
    project: "Gruvbox / Gruvbox Theme for VS Code",
    repos: [
      "https://github.com/morhetz/gruvbox",
      "https://github.com/jdinhify/vscode-theme-gruvbox",
    ],
    copyright: [
      "Copyright © 2017 JD",
      "Original Gruvbox palette by morhetz (README declares MIT/X11; no upstream LICENSE file or copyright line)",
    ],
  },
  {
    palettes: "**Rosé Pine**, **Rosé Pine Moon**, **Rosé Pine Dawn**",
    project: "Rosé Pine for VS Code",
    repos: ["https://github.com/rose-pine/vscode"],
    copyright: ["Copyright (c) 2021 Rosé Pine"],
  },
  {
    palettes: "**Kanagawa Wave**",
    project: "Kanagawa",
    repos: ["https://github.com/rebelot/kanagawa.nvim"],
    copyright: ["Copyright (c) 2021 Tommaso Laurenzi"],
  },
  {
    palettes: "**Ayu Dark**",
    project: "Ayu for VS Code",
    repos: ["https://github.com/ayu-theme/vscode-ayu"],
    copyright: ["Copyright (c) 2016 Ike Kurghinyan"],
  },
  {
    palettes: "**Solarized Dark**, **Solarized Light**",
    project: "Solarized Color Scheme / Visual Studio Code built-in themes",
    repos: ["https://github.com/altercation/solarized", "https://github.com/microsoft/vscode"],
    copyright: [
      "Copyright (c) 2011 Ethan Schoonover",
      "Copyright (c) 2015 - present Microsoft Corporation",
    ],
  },
  {
    palettes: "**Everforest Dark**",
    project: "Everforest",
    repos: ["https://github.com/sainnhe/everforest"],
    copyright: ["Copyright (c) 2019 sainnhe"],
  },
  {
    palettes: "**Night Owl**",
    project: "Night Owl VS Code Theme",
    repos: ["https://github.com/sdras/night-owl-vscode-theme"],
    copyright: ["Copyright (c) 2018 Sarah Drasner"],
  },
  {
    palettes: "**Vesper**",
    project: "Vesper Theme",
    repos: ["https://github.com/raunofreiberg/vesper"],
    copyright: ["Copyright (c) 2023 Rauno Freiberg"],
  },
  {
    palettes: "**Poimandres**",
    project: "Poimandres Theme",
    repos: ["https://github.com/drcmda/poimandres-theme"],
    copyright: ["Copyright (c) 2023 drcmda"],
  },
];

// Codicons icon font shipped inside monaco-editor (esm/vs/base/browser/ui/codicons/codicon/codicon.ttf).
// The vscode-codicons repository licenses icons/font under CC BY 4.0 (LICENSE) and code under MIT (LICENSE-CODE).
const CODICONS_NOTICE = {
  name: "Codicons",
  file: "codicon.ttf",
  viaPackage: "monaco-editor",
  bundledPath: "node_modules/monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon.ttf",
  copyright: "Copyright (c) Microsoft Corporation",
  sourceUrl: "https://github.com/microsoft/vscode-codicons",
  licenseName: "Creative Commons Attribution 4.0 International (CC BY 4.0)",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  legalCodeUrl: "https://creativecommons.org/licenses/by/4.0/legalcode",
};

const STANDARD_MIT_LICENSE_TEXT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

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

const normalizeLf = (text) => text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

const toPackageName = (specifier) => {
  const cleanSpec = specifier.split("?")[0];
  if (
    !cleanSpec ||
    cleanSpec.startsWith(".") ||
    cleanSpec.startsWith("/") ||
    cleanSpec.startsWith("@/")
  ) {
    return null;
  }
  if (cleanSpec.startsWith("node:") || cleanSpec === "vscode") return null;
  if (cleanSpec.startsWith("@")) {
    const [scope, name] = cleanSpec.split("/");
    return scope && name ? `${scope}/${name}` : null;
  }
  return cleanSpec.split("/")[0] || null;
};

const collectImportedPackagesFromFiles = async ({
  seedFiles,
  repoRoot,
  excludeFiles = new Set(),
}) => {
  const aliasRoot = path.join(repoRoot, "src");
  const visitedFiles = new Set();
  const queue = seedFiles.map((filePath) => path.resolve(filePath));
  const packages = new Set();

  while (queue.length > 0) {
    const currentFile = queue.shift();
    if (!currentFile || visitedFiles.has(currentFile) || excludeFiles.has(currentFile)) continue;
    visitedFiles.add(currentFile);

    const source = await readFile(currentFile, "utf8");
    for (const specifier of extractImportSpecifiers(source, currentFile, { runtimeOnly: true })) {
      const resolvedLocal = resolveImportSpecifier(
        currentFile,
        specifier.split("?")[0],
        existsSync,
        { aliasRoot },
      );
      if (resolvedLocal) {
        if (!visitedFiles.has(resolvedLocal) && !excludeFiles.has(resolvedLocal)) {
          queue.push(resolvedLocal);
        }
        continue;
      }

      const pkgName = toPackageName(specifier);
      if (pkgName) packages.add(pkgName);
    }
  }

  return [...packages].sort();
};

const resolveInstalledPackageDir = (pkgName, searchRoots) => {
  for (const rootDir of searchRoots) {
    const candidate = path.join(rootDir, "node_modules", pkgName);
    if (existsSync(path.join(candidate, "package.json"))) {
      return candidate;
    }
  }
  return null;
};

const walkTransitivePackages = async (rootPackageNames, searchRoots) => {
  const visited = new Map();
  const queue = rootPackageNames.map((name) => ({ name, roots: searchRoots }));

  while (queue.length > 0) {
    const item = queue.shift();
    if (!item || visited.has(item.name)) continue;

    const pkgDir = resolveInstalledPackageDir(item.name, item.roots);
    if (!pkgDir) {
      throw new Error(
        `Unable to resolve installed package "${item.name}" from ${item.roots.join(", ")}`,
      );
    }

    const pkgJson = JSON.parse(await readFile(path.join(pkgDir, "package.json"), "utf8"));
    visited.set(item.name, { dir: pkgDir, pkg: pkgJson });

    const nextRoots = [pkgDir, ...searchRoots];
    for (const depName of Object.keys(pkgJson.dependencies ?? {})) {
      if (!visited.has(depName)) {
        queue.push({ name: depName, roots: nextRoots });
      }
    }
  }

  return visited;
};

const normalizeRepoUrl = (pkg) => {
  const raw =
    typeof pkg.repository === "string"
      ? pkg.repository
      : typeof pkg.repository?.url === "string"
        ? pkg.repository.url
        : typeof pkg.homepage === "string"
          ? pkg.homepage
          : "";

  if (!raw) return "";

  let normalized = raw.trim();
  normalized = normalized.replace(/^git\+/, "");
  normalized = normalized.replace(/^git:\/\/github\.com\//, "https://github.com/");
  normalized = normalized.replace(/^git@github\.com:/, "https://github.com/");
  normalized = normalized.replace(/^ssh:\/\/git@github\.com\//, "https://github.com/");
  normalized = normalized.replace(/\.git$/, "");
  normalized = normalized.replace(/#.*$/, "");

  if (normalized.startsWith("github:")) {
    normalized = `https://github.com/${normalized.slice("github:".length)}`;
  } else if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(normalized)) {
    normalized = `https://github.com/${normalized}`;
  }

  return normalized;
};

const formatAuthor = (author) => {
  if (typeof author === "string") {
    return author
      .replace(/\s*<[^>]+>/g, "")
      .replace(/\s*\(https?:\/\/[^)]+\)/g, "")
      .trim();
  }
  if (author && typeof author === "object" && typeof author.name === "string") {
    return author.name.trim();
  }
  return "";
};

const readPackageLicenseFile = async (pkgDir) => {
  for (const filename of LICENSE_FILE_CANDIDATES) {
    const filePath = path.join(pkgDir, filename);
    if (existsSync(filePath)) {
      return {
        filename,
        text: normalizeLf(await readFile(filePath, "utf8"))
          .replace(/^\n+/, "")
          .trimEnd(),
      };
    }
  }
  return null;
};

const extractCopyrightLines = async (pkgName, pkgDir, pkg, licenseText) => {
  const lines = [];
  if (licenseText) {
    for (const rawLine of licenseText.split("\n")) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.includes("[yyyy]") || line.includes("[name of copyright owner]")) continue;
      if (
        /^(?:Copyright(?:\s*(?:\(c\)|©))?\s+(?:\d{4}|[A-Z])|\(C\)\s+\d{4}|©\s*\d{4})/.test(line)
      ) {
        if (!lines.includes(line)) lines.push(line);
      }
    }
  }

  // Fallback for packages like dompurify whose LICENSE file is the unmodified Apache template
  // while the actual copyright notice lives in the distributed @license banner.
  if (lines.length === 0 && pkgName === "dompurify") {
    const purifyEntry = path.join(pkgDir, "dist", "purify.es.mjs");
    if (existsSync(purifyEntry)) {
      const head = normalizeLf(await readFile(purifyEntry, "utf8")).slice(0, 512);
      const match = head.match(/\(c\)\s*[^|\n*]+/i);
      if (match) {
        lines.push(`Copyright ${match[0].trim()}`);
      }
    }
  }

  if (lines.length === 0) {
    const author = formatAuthor(pkg.author);
    if (author) {
      lines.push(`Copyright (c) ${author}`);
    }
  }

  return lines;
};

const extractApache2Body = (licenseText) => {
  const endMarker = "END OF TERMS AND CONDITIONS";
  const endIdx = licenseText.indexOf(endMarker);
  const slice = endIdx === -1 ? licenseText : licenseText.slice(0, endIdx + endMarker.length);
  return slice.replace(/^\n+/, "").trimEnd();
};

const extractMarkedMarkdownBsdNotice = (licenseText) => {
  const marker = "## Markdown";
  const idx = licenseText.indexOf(marker);
  if (idx === -1) return null;
  return licenseText.slice(idx + marker.length).trim();
};

const extractMonacoNodePathNotice = async (monacoDir) => {
  const noticesPath = path.join(monacoDir, "ThirdPartyNotices.txt");
  if (!existsSync(noticesPath)) return null;
  const text = normalizeLf(await readFile(noticesPath, "utf8"));
  const startMatch = text.match(/^%% nodejs path library[^\n]*\n=+\n/m);
  if (!startMatch || startMatch.index === undefined) return null;
  const bodyStart = startMatch.index + startMatch[0].length;
  const endIdx = text.indexOf("END OF nodejs path library", bodyStart);
  if (endIdx === -1) return null;
  return text
    .slice(bodyStart, endIdx)
    .replace(/=+\s*$/, "")
    .trim();
};

const extractSentryReplayTslibNotice = async (replayDir) => {
  const entryPath = path.join(replayDir, "build", "npm", "esm", "index.js");
  if (!existsSync(entryPath)) return null;
  const text = normalizeLf(await readFile(entryPath, "utf8"));
  const match = text.match(
    /\/\*!\s*\*+\n(Copyright \(c\) Microsoft Corporation\.[\s\S]*?PERFORMANCE OF THIS SOFTWARE\.)\n\*+\s*\*\//,
  );
  return match ? match[1].trim() : null;
};

const extractFontCopyright = (fontEntry, licenseText) => {
  if (fontEntry.defaultCopyright) return fontEntry.defaultCopyright;
  const firstLine = licenseText
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine || /^This Font Software/i.test(firstLine) || /^Google Inc\.?$/i.test(firstLine)) {
    return fontEntry.upstream;
  }
  // Fontsource concatenates identical per-TTF copyright lines separated by "<file>.ttf: ".
  const deduped = firstLine.split(/\s+[A-Za-z0-9_[\]-]+\.(?:ttf|otf):\s+/)[0].trim();
  return deduped.replace(/,\s*$/, "");
};

const formatDisplayLicense = (pkgName, rawLicense, hasEmbeddedBsd = false) => {
  const spdx = typeof rawLicense === "string" ? rawLicense.trim() : "UNKNOWN";
  if (pkgName === "dompurify" && spdx === "(MPL-2.0 OR Apache-2.0)") {
    return "Apache-2.0 *(dual: MPL-2.0 OR Apache-2.0)*";
  }
  if (pkgName === "marked" && hasEmbeddedBsd) {
    return "MIT + BSD-3-Clause";
  }
  return spdx;
};

const collectPackageRecord = async (pkgName, entry) => {
  const { dir, pkg } = entry;
  const licenseInfo = await readPackageLicenseFile(dir);
  const licenseText = licenseInfo?.text ?? "";
  const copyrightLines = await extractCopyrightLines(pkgName, dir, pkg, licenseText);
  const repoUrl = normalizeRepoUrl(pkg);
  const author = formatAuthor(pkg.author);
  const primaryHolder = (
    author ||
    (copyrightLines[0] ?? "")
      .replace(
        /^Copyright\s*(?:\(c\)|©)?\s*(?:\d{4}(?:\s*[-–]\s*(?:\d{4}|present)|\+)?\s*,?\s*)?/i,
        "",
      )
      .trim() ||
    pkgName
  ).replace(/\.$/, "");

  const embeddedNotices = [];
  let hasEmbeddedBsd = false;

  if (pkgName === "marked") {
    const bsdText = extractMarkedMarkdownBsdNotice(licenseText);
    if (bsdText) {
      hasEmbeddedBsd = true;
      embeddedNotices.push({
        id: "marked-markdown-bsd",
        title: "Markdown (embedded notice via `marked` — BSD-3-Clause)",
        text: bsdText,
      });
    }
  }

  if (pkgName === "monaco-editor") {
    const nodePathNotice = await extractMonacoNodePathNotice(dir);
    if (nodePathNotice) {
      embeddedNotices.push({
        id: "monaco-nodejs-path",
        title: "Node.js `path` library (embedded notice via `monaco-editor` — MIT)",
        text: nodePathNotice,
      });
    }
  }

  if (pkgName === "@sentry/replay") {
    const tslibNotice = await extractSentryReplayTslibNotice(dir);
    if (tslibNotice) {
      embeddedNotices.push({
        id: "sentry-replay-tslib",
        title: "TypeScript runtime helper (`tslib`, embedded via `@sentry/replay` — 0BSD)",
        text: tslibNotice,
      });
    }
  }

  const spdx = typeof pkg.license === "string" ? pkg.license.trim() : "UNKNOWN";
  const usesApache2 =
    spdx === "Apache-2.0" || (pkgName === "dompurify" && spdx.includes("Apache-2.0"));
  const usesMit = spdx === "MIT";

  return {
    name: pkgName,
    version: pkg.version,
    spdx,
    displayLicense: formatDisplayLicense(pkgName, spdx, hasEmbeddedBsd),
    repoUrl,
    author: primaryHolder,
    copyrightLines,
    usesMit,
    usesApache2,
    apache2Body: usesApache2 ? extractApache2Body(licenseText) : null,
    embeddedNotices,
    notes:
      pkgName === "monaco-editor"
        ? "Includes the Codicons icon font (`codicon.ttf`, Copyright (c) Microsoft Corporation), which is licensed under CC BY 4.0, not MIT — see the Codicons section below."
        : pkgName === "@sentry/replay"
          ? "Includes vendored `@sentry/rrweb` / `@sentry/rrweb-snapshot` (MIT)."
          : pkgName === "dompurify"
            ? "Redistributed under Apache-2.0 from its dual `(MPL-2.0 OR Apache-2.0)` license."
            : "",
  };
};

const renderRuntimeTable = (records, { includeTargets = false, targetMap = new Map() } = {}) => {
  const header = includeTargets
    ? "| Package | Version | Target(s) | License | Upstream / Author |"
    : "| Package | Version | License | Upstream / Author |";
  const divider = includeTargets ? "| --- | --- | --- | --- | --- |" : "| --- | --- | --- | --- |";

  const rows = records.map((rec) => {
    const upstreamCell = rec.repoUrl ? `[${rec.author}](${rec.repoUrl})` : rec.author;
    if (includeTargets) {
      const targets = targetMap.get(rec.name) ?? "Web, VSIX";
      return `| \`${rec.name}\` | \`${rec.version}\` | ${targets} | ${rec.displayLicense} | ${upstreamCell} |`;
    }
    return `| \`${rec.name}\` | \`${rec.version}\` | ${rec.displayLicense} | ${upstreamCell} |`;
  });

  return [header, divider, ...rows].join("\n");
};

const renderCopyrightNoticesList = (records) =>
  records
    .map((rec) => {
      const notices =
        rec.copyrightLines.length > 0
          ? rec.copyrightLines.join(" / ")
          : `Copyright (c) ${rec.author}`;
      const suffix = rec.notes ? ` — ${rec.notes}` : "";
      return `- **\`${rec.name}@${rec.version}\`** (${rec.displayLicense}): ${notices}${suffix}`;
    })
    .join("\n");

const renderStarterPalettesSection = ({ conciseIntro = false } = {}) => {
  const lines = [
    "## Curated MIT Starter Theme Palettes",
    "",
    conciseIntro
      ? "Huefy ships **30 compact 14-role starter palettes** (22 Dark, 8 Light) derived from MIT-licensed open-source editor themes."
      : "Huefy includes **30 curated starter palettes** (22 Dark, 8 Light) in `src/shared/model/famousThemes.ts`.",
    "",
    "> **Important scope & non-affiliation notice:** Huefy ships compact **14-role starter palettes** (4 editor surface roles + 10 syntax token roles) intended as starting points for customization — **not** verbatim upstream VS Code extension JSON files. Huefy is an independent project and is not affiliated with, endorsed by, or sponsored by any upstream theme authors or maintainers. Commercial / proprietary themes (such as Monokai Pro or Dracula Pro) are intentionally excluded.",
    "",
    "| Starter Palette(s) in Huefy | Upstream Project | Repository | License | Upstream Copyright Notice(s) |",
    "| --- | --- | --- | --- | --- |",
    ...STARTER_PALETTE_ROWS.map(
      (row) =>
        `| ${row.palettes} | ${row.project} | ${row.repos.map((url) => `\`${url}\``).join(" / ")} | MIT | ${row.copyright.join("<br>")} |`,
    ),
  ];
  return lines.join("\n");
};

const includesCodicons = (records) =>
  records.some((rec) => rec.name === CODICONS_NOTICE.viaPackage);

const renderCodiconsSection = (records) => {
  if (!includesCodicons(records)) return [];
  const monaco = records.find((rec) => rec.name === CODICONS_NOTICE.viaPackage);
  return [
    "---",
    "",
    "## Bundled Icon Font (Creative Commons Attribution 4.0)",
    "",
    `The Monaco editor ships the **${CODICONS_NOTICE.name}** icon font (\`${CODICONS_NOTICE.file}\`), which is licensed separately from \`monaco-editor\`'s MIT code license.`,
    "",
    "| Asset | Bundled Via | Copyright | Source | License | Modified |",
    "| --- | --- | --- | --- | --- | --- |",
    `| **${CODICONS_NOTICE.name}** (\`${CODICONS_NOTICE.file}\`) | \`${monaco.name}@${monaco.version}\` | ${CODICONS_NOTICE.copyright} | <${CODICONS_NOTICE.sourceUrl}> | [CC BY 4.0](${CODICONS_NOTICE.licenseUrl}) | No (redistributed unmodified) |`,
    "",
  ];
};

const renderCodiconsLicenseNotice = () => [
  `### ${CODICONS_NOTICE.licenseName} — ${CODICONS_NOTICE.name}`,
  "",
  `Applies to the ${CODICONS_NOTICE.name} icon font (\`${CODICONS_NOTICE.file}\`) bundled via \`${CODICONS_NOTICE.viaPackage}\`:`,
  "",
  "```text",
  `${CODICONS_NOTICE.name} (${CODICONS_NOTICE.file})`,
  CODICONS_NOTICE.copyright,
  `Source: ${CODICONS_NOTICE.sourceUrl}`,
  `License: ${CODICONS_NOTICE.licenseName}`,
  `License deed: ${CODICONS_NOTICE.licenseUrl}`,
  `Legal code: ${CODICONS_NOTICE.legalCodeUrl}`,
  "Modifications: none. Huefy redistributes the font file unmodified as shipped in monaco-editor.",
  "No endorsement by Microsoft Corporation is implied.",
  "```",
  "",
];

const renderLicenseTextsAppendix = (records) => {
  const sections = ["## Full License & Embedded Upstream Notices", ""];

  if (records.some((rec) => rec.usesMit)) {
    sections.push(
      "### MIT License",
      "",
      "Applies to all MIT-licensed packages listed above and the 30 curated starter palettes (each retaining its respective upstream copyright notice listed above):",
      "",
      "```text",
      STANDARD_MIT_LICENSE_TEXT,
      "```",
      "",
    );
  }

  const embeddedSeen = new Set();
  for (const rec of records) {
    for (const notice of rec.embeddedNotices) {
      if (embeddedSeen.has(notice.id)) continue;
      embeddedSeen.add(notice.id);
      sections.push(`### ${notice.title}`, "", "```text", notice.text, "```", "");
    }
  }

  if (includesCodicons(records)) {
    sections.push(...renderCodiconsLicenseNotice());
  }

  const apacheRecord = records.find((rec) => rec.usesApache2 && rec.apache2Body);
  if (apacheRecord) {
    const apachePackages = records
      .filter((rec) => rec.usesApache2)
      .map((rec) => `\`${rec.name}@${rec.version}\``)
      .join(", ");
    sections.push(
      "### Apache License, Version 2.0",
      "",
      `Applies to ${apachePackages}:`,
      "",
      "```text",
      apacheRecord.apache2Body,
      "```",
      "",
    );
  }

  return sections.join("\n").trimEnd();
};

const collectFontMetadata = async (fontPackages, repoRoot) => {
  const installedMap = await walkTransitivePackages(fontPackages, [repoRoot]);
  const fontRecords = [];

  for (const pkgName of fontPackages) {
    const catalogEntry = FONTSOURCE_BY_PKG.get(pkgName);
    const installed = installedMap.get(pkgName);
    const licenseInfo = await readPackageLicenseFile(installed.dir);
    const licenseText = licenseInfo?.text ?? "";

    const entry = catalogEntry ?? {
      pkg: pkgName,
      family: pkgName.replace(/^@fontsource\//, ""),
      loadingMode: "On-demand chunk",
      upstream: formatAuthor(installed.pkg.author) || pkgName,
    };

    fontRecords.push({
      ...entry,
      version: installed.pkg.version,
      copyright: extractFontCopyright(entry, licenseText),
    });
  }

  const catalogOrder = new Map(FONTSOURCE_CATALOG.map((item, idx) => [item.pkg, idx]));
  fontRecords.sort((a, b) => {
    const idxA = catalogOrder.get(a.pkg) ?? Number.MAX_SAFE_INTEGER;
    const idxB = catalogOrder.get(b.pkg) ?? Number.MAX_SAFE_INTEGER;
    return idxA !== idxB ? idxA - idxB : a.pkg.localeCompare(b.pkg);
  });

  return fontRecords;
};

const renderWebNotice = ({ webRecords, bundledFonts, onDemandFonts }) => {
  const bundledFontRows = bundledFonts.map(
    (font) =>
      `| **${font.family}** | \`${font.pkg}\` | \`${font.version}\` | \`${font.copyright}\` | [\`${font.verbatimFile}\`](${font.verbatimFile}) |`,
  );

  const onDemandFontRows = onDemandFonts.map(
    (font) =>
      `| **${font.family}** | \`${font.pkg}\` | \`${font.version}\` | ${font.copyright} | [SIL OFL 1.1](https://openfontlicense.org/) |`,
  );

  return [
    "# Third-Party Licenses & Notices (Huefy Web Distribution)",
    "",
    "<!-- Generated deterministically by scripts/generate-third-party-notices.mjs. Do not edit by hand. -->",
    "",
    "Huefy is released under the MIT License. This web distribution (`dist/`) bundles the following open-source JavaScript/CSS libraries, the CC BY 4.0 Codicons icon font, SIL Open Font License 1.1 webfonts, and MIT-licensed starter theme palettes.",
    "",
    "---",
    "",
    `## Bundled Runtime Libraries (${webRecords.length} packages)`,
    "",
    renderRuntimeTable(webRecords),
    "",
    "### Package Copyright Notices",
    "",
    renderCopyrightNoticesList(webRecords),
    "",
    ...renderCodiconsSection(webRecords),
    "---",
    "",
    "## Bundled Default Fonts (Verbatim Upstream SIL OFL 1.1 Notices)",
    "",
    "| Font Family | npm Package | Version | Upstream Copyright | Verbatim License File |",
    "| --- | --- | --- | --- | --- |",
    ...bundledFontRows,
    "",
    `## On-Demand Coding Fonts (${onDemandFonts.length} SIL Open Font License 1.1 Packages)`,
    "",
    "> **Local OS fallback notice:** `SF Mono (Local)` is offered solely as a CSS `font-family` fallback for macOS users who have the font installed locally. Huefy **does not** bundle or redistribute proprietary Apple (`SF Mono`, `Menlo`) or Microsoft (`Consolas`) font binaries.",
    "",
    "| Font Family | npm Package | Version | Upstream Copyright / Attribution | License |",
    "| --- | --- | --- | --- | --- |",
    ...onDemandFontRows,
    "",
    "Full SIL OFL 1.1 text is included in [`LICENSES/OFL-1.1-Geist-Mono.txt`](LICENSES/OFL-1.1-Geist-Mono.txt) and [`LICENSES/OFL-1.1-Geist-Sans.txt`](LICENSES/OFL-1.1-Geist-Sans.txt), and at <https://scripts.sil.org/OFL>.",
    "",
    "---",
    "",
    renderStarterPalettesSection({ conciseIntro: true }),
    "",
    "---",
    "",
    renderLicenseTextsAppendix(webRecords),
    "",
  ].join("\n");
};

const renderExtensionNotice = ({ extHostRecords, extWebviewRecords, bundledFonts }) => {
  const hostRows = extHostRecords.map(
    (rec) =>
      `| \`${rec.name}\` | \`${rec.version}\` | ${rec.displayLicense} | [\`node_modules/${rec.name}/LICENSE.md\`](node_modules/${rec.name}/LICENSE.md) |`,
  );

  const bundledFontRows = bundledFonts.map(
    (font) =>
      `| **${font.family}** | \`${font.pkg}\` | \`${font.version}\` | \`${font.copyright}\` | [\`${font.verbatimFile}\`](${font.verbatimFile}) |`,
  );

  const combinedUnique = new Map();
  for (const rec of [...extHostRecords, ...extWebviewRecords]) {
    if (!combinedUnique.has(rec.name)) combinedUnique.set(rec.name, rec);
  }
  const allExtRecords = [...combinedUnique.values()].sort((a, b) => a.name.localeCompare(b.name));

  return [
    "# Third-Party Licenses & Notices (Huefy VS Code Extension)",
    "",
    "<!-- Generated deterministically by scripts/generate-third-party-notices.mjs. Do not edit by hand. -->",
    "",
    "Huefy is released under the [MIT License](LICENSE). This extension package (`.vsix`) bundles the following third-party extension host dependencies, webview JavaScript/CSS libraries, SIL Open Font License 1.1 webfonts, and MIT starter palettes.",
    "",
    "---",
    "",
    "## Extension Host Runtime Dependencies",
    "",
    "| Package | Version | License | Verbatim License File |",
    "| --- | --- | --- | --- |",
    ...hostRows,
    "",
    `## Bundled Webview Runtime Libraries (${extWebviewRecords.length} packages)`,
    "",
    renderRuntimeTable(extWebviewRecords),
    "",
    "### Package Copyright Notices",
    "",
    renderCopyrightNoticesList(allExtRecords),
    "",
    ...renderCodiconsSection(allExtRecords),
    "---",
    "",
    "## Bundled Fonts (SIL Open Font License 1.1)",
    "",
    "| Font Family | npm Package | Version | Upstream Copyright | Verbatim License File |",
    "| --- | --- | --- | --- | --- |",
    ...bundledFontRows,
    "",
    "Full SIL OFL 1.1 text is included in [`LICENSES/OFL-1.1-Geist-Mono.txt`](LICENSES/OFL-1.1-Geist-Mono.txt) and [`LICENSES/OFL-1.1-Geist-Sans.txt`](LICENSES/OFL-1.1-Geist-Sans.txt), and at <https://scripts.sil.org/OFL>.",
    "",
    "---",
    "",
    renderStarterPalettesSection({ conciseIntro: true }),
    "",
    "---",
    "",
    renderLicenseTextsAppendix(allExtRecords),
    "",
  ].join("\n");
};

const renderRootNotice = ({ allRecords, apiOnlyRecords, targetMap, allFonts }) => {
  const fontRows = allFonts.map(
    (font) =>
      `| **${font.family}** | \`${font.pkg}\` | \`${font.version}\` | ${font.loadingMode} | ${font.upstream} | [SIL OFL 1.1](https://openfontlicense.org/) |`,
  );

  const apiSection =
    apiOnlyRecords.length > 0
      ? [
          "---",
          "",
          `## Serverless API Runtime Dependencies (${apiOnlyRecords.length} packages, server-only)`,
          "",
          "Used exclusively by Vercel serverless endpoints under `api/` (not bundled into Web `dist/` or the VS Code `.vsix` package):",
          "",
          renderRuntimeTable(apiOnlyRecords),
          "",
          "### Serverless API Copyright Notices",
          "",
          renderCopyrightNoticesList(apiOnlyRecords),
          "",
        ]
      : [];

  const appendixRecords = [...allRecords, ...apiOnlyRecords];

  return [
    "# Third-Party Licenses & Attributions",
    "",
    "<!-- Generated deterministically by scripts/generate-third-party-notices.mjs. Do not edit by hand. -->",
    "",
    "Huefy is released under the [MIT License](../LICENSE). This document lists the open-source runtime JavaScript/CSS libraries bundled into Huefy's Web distribution (`dist/`), VS Code extension (`.vsix`), and standalone CLI (`dist-cli/huefy.mjs`), serverless API runtime dependencies under `api/`, the CC BY 4.0 Codicons icon font bundled via `monaco-editor`, SIL OFL 1.1 webfont packages, and MIT-licensed open-source editor themes referenced by Huefy's built-in 14-role starter palette catalog.",
    "",
    "Distribution-specific notice files shipped with build artifacts:",
    "- Web distribution: [`public/THIRD_PARTY_LICENSES.md`](../public/THIRD_PARTY_LICENSES.md) (published at `/THIRD_PARTY_LICENSES.md`)",
    "- VS Code extension (`.vsix`): [`extensions/vscode/THIRD_PARTY_LICENSES.md`](../extensions/vscode/THIRD_PARTY_LICENSES.md)",
    "",
    "---",
    "",
    `## Bundled Runtime Libraries (${allRecords.length} packages)`,
    "",
    renderRuntimeTable(allRecords, { includeTargets: true, targetMap }),
    "",
    "### Package Copyright Notices",
    "",
    renderCopyrightNoticesList(allRecords),
    "",
    ...renderCodiconsSection(allRecords),
    ...apiSection,
    "---",
    "",
    "## Open-Source Fonts",
    "",
    "All bundled and on-demand webfonts in Huefy are distributed under the **SIL Open Font License 1.1 (OFL-1.1)** via [Fontsource](https://fontsource.org/).",
    "",
    "> **Local OS fallback notice:** `SF Mono (Local)` is offered solely as a CSS `font-family` fallback for macOS users who have the font installed locally. Huefy **does not** bundle or redistribute proprietary Apple (`SF Mono`, `Menlo`) or Microsoft (`Consolas`) font binaries.",
    "",
    "| Font Family | npm Package | Version | Loading Mode | Upstream Project / Author | License |",
    "| --- | --- | --- | --- | --- | --- |",
    ...fontRows,
    "",
    "### SIL Open Font License 1.1 Summary",
    "",
    "The SIL Open Font License 1.1 permits fonts to be used, studied, modified, and redistributed freely (including bundled with software and web applications) as long as the fonts themselves are not sold by themselves and reserved font names are respected in modified derivatives. Verbatim upstream Geist OFL notices are shipped in [`public/LICENSES/OFL-1.1-Geist-Sans.txt`](../public/LICENSES/OFL-1.1-Geist-Sans.txt) and [`public/LICENSES/OFL-1.1-Geist-Mono.txt`](../public/LICENSES/OFL-1.1-Geist-Mono.txt). Full text: <https://scripts.sil.org/OFL>.",
    "",
    "---",
    "",
    renderStarterPalettesSection({ conciseIntro: false }),
    "",
    "---",
    "",
    renderLicenseTextsAppendix(appendixRecords),
    "",
  ].join("\n");
};

export const buildAllThirdPartyNotices = async (repoRoot = REPO_ROOT) => {
  const srcDir = path.join(repoRoot, "src");
  const apiDir = path.join(repoRoot, "api");
  const extDir = path.join(repoRoot, "extensions", "vscode");
  const webFontLoaderPath = path.join(srcDir, "shared", "infra", "editorFontLoader.ts");
  const cliEntryPath = path.join(repoRoot, "cli", "huefy.ts");

  const allApiFiles = existsSync(apiDir)
    ? (await listSourceFiles(apiDir)).filter((file) => !/\.(test|spec)\./.test(path.basename(file)))
    : [];

  // 1) Web routes and dependencies reachable from the public entry.
  const webDirectAll = await collectImportedPackagesFromFiles({
    seedFiles: [path.join(srcDir, "main.tsx")],
    repoRoot,
  });

  // The packaged entry excludes public routes, analytics, and publishing.
  const extWebviewDirectAll = await collectImportedPackagesFromFiles({
    seedFiles: [path.join(srcDir, "webview/main.tsx")],
    repoRoot,
    excludeFiles: new Set([path.resolve(webFontLoaderPath)]),
  });

  // 3) Standalone CLI direct imports (cli/huefy.ts + reachable src/ files).
  const cliDirectAll = existsSync(cliEntryPath)
    ? await collectImportedPackagesFromFiles({
        seedFiles: [cliEntryPath],
        repoRoot,
      })
    : [];

  // 4) Extension host direct runtime dependencies (extensions/vscode/package.json).
  const extPkgJson = JSON.parse(await readFile(path.join(extDir, "package.json"), "utf8"));
  const extHostDirect = Object.keys(extPkgJson.dependencies ?? {}).sort();

  // 5) Serverless API direct runtime dependencies (api/ only, excluded from client Web/VSIX bundles).
  const apiDirectAll =
    allApiFiles.length > 0
      ? await collectImportedPackagesFromFiles({
          seedFiles: allApiFiles,
          repoRoot,
        })
      : [];

  const webDirectFonts = webDirectAll.filter((name) => name.startsWith("@fontsource/"));
  const extBundledFonts = extWebviewDirectAll.filter((name) => name.startsWith("@fontsource/"));
  const webOnDemandFonts = webDirectFonts.filter((name) => !extBundledFonts.includes(name));

  const webDirectLibs = webDirectAll.filter((name) => !name.startsWith("@fontsource/"));
  const extWebviewDirectLibs = extWebviewDirectAll.filter(
    (name) => !name.startsWith("@fontsource/"),
  );
  const cliDirectLibs = cliDirectAll.filter((name) => !name.startsWith("@fontsource/"));
  const apiDirectLibs = apiDirectAll.filter((name) => !name.startsWith("@fontsource/"));

  const webTransitiveMap = await walkTransitivePackages(webDirectLibs, [repoRoot]);
  const extWebviewTransitiveMap = await walkTransitivePackages(extWebviewDirectLibs, [repoRoot]);
  const extHostTransitiveMap = await walkTransitivePackages(extHostDirect, [extDir, repoRoot]);
  const cliTransitiveMap = await walkTransitivePackages(cliDirectLibs, [repoRoot]);
  const apiTransitiveMap = await walkTransitivePackages(apiDirectLibs, [repoRoot]);

  const recordCache = new Map();
  const getRecord = async (pkgName, entry) => {
    const cacheKey = `${pkgName}@${entry.pkg.version}`;
    if (!recordCache.has(cacheKey)) {
      recordCache.set(cacheKey, await collectPackageRecord(pkgName, entry));
    }
    return recordCache.get(cacheKey);
  };

  const toSortedRecords = async (pkgMap) => {
    const names = [...pkgMap.keys()].sort();
    const out = [];
    for (const name of names) {
      out.push(await getRecord(name, pkgMap.get(name)));
    }
    return out;
  };

  const webRecords = await toSortedRecords(webTransitiveMap);
  const extWebviewRecords = await toSortedRecords(extWebviewTransitiveMap);
  const extHostRecords = await toSortedRecords(extHostTransitiveMap);

  const webSet = new Set(webTransitiveMap.keys());
  const extWebviewSet = new Set(extWebviewTransitiveMap.keys());
  const extHostSet = new Set(extHostTransitiveMap.keys());
  const cliSet = new Set(cliTransitiveMap.keys());

  const combinedMap = new Map([
    ...webTransitiveMap,
    ...extWebviewTransitiveMap,
    ...extHostTransitiveMap,
    ...cliTransitiveMap,
  ]);
  const allRecords = await toSortedRecords(combinedMap);
  const apiOnlyMap = new Map(
    [...apiTransitiveMap.entries()].filter(([pkgName]) => !combinedMap.has(pkgName)),
  );
  const apiOnlyRecords = await toSortedRecords(apiOnlyMap);

  const targetMap = new Map();
  for (const rec of allRecords) {
    const targets = [];
    if (webSet.has(rec.name)) targets.push("Web");
    if (extWebviewSet.has(rec.name) && extHostSet.has(rec.name)) {
      targets.push("VSIX (Webview + Host)");
    } else if (extWebviewSet.has(rec.name)) {
      targets.push("VSIX (Webview)");
    } else if (extHostSet.has(rec.name)) {
      targets.push("VSIX (Host)");
    }
    if (cliSet.has(rec.name)) targets.push("CLI");
    targetMap.set(rec.name, targets.join(", "));
  }

  const allFonts = await collectFontMetadata(webDirectFonts, repoRoot);
  const bundledFonts = allFonts.filter((font) => extBundledFonts.includes(font.pkg));
  const onDemandFonts = allFonts.filter((font) => webOnDemandFonts.includes(font.pkg));

  const outputs = {
    "docs/THIRD_PARTY_LICENSES.md": renderRootNotice({
      allRecords,
      apiOnlyRecords,
      targetMap,
      allFonts,
    }),
    "public/THIRD_PARTY_LICENSES.md": renderWebNotice({
      webRecords,
      bundledFonts,
      onDemandFonts,
    }),
    "extensions/vscode/THIRD_PARTY_LICENSES.md": renderExtensionNotice({
      extHostRecords,
      extWebviewRecords,
      bundledFonts,
    }),
  };

  return {
    outputs,
    summary: {
      webPackages: webRecords.map((rec) => `${rec.name}@${rec.version}`),
      extensionWebviewPackages: extWebviewRecords.map((rec) => `${rec.name}@${rec.version}`),
      extensionHostPackages: extHostRecords.map((rec) => `${rec.name}@${rec.version}`),
      cliPackages: [...cliSet].sort(),
      apiPackages: apiOnlyRecords.map((rec) => `${rec.name}@${rec.version}`),
      bundledFonts: bundledFonts.map((font) => `${font.pkg}@${font.version}`),
      onDemandFonts: onDemandFonts.map((font) => `${font.pkg}@${font.version}`),
      starterPaletteGroups: STARTER_PALETTE_ROWS.length,
    },
  };
};

const verifyVerbatimGeistOflFiles = async (repoRoot) => {
  const checks = [
    ["node_modules/@fontsource/geist-mono/LICENSE", "public/LICENSES/OFL-1.1-Geist-Mono.txt"],
    ["node_modules/@fontsource/geist-sans/LICENSE", "public/LICENSES/OFL-1.1-Geist-Sans.txt"],
    [
      "node_modules/@fontsource/geist-mono/LICENSE",
      "extensions/vscode/LICENSES/OFL-1.1-Geist-Mono.txt",
    ],
    [
      "node_modules/@fontsource/geist-sans/LICENSE",
      "extensions/vscode/LICENSES/OFL-1.1-Geist-Sans.txt",
    ],
  ];

  const mismatches = [];
  for (const [upstreamRel, targetRel] of checks) {
    const upstreamPath = path.join(repoRoot, upstreamRel);
    const targetPath = path.join(repoRoot, targetRel);
    if (!existsSync(upstreamPath) || !existsSync(targetPath)) {
      mismatches.push(`${targetRel} (missing file)`);
      continue;
    }
    const [upstreamContent, targetContent] = await Promise.all([
      readFile(upstreamPath, "utf8"),
      readFile(targetPath, "utf8"),
    ]);
    if (upstreamContent !== targetContent) {
      mismatches.push(`${targetRel} (differs from ${upstreamRel})`);
    }
  }
  return mismatches;
};

export const generateThirdPartyNotices = async ({ repoRoot = REPO_ROOT, check = false } = {}) => {
  const { outputs, summary } = await buildAllThirdPartyNotices(repoRoot);
  const oflMismatches = await verifyVerbatimGeistOflFiles(repoRoot);
  const drifted = [];
  const files = {};

  for (const [relPath, expectedContent] of Object.entries(outputs)) {
    const absPath = path.join(repoRoot, relPath);
    const bytes = Buffer.byteLength(expectedContent, "utf8");
    const existing = existsSync(absPath) ? await readFile(absPath, "utf8") : null;
    const matches = existing === expectedContent;

    if (check) {
      if (!matches) drifted.push(relPath);
    } else if (!matches) {
      await writeFile(absPath, expectedContent, "utf8");
    }

    files[relPath] = { bytes, updated: !check && !matches, inSync: check ? matches : true };
  }

  const ok = oflMismatches.length === 0 && (!check || drifted.length === 0);
  return {
    ok,
    mode: check ? "check" : "write",
    drifted,
    oflMismatches,
    files,
    summary,
  };
};

const parseCliArgs = (argv) => ({
  check: argv.includes("--check"),
  json: argv.includes("--json"),
});

if (isDirectEntry(import.meta.url)) {
  const { check, json } = parseCliArgs(process.argv.slice(2));
  generateThirdPartyNotices({ check })
    .then((result) => {
      if (json) {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else {
        for (const [relPath, info] of Object.entries(result.files)) {
          const state = check
            ? info.inSync
              ? "OK"
              : "DRIFT"
            : info.updated
              ? "UPDATED"
              : "UNCHANGED";
          console.log(`${state.padEnd(9)} ${relPath} (${info.bytes} bytes)`);
        }
        console.log(
          `covered: web=${result.summary.webPackages.length}, extWebview=${result.summary.extensionWebviewPackages.length}, extHost=${result.summary.extensionHostPackages.length}, cli=${result.summary.cliPackages.length}, api=${result.summary.apiPackages.length}, fonts=${result.summary.bundledFonts.length}+${result.summary.onDemandFonts.length}`,
        );
      }

      if (!result.ok) {
        if (result.drifted.length > 0) {
          console.error(
            `Third-party notices out of sync: ${result.drifted.join(", ")}. Run \`node ./scripts/generate-third-party-notices.mjs\`.`,
          );
        }
        if (result.oflMismatches.length > 0) {
          console.error(
            `Verbatim SIL OFL 1.1 notice mismatch: ${result.oflMismatches.join(", ")}.`,
          );
        }
        process.exit(1);
      }
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.stack || error.message : String(error));
      process.exit(1);
    });
}
