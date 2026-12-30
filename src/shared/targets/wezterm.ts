import { deriveAnsiPalette } from "@/shared/domain/ansiPalette";
import {
  normalizeTerminalHex,
  pickContrastingCursorText,
  toSingleLineCommentLabel,
} from "@/shared/infra/terminal/utils";
import type { Theme } from "@/shared/model/models";

export const buildWezTermToml = (theme: Theme): string => {
  const p = deriveAnsiPalette(theme);
  const name = toSingleLineCommentLabel(theme.name) || "Huefy";
  const bg = normalizeTerminalHex(p.background, "#0b1221");
  const fg = normalizeTerminalHex(p.foreground, "#dfe8f5");
  const cursor = normalizeTerminalHex(p.cursor, fg);
  const cursorFg = pickContrastingCursorText(cursor, bg);
  const selectionBg = normalizeTerminalHex(theme.ui.selection, "#264f78");

  const ansi = [
    normalizeTerminalHex(p.black, bg),
    normalizeTerminalHex(p.red, "#ff6b6b"),
    normalizeTerminalHex(p.green, "#a8dadc"),
    normalizeTerminalHex(p.yellow, "#f7b731"),
    normalizeTerminalHex(p.blue, "#7cd4c6"),
    normalizeTerminalHex(p.magenta, "#ee5a6f"),
    normalizeTerminalHex(p.cyan, "#9cdcfe"),
    normalizeTerminalHex(p.white, fg),
  ];
  const brights = [
    normalizeTerminalHex(p.brightBlack, "#6c757d"),
    normalizeTerminalHex(p.brightRed, "#ff6b6b"),
    normalizeTerminalHex(p.brightGreen, "#a8dadc"),
    normalizeTerminalHex(p.brightYellow, "#f7b731"),
    normalizeTerminalHex(p.brightBlue, "#7cd4c6"),
    normalizeTerminalHex(p.brightMagenta, "#ee5a6f"),
    normalizeTerminalHex(p.brightCyan, "#9cdcfe"),
    normalizeTerminalHex(p.brightWhite, fg),
  ];

  return `[colors]
foreground = "${fg}"
background = "${bg}"
cursor_bg = "${cursor}"
cursor_fg = "${cursorFg}"
cursor_border = "${cursor}"
selection_bg = "${selectionBg}"
selection_fg = "${fg}"
ansi = ${JSON.stringify(ansi)}
brights = ${JSON.stringify(brights)}

[metadata]
name = ${JSON.stringify(name)}
`;
};
