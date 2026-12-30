import { deriveAnsiPalette, type AnsiPalette } from "@/shared/domain/ansiPalette";
import { mutedForeground, normalizeHex } from "@/shared/domain/colorMath";
import { detectThemeAppearance } from "@/shared/domain/themePairGenerator";
import { toSingleLineCommentLabel } from "@/shared/infra/terminal/utils";
import { tokenKeys, type Theme, type TokenKey } from "@/shared/model/models";

const ANSI_KEY_MAP: readonly (readonly [keyof AnsiPalette, string])[] = [
  ["black", "terminal.ansi.black"],
  ["red", "terminal.ansi.red"],
  ["green", "terminal.ansi.green"],
  ["yellow", "terminal.ansi.yellow"],
  ["blue", "terminal.ansi.blue"],
  ["magenta", "terminal.ansi.magenta"],
  ["cyan", "terminal.ansi.cyan"],
  ["white", "terminal.ansi.white"],
  ["brightBlack", "terminal.ansi.bright_black"],
  ["brightRed", "terminal.ansi.bright_red"],
  ["brightGreen", "terminal.ansi.bright_green"],
  ["brightYellow", "terminal.ansi.bright_yellow"],
  ["brightBlue", "terminal.ansi.bright_blue"],
  ["brightMagenta", "terminal.ansi.bright_magenta"],
  ["brightCyan", "terminal.ansi.bright_cyan"],
  ["brightWhite", "terminal.ansi.bright_white"],
];

export const buildZedThemeJson = (theme: Theme): string => {
  const name = toSingleLineCommentLabel(theme.name) || "Huefy";
  const background = normalizeHex(theme.ui.background, "#0b1221");
  const foreground = normalizeHex(theme.ui.foreground, "#dfe8f5");
  const selection = normalizeHex(theme.ui.selection, "#264f78");
  const activeLine = normalizeHex(theme.ui.activeLine, "#1f2a3d");
  const ansi = deriveAnsiPalette(theme);
  const cursor = normalizeHex(ansi.cursor, foreground);
  const muted = normalizeHex(mutedForeground(theme), foreground);

  const syntaxBase = Object.fromEntries(
    tokenKeys.map((key) => [key, { color: normalizeHex(theme.tokens[key].color, foreground) }]),
  ) as Record<TokenKey, { color: string }>;

  const terminal = Object.fromEntries(
    ANSI_KEY_MAP.map(([slot, zedKey]) => [zedKey, normalizeHex(ansi[slot], foreground)]),
  );

  const style = {
    background,
    text: foreground,
    "text.muted": muted,
    "text.accent": syntaxBase.keyword.color,
    "surface.background": background,
    "panel.background": background,
    "status_bar.background": activeLine,
    "tab.active_background": activeLine,
    "tab.inactive_background": background,
    "element.selected": selection,
    "editor.background": background,
    "editor.foreground": foreground,
    "editor.gutter.background": background,
    "editor.active_line.background": activeLine,
    "editor.active_line_number": foreground,
    "editor.line_number": muted,
    players: [{ cursor, selection, background: cursor }],
    error: syntaxBase.error.color,
    warning: normalizeHex(ansi.yellow, "#f7b731"),
    info: normalizeHex(ansi.blue, "#7cd4c6"),
    hint: normalizeHex(ansi.cyan, "#9cdcfe"),
    created: normalizeHex(ansi.green, "#a8dadc"),
    modified: normalizeHex(ansi.yellow, "#f7b731"),
    deleted: normalizeHex(ansi.red, "#ff6b6b"),
    "terminal.background": background,
    "terminal.foreground": foreground,
    ...terminal,
    syntax: {
      ...syntaxBase,
      boolean: syntaxBase.number,
      constant: syntaxBase.number,
      "comment.doc": syntaxBase.comment,
      "function.method": syntaxBase.function,
      "variable.special": syntaxBase.variable,
      "string.escape": syntaxBase.operator,
      constructor: syntaxBase.type,
    },
  };

  return (
    JSON.stringify(
      {
        $schema: "https://zed.dev/schema/themes/v0.2.0.json",
        name,
        author: "Huefy",
        themes: [{ name, appearance: detectThemeAppearance(theme), style }],
      },
      null,
      2,
    ) + "\n"
  );
};
