import { deriveAnsiPalette } from "@/shared/domain/ansiPalette";
import { detectThemeAppearance } from "@/shared/domain/themePairGenerator";
import { normalizeTerminalHex, toSingleLineCommentLabel } from "@/shared/infra/terminal/utils";
import type { Theme } from "@/shared/model/models";

export const buildWarpYaml = (theme: Theme): string => {
  const p = deriveAnsiPalette(theme);
  // Keep names on one line and JSON-quote them so YAML punctuation remains literal.
  const name = toSingleLineCommentLabel(theme.name) || "Huefy";
  const bg = normalizeTerminalHex(p.background, "#0b1221");
  const fg = normalizeTerminalHex(p.foreground, "#dfe8f5");
  const cursor = normalizeTerminalHex(p.cursor, fg);
  const blue = normalizeTerminalHex(p.blue, "#7cd4c6");
  const accent = normalizeTerminalHex(theme.tokens.keyword.color, blue);

  return `name: ${JSON.stringify(name)}
accent: "${accent}"
cursor: "${cursor}"
background: "${bg}"
foreground: "${fg}"
details: ${detectThemeAppearance(theme) === "dark" ? "darker" : "lighter"}
terminal_colors:
  normal:
    black: "${normalizeTerminalHex(p.black, bg)}"
    red: "${normalizeTerminalHex(p.red, "#ff6b6b")}"
    green: "${normalizeTerminalHex(p.green, "#a8dadc")}"
    yellow: "${normalizeTerminalHex(p.yellow, "#f7b731")}"
    blue: "${blue}"
    magenta: "${normalizeTerminalHex(p.magenta, "#ee5a6f")}"
    cyan: "${normalizeTerminalHex(p.cyan, "#9cdcfe")}"
    white: "${normalizeTerminalHex(p.white, fg)}"
  bright:
    black: "${normalizeTerminalHex(p.brightBlack, "#6c757d")}"
    red: "${normalizeTerminalHex(p.brightRed, "#ff6b6b")}"
    green: "${normalizeTerminalHex(p.brightGreen, "#a8dadc")}"
    yellow: "${normalizeTerminalHex(p.brightYellow, "#f7b731")}"
    blue: "${normalizeTerminalHex(p.brightBlue, "#7cd4c6")}"
    magenta: "${normalizeTerminalHex(p.brightMagenta, "#ee5a6f")}"
    cyan: "${normalizeTerminalHex(p.brightCyan, "#9cdcfe")}"
    white: "${normalizeTerminalHex(p.brightWhite, fg)}"
`;
};
