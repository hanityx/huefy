import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { deriveAnsiPalette } from "../../../src/shared/domain/ansiPalette";
import { buildAlacrittyToml } from "../../../src/shared/infra/terminal/alacritty";
import { buildItermcolors } from "../../../src/shared/infra/terminal/iterm2";
import { buildKittyConf } from "../../../src/shared/infra/terminal/kitty";
import { buildWindowsTerminalJson } from "../../../src/shared/infra/terminal/windowsTerminal";
import {
  buildSettingsSnippet,
  buildVsCodeThemeJson,
} from "../../../src/shared/infra/vscodePayload";
import { cloneTheme, defaultTheme, type Theme } from "../../../src/shared/model/models";
import {
  buildCmuxConfig,
  buildGhosttyConfig,
  buildJetBrainsIcls,
  buildNvimTheme,
  buildTerminalBundleArchive,
  buildWarpYaml,
  buildWezTermToml,
  buildZedThemeJson,
} from "../../../src/shared/targets/index";
import {
  buildExpectedTerminalPalette,
  runNativeHostValidators,
  summarizeNativeValidators,
  validateAlacrittyToml,
  validateCmuxConfig,
  validateCrossTargetConsistency,
  validateGhosttyConfig,
  validateIterm2Plist,
  validateJetBrainsIcls,
  validateKittyConf,
  validateNvimLua,
  validateTerminalBundleArchive,
  validateVsCodeSettingsSnippet,
  validateVsCodeThemeJson,
  validateWarpYaml,
  validateWezTermToml,
  validateWindowsTerminalJson,
  validateZedThemeJson,
} from "../../../scripts/qa/export-validators.mjs";

type ValidationResult = {
  ok: boolean;
  target: string;
  issues: string[];
  parsed: Record<string, unknown> | null;
};

const buildPureWhiteLightTheme = (): Theme => {
  const light = cloneTheme(defaultTheme);
  light.name = "Huefy Light";
  light.ui = {
    background: "#ffffff",
    foreground: "#171b21",
    selection: "#dbeafe",
    activeLine: "#f4f7fb",
  };
  light.tokens = {
    keyword: { color: "#2952c7" },
    string: { color: "#1d7a46" },
    number: { color: "#b45309" },
    comment: { color: "#64748b" },
    type: { color: "#6d28d9" },
    function: { color: "#0369a1" },
    variable: { color: "#1f2937" },
    operator: { color: "#334155" },
    property: { color: "#0f766e" },
    error: { color: "#be123c" },
  };
  return light;
};

const buildEdgeCaseTheme = (): Theme => {
  const edge = cloneTheme(defaultTheme);
  edge.name = 'Quartz & "Ice" <v2>\u0007\u0085\uD800\uFFFE\uFFFF\n#injected = bad';
  return edge;
};

