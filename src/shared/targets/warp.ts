import { deriveAnsiPalette } from "@/shared/domain/ansiPalette";
import { detectThemeAppearance } from "@/shared/domain/themePairGenerator";
import { normalizeTerminalHex, toSingleLineCommentLabel } from "@/shared/infra/terminal/utils";
import type { Theme } from "@/shared/model/models";

export const buildWarpYaml = (theme: Theme): string => {
  const p = deriveAnsiPalette(theme);
  // Keep names on one line and quote them so YAML punctuation remains literal.
  const name = (toSingleLineCommentLabel(theme.name) || "Huefy").replace(/[\uD800-\uDFFF]/gu, "�");
  const accent = normalizeTerminalHex(theme.tokens.keyword.color, p.blue);
  return `name: ${JSON.stringify(name)}
accent: "${accent}"
cursor: "${p.cursor}"
background: "${p.background}"
foreground: "${p.foreground}"
details: ${detectThemeAppearance(theme) === "dark" ? "darker" : "lighter"}
terminal_colors:
  normal:
    black: "${p.black}"
    red: "${p.red}"
    green: "${p.green}"
    yellow: "${p.yellow}"
    blue: "${p.blue}"
    magenta: "${p.magenta}"
    cyan: "${p.cyan}"
    white: "${p.white}"
  bright:
    black: "${p.brightBlack}"
    red: "${p.brightRed}"
    green: "${p.brightGreen}"
    yellow: "${p.brightYellow}"
    blue: "${p.brightBlue}"
    magenta: "${p.brightMagenta}"
    cyan: "${p.brightCyan}"
    white: "${p.brightWhite}"
`;
};
