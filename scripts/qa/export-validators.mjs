import { terminalTargets } from "./export-targets.mjs";
import { hexColorsMatch } from "./validators/colors.mjs";
import { validateNvimLua, validateZedThemeJson } from "./validators/editors.mjs";
import { validateJetBrainsIcls } from "./validators/jetbrains.mjs";
import {
  validateAlacrittyToml,
  validateCmuxConfig,
  validateGhosttyConfig,
  validateIterm2Plist,
  validateKittyConf,
  validateWarpYaml,
  validateWezTermToml,
  validateWindowsTerminalJson,
} from "./validators/terminal.mjs";
import { validateVsCodeSettingsSnippet, validateVsCodeThemeJson } from "./validators/vscode.mjs";

export {
  buildExpectedTerminalPalette,
  hexColorsMatch,
  normalizeHexLower,
} from "./validators/colors.mjs";
export { runNativeHostValidators, summarizeNativeValidators } from "./validators/native.mjs";
export {
  validateAlacrittyToml,
  validateCmuxConfig,
  validateGhosttyConfig,
  validateIterm2Plist,
  validateJetBrainsIcls,
  validateKittyConf,
  validateNvimLua,
  validateVsCodeSettingsSnippet,
  validateVsCodeThemeJson,
  validateWarpYaml,
  validateWezTermToml,
  validateWindowsTerminalJson,
  validateZedThemeJson,
};

export const validateTerminalBundleArchive = (content, expectedPalette = null) => {
  const issues = [];
  let data;
  try {
    data = JSON.parse(content);
  } catch (err) {
    return {
      ok: false,
      target: "terminalbundle",
      issues: [
        `terminalbundle: JSON.parse failed: ${err instanceof Error ? err.message : String(err)}`,
      ],
      parsed: null,
    };
  }

  if (data?.schema !== 1) {
    issues.push(`terminalbundle: expected schema=1, got ${JSON.stringify(data?.schema)}`);
  }
  if (!Array.isArray(data?.files)) {
    issues.push("terminalbundle: files must be an array");
    return { ok: false, target: "terminalbundle", issues, parsed: null };
  }

  const byTarget = new Map();
  for (const file of data.files) {
    if (file && typeof file.target === "string") {
      byTarget.set(file.target, file);
    }
  }

  const subResults = {};
  for (const target of terminalTargets) {
    const entry = byTarget.get(target);
    if (!entry || typeof entry.content !== "string") {
      issues.push(`terminalbundle: missing embedded file for target "${target}"`);
      continue;
    }
    const sub = validateByTargetId(target, entry.content, { expectedPalette });
    subResults[target] = sub;
    if (!sub.ok) {
      issues.push(...sub.issues.map((msg) => `terminalbundle[${target}]: ${msg}`));
    }
  }

  return { ok: issues.length === 0, target: "terminalbundle", issues, parsed: subResults };
};

export const validateByTargetId = (
  targetId,
  content,
  { expectedTheme = null, expectedPalette = null } = {},
) => {
  switch (targetId) {
    case "vscodejson":
      return validateVsCodeThemeJson(content, expectedTheme, expectedPalette);
    case "settings":
      return validateVsCodeSettingsSnippet(content, expectedTheme, expectedPalette);
    case "jetbrains":
      return validateJetBrainsIcls(content, expectedTheme);
    case "nvim":
      return validateNvimLua(content, expectedTheme, expectedPalette);
    case "zed":
      return validateZedThemeJson(content, expectedTheme, expectedPalette);
    case "iterm2":
      return validateIterm2Plist(content, expectedPalette);
    case "windowsterminal":
      return validateWindowsTerminalJson(content, expectedPalette);
    case "alacritty":
      return validateAlacrittyToml(content, expectedPalette);
    case "kitty":
      return validateKittyConf(content, expectedPalette);
    case "ghostty":
      return validateGhosttyConfig(content, expectedPalette, "ghostty");
    case "cmux":
      return validateCmuxConfig(content, expectedPalette);
    case "wezterm":
      return validateWezTermToml(content, expectedPalette);
    case "warp":
      return validateWarpYaml(content, expectedPalette);
    case "terminalbundle":
      return validateTerminalBundleArchive(content, expectedPalette);
    default:
      return {
        ok: false,
        target: targetId,
        issues: [`Unknown export target "${targetId}"`],
        parsed: null,
      };
  }
};

export const validateCrossTargetConsistency = (parsedByTarget) => {
  const issues = [];
  const targets = [
    "ghostty",
    "cmux",
    "iterm2",
    "alacritty",
    "kitty",
    "windowsterminal",
    "wezterm",
    "warp",
  ];
  const present = targets.filter((t) => parsedByTarget?.[t]?.parsed);
  if (present.length < targets.length) {
    const missing = targets.filter((t) => !parsedByTarget?.[t]?.parsed);
    issues.push(`cross-target: missing parsed outputs for ${missing.join(", ")}`);
    return { ok: false, issues };
  }

  const refTarget = "ghostty";
  const ref = parsedByTarget[refTarget].parsed;

  for (const target of targets) {
    if (target === refTarget) continue;
    const cur = parsedByTarget[target].parsed;
    const delta = target === "iterm2" ? 1 : 0;
    const fields =
      target === "warp"
        ? ["background", "foreground", "cursor"]
        : ["background", "foreground", "cursor", "selectionBackground"];

    for (const field of fields) {
      if (!hexColorsMatch(cur[field], ref[field], delta)) {
        issues.push(
          `cross-target: ${target}.${field} (${cur[field]}) != ${refTarget}.${field} (${ref[field]})`,
        );
      }
    }
    for (let i = 0; i < 16; i += 1) {
      if (!hexColorsMatch(cur.ansi?.[i], ref.ansi?.[i], delta)) {
        issues.push(
          `cross-target: ${target}.ansi[${i}] (${cur.ansi?.[i]}) != ${refTarget}.ansi[${i}] (${ref.ansi?.[i]})`,
        );
      }
    }
  }

  return { ok: issues.length === 0, issues };
};