const runFullSuiteForTheme = (theme: Theme) => {
  const ansiPalette = deriveAnsiPalette(theme);
  const expectedPalette = buildExpectedTerminalPalette(ansiPalette, theme.ui.selection);

  const vscodeJsonStr = JSON.stringify(buildVsCodeThemeJson(theme), null, 2);
  const settingsStr = buildSettingsSnippet(theme);
  const ghosttyStr = buildGhosttyConfig(theme);
  const cmuxStr = buildCmuxConfig(theme);
  const iterm2Str = buildItermcolors(theme);
  const alacrittyStr = buildAlacrittyToml(theme);
  const kittyStr = buildKittyConf(theme);
  const winTermStr = buildWindowsTerminalJson(theme);
  const weztermStr = buildWezTermToml(theme);
  const warpStr = buildWarpYaml(theme);
  const jetbrainsStr = buildJetBrainsIcls(theme);
  const nvimStr = buildNvimTheme(theme);
  const zedStr = buildZedThemeJson(theme);
  const bundleStr = buildTerminalBundleArchive(theme).content;

  const results: Record<string, ValidationResult> = {
    vscodejson: validateVsCodeThemeJson(vscodeJsonStr, theme, expectedPalette),
    settings: validateVsCodeSettingsSnippet(settingsStr, theme, expectedPalette),
    ghostty: validateGhosttyConfig(ghosttyStr, expectedPalette),
    cmux: validateCmuxConfig(cmuxStr, expectedPalette),
    iterm2: validateIterm2Plist(iterm2Str, expectedPalette),
    alacritty: validateAlacrittyToml(alacrittyStr, expectedPalette),
    kitty: validateKittyConf(kittyStr, expectedPalette),
    windowsterminal: validateWindowsTerminalJson(winTermStr, expectedPalette),
    wezterm: validateWezTermToml(weztermStr, expectedPalette),
    warp: validateWarpYaml(warpStr, expectedPalette),
    jetbrains: validateJetBrainsIcls(jetbrainsStr, theme),
    nvim: validateNvimLua(nvimStr, theme, expectedPalette),
    zed: validateZedThemeJson(zedStr, theme, expectedPalette),
    terminalbundle: validateTerminalBundleArchive(bundleStr, expectedPalette),
  };

  const allFailures = Object.entries(results)
    .filter(([, res]) => !res.ok)
    .map(([target, res]) => `[${target}]\n${res.issues.join("\n")}`);
  expect(allFailures, `Export contract failures:\n${allFailures.join("\n\n")}`).toHaveLength(0);

  const consistency = validateCrossTargetConsistency(results) as {
    ok: boolean;
    issues: string[];
  };
  expect(
    consistency.ok,
    `Cross-target ANSI/surface consistency failed:\n${consistency.issues.join("\n")}`,
  ).toBe(true);
};

