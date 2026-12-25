import { deriveAnsiPalette } from "@/shared/domain/ansiPalette";
import {
  normalizeTerminalHex,
  pickContrastingCursorText,
  toSingleLineCommentLabel,
} from "@/shared/infra/terminal/utils";
import type { Theme } from "@/shared/model/models";

export const buildWezTermToml = (theme: Theme): string => {
  const p = deriveAnsiPalette(theme);
  const name = (toSingleLineCommentLabel(theme.name) || "Huefy").replace(/[\uD800-\uDFFF]/gu, "�");
  const ansi = [p.black, p.red, p.green, p.yellow, p.blue, p.magenta, p.cyan, p.white];
  const brights = [
    p.brightBlack,
    p.brightRed,
    p.brightGreen,
    p.brightYellow,
    p.brightBlue,
    p.brightMagenta,
    p.brightCyan,
    p.brightWhite,
  ];
  return `[colors]
foreground = "${p.foreground}"
background = "${p.background}"
cursor_bg = "${p.cursor}"
cursor_fg = "${pickContrastingCursorText(p.cursor, p.background)}"
cursor_border = "${p.cursor}"
selection_bg = "${normalizeTerminalHex(theme.ui.selection, "#264f78")}"
selection_fg = "${p.foreground}"
ansi = ${JSON.stringify(ansi)}
brights = ${JSON.stringify(brights)}

[metadata]
name = ${JSON.stringify(name)}
`;
};
