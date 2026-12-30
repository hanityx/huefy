import { buildVsCodeThemeJson } from "@/shared/infra/vscodePayload";
import { toFileBaseName } from "@/shared/infra/fileName";
import { buildAlacrittyToml } from "@/shared/infra/terminal/alacritty";
import { buildItermcolors } from "@/shared/infra/terminal/iterm2";
import { buildKittyConf } from "@/shared/infra/terminal/kitty";
import { buildWindowsTerminalJson } from "@/shared/infra/terminal/windowsTerminal";
import type { Theme } from "@/shared/model/models";
import { buildCmuxConfig, getCmuxFilename } from "@/shared/targets/cmux";
import { buildGhosttyConfig, getGhosttyFilename } from "@/shared/targets/ghostty";
import { buildJetBrainsIcls, getJetBrainsFilename } from "@/shared/targets/jetbrainsIcls";
import { buildNvimTheme } from "@/shared/targets/nvim";
import { buildWarpYaml } from "@/shared/targets/warp";
import { buildWezTermToml } from "@/shared/targets/wezterm";
import { buildZedThemeJson } from "@/shared/targets/zed";

export {
  buildCmuxConfig,
  buildGhosttyConfig,
  buildJetBrainsIcls,
  buildNvimTheme,
  buildWarpYaml,
  buildWezTermToml,
  buildZedThemeJson,
  getCmuxFilename,
  getGhosttyFilename,
  getJetBrainsFilename,
};

type TargetExportFile = {
  filename: string;
  content: string;
  mimeType: string;
  /** Compatibility alias matching TerminalBundleFile. */
  type: string;
};

const makeTargetFile = (filename: string, content: string, mimeType: string): TargetExportFile => ({
  filename,
  content,
  mimeType,
  type: mimeType,
});

export const buildVsCodeTargetFile = (theme: Theme) =>
  makeTargetFile(
    `${toFileBaseName(theme.name)}-color-theme.json`,
    JSON.stringify(buildVsCodeThemeJson(theme), null, 2),
    "application/json",
  );

const withSuffix = (suffix: string) => (theme: Theme) => toFileBaseName(theme.name) + suffix;
const targets = [
  {
    id: "jetbrains",
    label: "JetBrains .icls",
    category: "editor",
    extension: ".icls",
    mimeType: "application/xml;charset=utf-8",
    filename: getJetBrainsFilename,
    render: buildJetBrainsIcls,
  },
  {
    id: "nvim",
    label: "Neovim .lua",
    category: "editor",
    extension: ".lua",
    mimeType: "text/plain;charset=utf-8",
    filename: withSuffix(".lua"),
    render: buildNvimTheme,
  },
  {
    id: "zed",
    label: "Zed .json",
    category: "editor",
    extension: ".json",
    mimeType: "application/json",
    filename: withSuffix("-zed.json"),
    render: buildZedThemeJson,
  },
  {
    id: "iterm2",
    label: "iTerm2 .itermcolors",
    category: "terminal",
    extension: ".itermcolors",
    mimeType: "application/xml",
    filename: withSuffix(".itermcolors"),
    render: buildItermcolors,
  },
  {
    id: "windowsterminal",
    label: "Windows Terminal JSON",
    category: "terminal",
    extension: ".json",
    mimeType: "application/json",
    filename: withSuffix("-windows-terminal.json"),
    render: buildWindowsTerminalJson,
  },
  {
    id: "alacritty",
    label: "Alacritty TOML",
    category: "terminal",
    extension: ".toml",
    mimeType: "text/plain;charset=utf-8",
    filename: withSuffix("-alacritty.toml"),
    render: buildAlacrittyToml,
  },
  {
    id: "kitty",
    label: "kitty conf",
    category: "terminal",
    extension: ".conf",
    mimeType: "text/plain;charset=utf-8",
    filename: withSuffix("-kitty.conf"),
    render: buildKittyConf,
  },
  {
    id: "ghostty",
    label: "Ghostty config",
    category: "terminal",
    extension: ".conf",
    mimeType: "text/plain;charset=utf-8",
    filename: getGhosttyFilename,
    render: buildGhosttyConfig,
  },
  {
    id: "cmux",
    label: "cmux config",
    category: "terminal",
    extension: ".conf",
    mimeType: "text/plain;charset=utf-8",
    filename: getCmuxFilename,
    render: buildCmuxConfig,
  },
  {
    id: "wezterm",
    label: "WezTerm TOML",
    category: "terminal",
    extension: ".toml",
    mimeType: "application/toml",
    filename: withSuffix("-wezterm.toml"),
    render: buildWezTermToml,
  },
  {
    id: "warp",
    label: "Warp YAML",
    category: "terminal",
    extension: ".yaml",
    mimeType: "application/yaml",
    filename: withSuffix("-warp.yaml"),
    render: buildWarpYaml,
  },
] as const;

export type ExportTargetId = (typeof targets)[number]["id"];
type ExportTargetCategory = (typeof targets)[number]["category"];

const TARGET_REGISTRY = Object.freeze(
  targets.map(({ filename, render, ...metadata }) => ({
    ...metadata,
    build: (theme: Theme) => makeTargetFile(filename(theme), render(theme), metadata.mimeType),
  })),
);

export const listExportTargets = (category?: ExportTargetCategory) =>
  category ? TARGET_REGISTRY.filter((target) => target.category === category) : TARGET_REGISTRY;

export const exportThemeTarget = (theme: Theme, id: ExportTargetId) => {
  const target = TARGET_REGISTRY.find((item) => item.id === id);
  if (!target) throw new Error(`Unsupported export target: ${String(id)}`);
  return target.build(theme);
};

export type TerminalBundleArchivePayload = {
  schema: 1;
  themeName: string;
  targets: ExportTargetId[];
  files: ReturnType<typeof buildTerminalFiles>;
};

// Same ordered files for both transports. Only the browser wraps them in a JSON archive.
export const buildTerminalFiles = (theme: Theme) =>
  listExportTargets("terminal").map(({ id, build }) => {
    const { filename, mimeType, content } = build(theme);
    return { target: id, filename, mimeType, content };
  });

export const buildTerminalBundleArchive = (theme: Theme): TargetExportFile => {
  const files = buildTerminalFiles(theme);
  const payload: TerminalBundleArchivePayload = {
    schema: 1,
    themeName: theme.name || "Huefy",
    targets: files.map((file) => file.target),
    files,
  };

  return makeTargetFile(
    `${toFileBaseName(theme.name)}-terminal-bundle.json`,
    `${JSON.stringify(payload, null, 2)}\n`,
    "application/json",
  );
};
