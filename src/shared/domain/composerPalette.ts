import type { Theme } from "@/shared/model/models";

export type ComposerPalette = {
  background: string;
  foreground: string;
  keyword: string;
  function: string;
  string: string;
  number: string;
  comment: string;
  type: string;
  variable: string;
  operator: string;
  property: string;
  error: string;
  selection: string;
  activeLine: string;
};

export const themeToComposerPalette = (theme: Pick<Theme, "ui" | "tokens">): ComposerPalette => ({
  background: theme.ui.background,
  foreground: theme.ui.foreground,
  selection: theme.ui.selection,
  activeLine: theme.ui.activeLine,
  keyword: theme.tokens.keyword.color,
  function: theme.tokens.function.color,
  string: theme.tokens.string.color,
  number: theme.tokens.number.color,
  comment: theme.tokens.comment.color,
  type: theme.tokens.type.color,
  variable: theme.tokens.variable.color,
  operator: theme.tokens.operator.color,
  property: theme.tokens.property.color,
  error: theme.tokens.error.color,
});
