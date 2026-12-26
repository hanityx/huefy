#!/usr/bin/env node

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const srcRoot = path.join(repoRoot, "src");
const baselinePath = path.join(repoRoot, "scripts/design-audit-baseline.json");

const walkFiles = (dir) =>
  readdirSync(dir).flatMap((entry) => {
    const fullPath = path.join(dir, entry);
    if (statSync(fullPath).isDirectory()) return walkFiles(fullPath);
    return fullPath;
  });

const toRepoPath = (filePath) => path.relative(repoRoot, filePath).split(path.sep).join("/");

const countMatches = (source, pattern) => source.match(pattern)?.length ?? 0;

const rawColorPattern = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|okl(?:ch|ab)\([^)]*\)/g;
const cbTokenPattern = /var\(--cb-[^)]+\)/g;
const sharedUiImportPattern = /from\s+["'][^"']*shared\/ui(?:\/index)?["']/;
const inlineStylePattern = /style=\{/g;
const nativeControlPattern = /<(button|input|select|textarea)\b/g;
const radiusDeclarationPattern = /border-radius:\s*([^;]+);?/;
const spacingDeclarationPattern =
  /^\s*(padding|padding-inline|padding-block|padding-top|padding-right|padding-bottom|padding-left|gap|row-gap|column-gap|margin|margin-inline|margin-block|margin-top|margin-right|margin-bottom|margin-left):\s*([^;]+);?/;
const directSurfacePattern =
  /^\s*(background|border|box-shadow):\s*(?:[^;]*var\(--cb-glass|var\(--cb-black-shadow)/;
const allowedRadiusValues = new Set(["0", "50%", "100%", "999px", "inherit"]);
const allowedSpacingValues = new Set(["0", "0px", "auto", "inherit", "unset"]);

const rawColorAllowlist = new Set([
  "src/index.css",
  // Editor preview theme variables intentionally model target colors, not product chrome.
  "src/shared/ui/VscodePreviewShell.module.css",
]);

// 3D Spherical Hue Orb and editor preview simulation are the only places optical/colorful gradients live.
const gradientFullAllowlist = new Set([
  "src/features/builder/composer/HueOrb.module.css",
  "src/shared/ui/VscodePreviewShell.module.css",
]);

const inlineStyleAllowlist = [
  // Dynamic theme color swatches are allowed; product chrome is not.
  "src/features/builder/composer/ColorComposer.tsx",
  "src/extension/ExtensionExplore.tsx",
  "src/features/gallery/components/FeedFilterBar.tsx",
  "src/shared/ui/PaletteStrip.tsx",
  "src/shared/ui/PreviewFrame.tsx",
  "src/shared/ui/VscodePreviewShell.tsx",
];

// Dynamic theme bindings move with their swatches. Bound each component so
// a new inline style can't slip through merely because a swatch moved.
const studioStyleBudget = new Map([
  ["src/features/builder/BuilderSourcesSheet.tsx", 1],
  ["src/features/builder/BuilderPaletteTools.tsx", 7],
  ["src/features/builder/BuilderPinTray.tsx", 1],
  ["src/extension/studio/ExtensionStudioToolsSheet.tsx", 4],
  ["src/extension/ExtensionSourcePicker.tsx", 4],
  ["src/extension/CodePreviewCanvas.tsx", 1],
]);

const nativeControlAllowlist = new Map([
  // Shared primitives are the only place native controls should be wrapped directly.
  ["src/shared/ui/Button.tsx", { button: 1 }],
  ["src/shared/ui/TextField.tsx", { input: 1 }],
  ["src/shared/ui/SelectField.tsx", { select: 1 }],
  ["src/shared/ui/SliderField.tsx", { input: 1 }],
  ["src/shared/ui/ColorInputField.tsx", { input: 2 }],
  ["src/shared/ui/TextAreaField.tsx", { textarea: 1 }],
  ["src/shared/ui/FileField.tsx", { input: 1 }],
]);

const requiredDesignSystemTokens = [
  "--cb-font-sans",
  "--cb-font-mono",
  "--cb-dock-sheen",
  "--cb-dock-surface",
  "--cb-orb-dial-minor",
  "--cb-orb-dial-major",
  "--cb-orb-dial-needle",
];

const countNativeControls = (source) => {
  const counts = { button: 0, input: 0, select: 0, textarea: 0 };
  for (const match of source.matchAll(nativeControlPattern)) {
    counts[match[1]] += 1;
  }
  return counts;
};

const countNonAllowlistedNativeControls = (file, counts) => {
  const allowedCounts = nativeControlAllowlist.get(file);
  if (!allowedCounts) {
    return Object.values(counts).reduce((sum, count) => sum + count, 0);
  }

  return Object.entries(counts).reduce(
    (sum, [control, count]) => sum + Math.max(0, count - (allowedCounts[control] ?? 0)),
    0,
  );
};

const summarizeFindingsByFile = (findings) => {
  const files = new Map();
  for (const finding of findings) {
    files.set(finding.file, (files.get(finding.file) ?? 0) + 1);
  }
  return [...files.entries()].sort((a, b) => b[1] - a[1]).map(([file, count]) => ({ file, count }));
};

const splitTopLevelValues = (value) => {
  const parts = [];
  let depth = 0;
  let current = "";
  for (const ch of value.trim()) {
    if (ch === "(") depth += 1;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (/\s/.test(ch) && depth === 0) {
      if (current) {
        parts.push(current);
        current = "";
      }
    } else {
      current += ch;
    }
  }
  if (current) parts.push(current);
  return parts;
};

const isTokenizedRadius = (value) =>
  splitTopLevelValues(value).every(
    (part) => part.startsWith("var(") || part.startsWith("calc(") || allowedRadiusValues.has(part),
  );

const isTokenizedSpacing = (value) => {
  const parts = splitTopLevelValues(value);
  if (parts.length === 0) return false;
  return parts.every(
    (part) => allowedSpacingValues.has(part) || /^(var|calc|clamp|min|max)\(/.test(part),
  );
};

/**
 * Extract all CSS gradient calls with balanced parentheses so multiline gradients
 * and nested rgba(...) color stops are validated accurately.
 */
const extractCssGradients = (source) => {
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, " "));
  const pattern = /\b(linear-gradient|radial-gradient|conic-gradient)\s*\(/gi;
  const results = [];
  let match;
  while ((match = pattern.exec(stripped)) !== null) {
    const kind = match[1].toLowerCase();
    const start = match.index;
    let index = pattern.lastIndex;
    let depth = 1;
    while (index < stripped.length && depth > 0) {
      if (stripped[index] === "(") depth += 1;
      else if (stripped[index] === ")") depth -= 1;
      index += 1;
    }
    const line = stripped.slice(0, start).split("\n").length;
    results.push({
      kind,
      line,
      expression: stripped.slice(start, index),
      body: stripped.slice(pattern.lastIndex, Math.max(pattern.lastIndex, index - 1)),
    });
  }
  return results;
};

const splitCommaTopLevel = (text) => {
  const parts = [];
  let depth = 0;
  let current = "";
  for (const ch of text) {
    if (ch === "(") depth += 1;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
};

const isAchromaticMachinedStop = (stopText) => {
  const withoutPos = stopText
    .trim()
    .replace(/(?:\s+\d+(?:\.\d+)?(?:%|px|rem|em))+$/i, "")
    .trim();
  if (!withoutPos || withoutPos.toLowerCase() === "transparent") return true;
  const rgbaMatch = withoutPos.match(
    /^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(0|1|0?\.\d+)\s*\)$/i,
  );
  if (!rgbaMatch) return false;
  const r = Number(rgbaMatch[1]);
  const g = Number(rgbaMatch[2]);
  const b = Number(rgbaMatch[3]);
  // Pure achromatic white/black/cool-mineral-silver only (B >= G >= R and max cool delta <= 14).
  return b >= g && g >= r && b - r <= 14;
};

export const isAchromaticMachinedGradient = (gradient) => {
  if (gradient.kind !== "linear-gradient") return false;
  const args = splitCommaTopLevel(gradient.body);
  if (args.length < 2) return false;
  const first = args[0];
  const hasDirection =
    /^(?:to\s+(?:top|bottom|left|right)(?:\s+(?:top|bottom|left|right))?|\d+(?:\.\d+)?deg)$/i.test(
      first,
    );
  const stops = hasDirection ? args.slice(1) : args;
  return stops.length >= 2 && stops.every(isAchromaticMachinedStop);
};

export const runDesignSystemAudit = () => {
  const files = walkFiles(srcRoot);
  const cssFiles = files.filter((filePath) => filePath.endsWith(".css"));
  const tsxFiles = files.filter((filePath) => filePath.endsWith(".tsx"));

  let cbTokenRefs = 0;
  let nonAllowlistedRawColors = 0;

  const rawColorFindings = cssFiles.flatMap((filePath) => {
    const source = readFileSync(filePath, "utf8");
    const file = toRepoPath(filePath);
    const rawColors = countMatches(source, rawColorPattern);
    const cbRefs = countMatches(source, cbTokenPattern);
    const allowlisted = rawColorAllowlist.has(file);

    cbTokenRefs += cbRefs;
    if (!allowlisted) nonAllowlistedRawColors += rawColors;

    return rawColors > 0
      ? [
          {
            file,
            rawColors,
            allowlisted,
          },
        ]
      : [];
  });

  const decorativeGradientFindings = cssFiles.flatMap((filePath) => {
    const file = toRepoPath(filePath);
    if (gradientFullAllowlist.has(file)) return [];
    const source = readFileSync(filePath, "utf8");
    return extractCssGradients(source)
      .filter((gradient) => !isAchromaticMachinedGradient(gradient))
      .map((gradient) => ({
        file,
        line: gradient.line,
        kind: gradient.kind,
        expression: gradient.expression.replace(/\s+/g, " ").trim(),
      }));
  });

  const indexCssSource = readFileSync(path.join(srcRoot, "index.css"), "utf8");
  const missingDesignSystemTokens = requiredDesignSystemTokens.filter(
    (token) => !indexCssSource.includes(`${token}:`),
  );

  const inlineStyleFindings = tsxFiles.flatMap((filePath) => {
    const source = readFileSync(filePath, "utf8");
    const count = countMatches(source, inlineStylePattern);
    if (count === 0) return [];
    const file = toRepoPath(filePath);
    return [
      {
        file,
        count,
        allowlisted:
          inlineStyleAllowlist.includes(file) || count <= (studioStyleBudget.get(file) ?? 0),
      },
    ];
  });

  const nativeControlFindings = tsxFiles.flatMap((filePath) => {
    const source = readFileSync(filePath, "utf8");
    const counts = countNativeControls(source);
    const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
    if (total === 0) return [];
    const file = toRepoPath(filePath);
    const nonAllowlistedCount = countNonAllowlistedNativeControls(file, counts);
    return [
      {
        file,
        counts,
        total,
        nonAllowlistedCount,
        allowlisted: nonAllowlistedCount === 0,
      },
    ];
  });
  const nativeControlSummary = nativeControlFindings.reduce(
    (summary, finding) => {
      summary.total += finding.total;
      if (finding.nonAllowlistedCount > 0) {
        summary.nonAllowlisted += finding.nonAllowlistedCount;
        summary.nonAllowlistedFiles += 1;
      }
      return summary;
    },
    { total: 0, nonAllowlisted: 0, nonAllowlistedFiles: 0 },
  );

  const cssDebtFindings = cssFiles.reduce(
    (summary, filePath) => {
      const file = toRepoPath(filePath);
      const lines = readFileSync(filePath, "utf8").split(/\n/);
      for (const [index, line] of lines.entries()) {
        const radiusMatch = line.match(radiusDeclarationPattern);
        if (radiusMatch && !isTokenizedRadius(radiusMatch[1].trim())) {
          summary.radius.push({
            file,
            line: index + 1,
            value: radiusMatch[1].trim(),
          });
        }

        const spacingMatch = line.match(spacingDeclarationPattern);
        if (spacingMatch && !isTokenizedSpacing(spacingMatch[2].trim())) {
          summary.spacing.push({
            file,
            line: index + 1,
            property: spacingMatch[1],
            value: spacingMatch[2].trim(),
          });
        }

        if (directSurfacePattern.test(line)) {
          summary.surface.push({
            file,
            line: index + 1,
            value: line.trim(),
          });
        }
      }
      return summary;
    },
    { radius: [], spacing: [], surface: [] },
  );
  const cssDebtSummary = {
    radiusNonToken: cssDebtFindings.radius.length,
    spacingNonToken: cssDebtFindings.spacing.length,
    directSurfacePatterns: cssDebtFindings.surface.length,
    radiusFiles: summarizeFindingsByFile(cssDebtFindings.radius),
    spacingFiles: summarizeFindingsByFile(cssDebtFindings.spacing),
    surfaceFiles: summarizeFindingsByFile(cssDebtFindings.surface),
  };

  const directSharedUiImports = tsxFiles.filter((filePath) => {
    const source = readFileSync(filePath, "utf8");
    return sharedUiImportPattern.test(source);
  }).length;

  const sharedUiPrimitiveFiles = files.filter(
    (filePath) => filePath.startsWith(path.join(srcRoot, "shared/ui")) && filePath.endsWith(".tsx"),
  ).length;
  const productComponentFiles = files.filter(
    (filePath) =>
      filePath.startsWith(path.join(srcRoot, "features/gallery/components")) &&
      filePath.endsWith(".tsx"),
  ).length;

  const denominator = cbTokenRefs + nonAllowlistedRawColors;
  const cssTokenizationRatio =
    denominator === 0 ? 1 : Number((cbTokenRefs / denominator).toFixed(3));

  return {
    cssTokenizationRatio,
    rawColorFindings,
    inlineStyleFindings,
    nativeControlFindings,
    nativeControlSummary,
    cssDebtFindings,
    cssDebtSummary,
    decorativeGradientFindings,
    missingDesignSystemTokens,
    sharedUiUsage: {
      tsxFiles: tsxFiles.length,
      directSharedUiImports,
      sharedUiPrimitiveFiles,
      productComponentFiles,
    },
  };
};

const printTextReport = (report) => {
  console.log("Huefy design-system audit");
  console.log(`cssTokenizationRatio: ${report.cssTokenizationRatio}`);
  console.log(`rawColorFindings: ${report.rawColorFindings.length}`);
  console.log(`inlineStyleFindings: ${report.inlineStyleFindings.length}`);
  console.log(`decorativeGradientFindings: ${report.decorativeGradientFindings.length}`);
  console.log(`missingDesignSystemTokens: ${report.missingDesignSystemTokens.length}`);
  console.log(
    `nativeControlFindings: ${report.nativeControlFindings.length} files / ${report.nativeControlSummary.nonAllowlisted} non-allowlisted controls`,
  );
  console.log(
    `cssDebt: radius=${report.cssDebtSummary.radiusNonToken}, spacing=${report.cssDebtSummary.spacingNonToken}, surface=${report.cssDebtSummary.directSurfacePatterns}`,
  );
  console.log(
    `sharedUiUsage: ${report.sharedUiUsage.directSharedUiImports}/${report.sharedUiUsage.tsxFiles} TSX files import shared UI`,
  );
};

const summarizeCurrent = (report) => ({
  nativeControlsNonAllowlisted: report.nativeControlSummary.nonAllowlisted,
  nativeControlsNonAllowlistedFiles: report.nativeControlSummary.nonAllowlistedFiles,
  rawColorNonAllowlisted: report.rawColorFindings.filter((f) => !f.allowlisted).length,
  inlineStyleNonAllowlisted: report.inlineStyleFindings.filter((f) => !f.allowlisted).length,
  decorativeGradientsNonAllowlisted: report.decorativeGradientFindings.length,
  missingDesignSystemTokens: report.missingDesignSystemTokens.length,
  radiusNonToken: report.cssDebtSummary.radiusNonToken,
  spacingNonToken: report.cssDebtSummary.spacingNonToken,
  directSurfacePatterns: report.cssDebtSummary.directSurfacePatterns,
  sharedUiDirectImports: report.sharedUiUsage.directSharedUiImports,
});

const readBaseline = () => JSON.parse(readFileSync(baselinePath, "utf8"));

const runGate = (report) => {
  const baseline = readBaseline();
  const current = summarizeCurrent(report);
  const regressions = [];
  if (current.nativeControlsNonAllowlisted > baseline.nativeControlsNonAllowlisted) {
    regressions.push(
      `native controls ${baseline.nativeControlsNonAllowlisted} -> ${current.nativeControlsNonAllowlisted}`,
    );
  }
  if (current.rawColorNonAllowlisted > baseline.rawColorNonAllowlisted) {
    regressions.push(
      `raw color files ${baseline.rawColorNonAllowlisted} -> ${current.rawColorNonAllowlisted}`,
    );
  }
  if (current.inlineStyleNonAllowlisted > baseline.inlineStyleNonAllowlisted) {
    regressions.push(
      `inline style files ${baseline.inlineStyleNonAllowlisted} -> ${current.inlineStyleNonAllowlisted}`,
    );
  }
  if (
    typeof baseline.decorativeGradientsNonAllowlisted === "number" &&
    current.decorativeGradientsNonAllowlisted > baseline.decorativeGradientsNonAllowlisted
  ) {
    regressions.push(
      `decorative gradients ${baseline.decorativeGradientsNonAllowlisted} -> ${current.decorativeGradientsNonAllowlisted}`,
    );
  }
  if (current.missingDesignSystemTokens > 0) {
    regressions.push(
      `missing design-system tokens: ${report.missingDesignSystemTokens.join(", ")}`,
    );
  }
  if (current.sharedUiDirectImports < baseline.sharedUiDirectImports) {
    regressions.push(
      `shared UI imports ${baseline.sharedUiDirectImports} -> ${current.sharedUiDirectImports}`,
    );
  }
  if (
    typeof baseline.radiusNonToken === "number" &&
    current.radiusNonToken > baseline.radiusNonToken
  ) {
    regressions.push(`radius token debt ${baseline.radiusNonToken} -> ${current.radiusNonToken}`);
  }
  if (
    typeof baseline.spacingNonToken === "number" &&
    current.spacingNonToken > baseline.spacingNonToken
  ) {
    regressions.push(
      `spacing token debt ${baseline.spacingNonToken} -> ${current.spacingNonToken}`,
    );
  }
  if (
    typeof baseline.directSurfacePatterns === "number" &&
    current.directSurfacePatterns > baseline.directSurfacePatterns
  ) {
    regressions.push(
      `direct surface patterns ${baseline.directSurfacePatterns} -> ${current.directSurfacePatterns}`,
    );
  }
  if (regressions.length) {
    console.error("Design-system gate FAILED (regression detected):");
    for (const r of regressions) console.error(`  + ${r}`);
    console.error(`baseline: ${baselinePath}`);
    console.error(
      "Run `npm run design:audit` to inspect, or clean up then `npm run design:audit:update-baseline`.",
    );
    process.exitCode = 1;
  } else {
    console.log(
      `Design-system gate passed: native=${current.nativeControlsNonAllowlisted}/${baseline.nativeControlsNonAllowlisted}, gradients=${current.decorativeGradientsNonAllowlisted}/${baseline.decorativeGradientsNonAllowlisted ?? 0}, sharedUi=${current.sharedUiDirectImports}/${baseline.sharedUiDirectImports}, radius=${current.radiusNonToken}/${baseline.radiusNonToken ?? "untracked"}, spacing=${current.spacingNonToken}/${baseline.spacingNonToken ?? "untracked"}, surface=${current.directSurfacePatterns}/${baseline.directSurfacePatterns ?? "untracked"}`,
    );
  }
};

const updateBaseline = (report) => {
  const baseline = readBaseline();
  const current = summarizeCurrent(report);
  const next = { ...baseline, ...current };
  writeFileSync(baselinePath, JSON.stringify(next, null, 2) + "\n");
  console.log("Design-system baseline updated:");
  console.log(JSON.stringify(current, null, 2));
};

const isEntrypoint = process.argv[1]
  ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  : false;

if (isEntrypoint) {
  const report = runDesignSystemAudit();
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printTextReport(report);
  }
  if (process.argv.includes("--strict")) {
    const nativeViolations = report.nativeControlFindings.filter((finding) => !finding.allowlisted);
    const rawColorViolations = report.rawColorFindings.filter((finding) => !finding.allowlisted);
    const inlineStyleViolations = report.inlineStyleFindings.filter(
      (finding) => !finding.allowlisted,
    );
    if (
      nativeViolations.length ||
      rawColorViolations.length ||
      inlineStyleViolations.length ||
      report.decorativeGradientFindings.length ||
      report.missingDesignSystemTokens.length
    ) {
      console.error(
        `Design-system strict audit failed: native=${nativeViolations.length}, rawColor=${rawColorViolations.length}, inlineStyle=${inlineStyleViolations.length}, decorativeGradients=${report.decorativeGradientFindings.length}, missingTokens=${report.missingDesignSystemTokens.length}`,
      );
      process.exitCode = 1;
    }
  }
  if (process.argv.includes("--gate")) {
    runGate(report);
  }
  if (process.argv.includes("--update-baseline")) {
    updateBaseline(report);
  }
}
