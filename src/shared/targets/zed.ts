import { deriveAnsiPalette } from "@/shared/domain/ansiPalette";
import { detectThemeAppearance } from "@/shared/domain/themePairGenerator";
import { mutedForeground, tokenKeys, type Theme } from "@/shared/model/models";

export const buildZedThemeJson = (theme: Theme): string => {
  const name = theme.name.trim() || "Huefy";
  const { background, foreground, selection, activeLine } = theme.ui;
  const tokens = theme.tokens;
  const ansi = deriveAnsiPalette(theme);
  const muted = mutedForeground(theme);
  const syntax = Object.fromEntries(tokenKeys.map((key) => [key, { color: tokens[key].color }]));
  const terminal = Object.fromEntries(
    Object.entries(ansi)
      .filter(([key]) => !["foreground", "background", "cursor"].includes(key))
      .map(([key, value]) => [
        "terminal.ansi." + key.replace(/^bright/, "bright_").toLowerCase(),
        value,
      ]),
  );
  const style = {
    background,
    text: foreground,
    "text.muted": muted,
    "text.accent": tokens.keyword.color,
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
    players: [{ cursor: ansi.cursor, selection, background: ansi.cursor }],
    error: tokens.error.color,
    warning: ansi.yellow,
    info: ansi.blue,
    hint: ansi.cyan,
    created: ansi.green,
    modified: ansi.yellow,
    deleted: ansi.red,
    "terminal.background": background,
    "terminal.foreground": foreground,
    ...terminal,
    syntax: {
      ...syntax,
      boolean: syntax.number,
      constant: syntax.number,
      "comment.doc": syntax.comment,
      "function.method": syntax.function,
      "variable.special": syntax.variable,
      "string.escape": syntax.operator,
      constructor: syntax.type,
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
