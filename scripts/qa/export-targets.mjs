import { normalizeHexLower } from "./validators/colors.mjs";

// Expected file names are checked independently of the production exporters.
export const exportTargets = [
  { targetId: "vscodejson", cliFormat: "vscode", suffix: "-color-theme.json", category: "editor" },
  { targetId: "jetbrains", cliFormat: "jetbrains", suffix: ".icls", category: "editor" },
  { targetId: "nvim", cliFormat: "nvim", suffix: ".lua", category: "editor" },
  { targetId: "zed", cliFormat: "zed", suffix: "-zed.json", category: "editor" },
  { targetId: "iterm2", cliFormat: "iterm2", suffix: ".itermcolors", category: "terminal" },
  {
    targetId: "windowsterminal",
    cliFormat: "windows",
    suffix: "-windows-terminal.json",
    category: "terminal",
  },
  {
    targetId: "alacritty",
    cliFormat: "alacritty",
    suffix: "-alacritty.toml",
    category: "terminal",
  },
  { targetId: "kitty", cliFormat: "kitty", suffix: "-kitty.conf", category: "terminal" },
  { targetId: "ghostty", cliFormat: "ghostty", suffix: "-ghostty.conf", category: "terminal" },
  { targetId: "cmux", cliFormat: "cmux", suffix: "-cmux.conf", category: "terminal" },
  { targetId: "wezterm", cliFormat: "wezterm", suffix: "-wezterm.toml", category: "terminal" },
  { targetId: "warp", cliFormat: "warp", suffix: "-warp.yaml", category: "terminal" },
];
export const parityTargets = exportTargets.map(({ targetId }) => targetId);
export const terminalTargets = exportTargets
  .filter(({ category }) => category === "terminal")
  .map(({ targetId }) => targetId);

export const targetIdFromFilename = (filename) =>
  exportTargets.find(({ suffix }) => filename.endsWith(suffix))?.targetId ?? null;

// Use the Studio draft, not the exported snippet, as the reference palette.
export const buildFixtureSurfaceExpectation = (theme) => {
  if (!theme?.ui) return null;
  return {
    background: normalizeHexLower(theme.ui.background),
    foreground: normalizeHexLower(theme.ui.foreground),
    cursor: normalizeHexLower(theme.ui.foreground),
    selectionBackground: normalizeHexLower(theme.ui.selection),
    ansi: null,
  };
};
