import { describe, expect, it } from "vitest";
import { buildTerminalBundleFiles } from "../../../src/shared/infra/terminal";
import { toFileBaseName } from "../../../src/shared/infra/fileName";
import { defaultTheme } from "../../../src/shared/model/models";

describe("terminal bundle exporter", () => {
  it("builds one-click bundle with all 8 terminal formats", () => {
    const files = buildTerminalBundleFiles(defaultTheme);
    const baseName = toFileBaseName(defaultTheme.name);

    expect(files).toHaveLength(8);
    expect(files.map((file) => file.filename)).toEqual([
      `${baseName}.itermcolors`,
      `${baseName}-windows-terminal.json`,
      `${baseName}-alacritty.toml`,
      `${baseName}-kitty.conf`,
      `${baseName}-ghostty.conf`,
      `${baseName}-cmux.conf`,
      `${baseName}-wezterm.toml`,
      `${baseName}-warp.yaml`,
    ]);
  });

  it("includes format-specific payloads for iTerm2/Windows/Alacritty/kitty/Ghostty/cmux/WezTerm/Warp", () => {
    const files = buildTerminalBundleFiles(defaultTheme);
    const baseName = toFileBaseName(defaultTheme.name);

    const byName = Object.fromEntries(files.map((file) => [file.filename, file]));
    expect(byName[`${baseName}.itermcolors`]?.content).toContain("<plist");
    expect(byName[`${baseName}-windows-terminal.json`]?.content).toContain('"cursorColor"');
    expect(byName[`${baseName}-alacritty.toml`]?.content).toContain("[colors.primary]");
    expect(byName[`${baseName}-kitty.conf`]?.content).toContain("color15");
    expect(byName[`${baseName}-ghostty.conf`]?.content).toContain("palette = 15=#");
    expect(byName[`${baseName}-cmux.conf`]?.content).toContain("palette = 15=#");
    expect(byName[`${baseName}-wezterm.toml`]?.content).toContain("[metadata]");
    expect(byName[`${baseName}-warp.yaml`]?.content).toContain("terminal_colors:");
  });
});