describe("Strict multi-target export format contracts", () => {
  it(
    "validates ALL 12 targets and cross-target ANSI 16 consistency for Dark theme",
    { timeout: 15_000 },
    () => {
      runFullSuiteForTheme(defaultTheme);
    },
  );

  it(
    "validates ALL 12 targets and cross-target ANSI 16 consistency for Pure White Light theme",
    { timeout: 15_000 },
    () => {
      runFullSuiteForTheme(buildPureWhiteLightTheme());
    },
  );

  it("safely escapes XML 1.0 illegal codepoints, lone surrogates, quotes, TOML/YAML/Lua/JSON/comment-injection names across ALL targets", () => {
    runFullSuiteForTheme(buildEdgeCaseTheme());
  });

  it("enforces contrasting cursor text even when fg === bg === cursor", () => {
    const monochrome = cloneTheme(defaultTheme);
    monochrome.ui.background = "#181b20";
    monochrome.ui.foreground = "#181b20";
    const res = validateIterm2Plist(buildItermcolors(monochrome)) as ValidationResult;
    expect(res.ok, `iTerm2 equal-fg/bg cursor check failed:\n${res.issues.join("\n")}`).toBe(true);
    const wezMono = validateWezTermToml(buildWezTermToml(monochrome)) as ValidationResult;
    expect(
      wezMono.ok,
      `WezTerm equal-fg/bg cursor check failed:\n${wezMono.issues.join("\n")}`,
    ).toBe(true);

    const midGray = cloneTheme(defaultTheme);
    midGray.ui.background = "#a9a9a9";
    midGray.ui.foreground = "#a9a9a9";
    const midGrayRes = validateIterm2Plist(buildItermcolors(midGray)) as ValidationResult;
    expect(
      midGrayRes.ok,
      `iTerm2 mid-gray #a9a9a9 cursor check failed:\n${midGrayRes.issues.join("\n")}`,
    ).toBe(true);
    const wezGray = validateWezTermToml(buildWezTermToml(midGray)) as ValidationResult;
    expect(
      wezGray.ok,
      `WezTerm mid-gray #a9a9a9 cursor check failed:\n${wezGray.issues.join("\n")}`,
    ).toBe(true);
  });

  it("strict parsers actively reject malformed exporter output (non-vacuous guards)", () => {
    const legacyCmux = [
      "background=#0d0e10",
      "foreground=#e2e8f0",
      "cursor=#e2e8f0",
      "selection_background=#264f78",
      "color0=#0a0b0d",
    ].join("\n");
    const badCmux = validateCmuxConfig(legacyCmux) as ValidationResult;
    expect(badCmux.ok).toBe(false);
    expect(badCmux.issues.some((i) => i.includes("unknown Ghostty config key"))).toBe(true);

    const badIcls = `<scheme name="Bad" version="142" parent_scheme="Darcula"><colors><option name="CARET_COLOR" value="#ffffff" /></colors><attributes /></scheme>`;
    const iclsRes = validateJetBrainsIcls(badIcls) as ValidationResult;
    expect(iclsRes.ok).toBe(false);
    expect(iclsRes.issues.some((i) => i.includes("without '#'"))).toBe(true);

    const badToml = `[colors.primary]\nbackground = "unterminated\n`;
    const tomlRes = validateAlacrittyToml(badToml) as ValidationResult;
    expect(tomlRes.ok).toBe(false);

    const legacy0xAlacritty = `[colors.primary]\nbackground = "0x0d0e10"\nforeground = "0xe2e8f0"\n`;
    const alac0xRes = validateAlacrittyToml(legacy0xAlacritty) as ValidationResult;
    expect(alac0xRes.ok).toBe(false);

    const badKitty = `background = #0d0e10\nforeground #e2e8f0\n`;
    const kittyRes = validateKittyConf(badKitty) as ValidationResult;
    expect(kittyRes.ok).toBe(false);

    const badNvim = `${buildNvimTheme(defaultTheme)}os.execute("id")\n`;
    const nvimRes = validateNvimLua(badNvim) as ValidationResult;
    expect(nvimRes.ok).toBe(false);
    expect(nvimRes.issues.some((i) => i.includes("unexpected Lua statement"))).toBe(true);

    const badZed = JSON.stringify({ name: "Broken", author: "Huefy", themes: [] });
    const zedRes = validateZedThemeJson(badZed) as ValidationResult;
    expect(zedRes.ok).toBe(false);

    const badWezTerm = `[colors]\nbackground = "#000000"\n[metadata]\nname = "unterminated\n`;
    const wezRes = validateWezTermToml(badWezTerm) as ValidationResult;
    expect(wezRes.ok).toBe(false);

    const badWarp = `name: unquoted\naccent: "#112233"\ninjected: bad\n`;
    const warpRes = validateWarpYaml(badWarp) as ValidationResult;
    expect(warpRes.ok).toBe(false);

    // Reject VS Code settings missing explicit terminalCursor.foreground or swapped polarity
    const settingsObj = JSON.parse(buildSettingsSnippet(defaultTheme)) as Record<string, unknown>;
    const wb = { ...(settingsObj["workbench.colorCustomizations"] as Record<string, string>) };
    delete wb["terminalCursor.foreground"];
    const missingCursorRes = validateVsCodeSettingsSnippet(
      JSON.stringify({ ...settingsObj, "workbench.colorCustomizations": wb }),
    ) as ValidationResult;
    expect(missingCursorRes.ok).toBe(false);
    expect(missingCursorRes.issues.some((i) => i.includes("terminalCursor.foreground"))).toBe(true);

    const swappedWb = {
      ...(settingsObj["workbench.colorCustomizations"] as Record<string, string>),
      "terminalCursor.foreground": defaultTheme.ui.background,
      "terminalCursor.background": defaultTheme.ui.foreground,
    };
    const expectedPalette = buildExpectedTerminalPalette(
      deriveAnsiPalette(defaultTheme),
      defaultTheme.ui.selection,
    );
    const swappedRes = validateVsCodeSettingsSnippet(
      JSON.stringify({ ...settingsObj, "workbench.colorCustomizations": swappedWb }),
      defaultTheme,
      expectedPalette,
    ) as ValidationResult;
    expect(swappedRes.ok).toBe(false);
  });

  it("parses CRLF-encoded outputs cleanly across all 12 export targets", () => {
    const toCrlf = (text: string) => text.replace(/\r?\n/g, "\r\n");
    const expectedPalette = buildExpectedTerminalPalette(
      deriveAnsiPalette(defaultTheme),
      defaultTheme.ui.selection,
    );

    const results: ValidationResult[] = [
      validateVsCodeThemeJson(
        toCrlf(JSON.stringify(buildVsCodeThemeJson(defaultTheme), null, 2)),
        defaultTheme,
        expectedPalette,
      ) as ValidationResult,
      validateJetBrainsIcls(
        toCrlf(buildJetBrainsIcls(defaultTheme)),
        defaultTheme,
      ) as ValidationResult,
      validateNvimLua(
        toCrlf(buildNvimTheme(defaultTheme)),
        defaultTheme,
        expectedPalette,
      ) as ValidationResult,
      validateZedThemeJson(
        toCrlf(buildZedThemeJson(defaultTheme)),
        defaultTheme,
        expectedPalette,
      ) as ValidationResult,
      validateIterm2Plist(
        toCrlf(buildItermcolors(defaultTheme)),
        expectedPalette,
      ) as ValidationResult,
      validateWindowsTerminalJson(
        toCrlf(buildWindowsTerminalJson(defaultTheme)),
        expectedPalette,
      ) as ValidationResult,
      validateAlacrittyToml(
        toCrlf(buildAlacrittyToml(defaultTheme)),
        expectedPalette,
      ) as ValidationResult,
      validateKittyConf(toCrlf(buildKittyConf(defaultTheme)), expectedPalette) as ValidationResult,
      validateGhosttyConfig(
        toCrlf(buildGhosttyConfig(defaultTheme)),
        expectedPalette,
      ) as ValidationResult,
      validateCmuxConfig(
        toCrlf(buildCmuxConfig(defaultTheme)),
        expectedPalette,
      ) as ValidationResult,
      validateWezTermToml(
        toCrlf(buildWezTermToml(defaultTheme)),
        expectedPalette,
      ) as ValidationResult,
      validateWarpYaml(toCrlf(buildWarpYaml(defaultTheme)), expectedPalette) as ValidationResult,
    ];

    for (const res of results) {
      expect(res.ok, `${res.target} CRLF failed: ${res.issues.join("; ")}`).toBe(true);
    }
  });

  it("never silently passes when required native macOS validators are missing", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "huefy-native-val-test-"));
    try {
      const ghosttyFile = path.join(tmpDir, "huefy-ghostty.conf");
      const itermFile = path.join(tmpDir, "huefy.itermcolors");
      const jbFile = path.join(tmpDir, "huefy.icls");
      fs.writeFileSync(ghosttyFile, buildGhosttyConfig(defaultTheme), "utf8");
      fs.writeFileSync(itermFile, buildItermcolors(defaultTheme), "utf8");
      fs.writeFileSync(jbFile, buildJetBrainsIcls(defaultTheme), "utf8");

      const sampleFiles = [
        { target: "ghostty", filePath: ghosttyFile },
        { target: "iterm2", filePath: itermFile },
        { target: "jetbrains", filePath: jbFile },
      ];

      const darwinMissing = runNativeHostValidators(sampleFiles, {
        platform: "darwin",
        requireNative: true,
        ghosttyBin: null,
        plutilBin: null,
        xmllintBin: null,
      }) as Array<{ status: string; ok: boolean | null }>;
      const darwinSummary = summarizeNativeValidators(darwinMissing, {
        platform: "darwin",
        requireNative: true,
      }) as { ok: boolean; status: string; missingRequiredCount: number };

      expect(darwinMissing).toHaveLength(3);
      expect(darwinMissing.every((r) => r.status === "missing-required" && r.ok === false)).toBe(
        true,
      );
      expect(darwinSummary.ok).toBe(false);
      expect(darwinSummary.status).toBe("missing-required");
      expect(darwinSummary.missingRequiredCount).toBe(3);

      const linuxMissing = runNativeHostValidators(sampleFiles, {
        platform: "linux",
        requireNative: false,
        ghosttyBin: null,
        plutilBin: null,
        xmllintBin: null,
      }) as Array<{ status: string; ok: boolean | null }>;
      const linuxSummary = summarizeNativeValidators(linuxMissing, {
        platform: "linux",
        requireNative: false,
      }) as { ok: boolean; status: string; unavailableCount: number };

      expect(linuxMissing).toHaveLength(3);
      expect(
        linuxMissing.every((r) => r.status === "unavailable-on-platform" && r.ok === null),
      ).toBe(true);
      expect(linuxSummary.ok).toBe(true);
      expect(linuxSummary.status).toBe("unavailable-on-platform");
      expect(linuxSummary.unavailableCount).toBe(3);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
