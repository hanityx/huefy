import type { Theme, TokenKey } from "@/shared/model/models";
import { cloneTheme, tokenKeys } from "@/shared/model/models";
import { adjustOklch, enforceContrast, isDarkColor, normalizeHex } from "@/shared/domain/colorMath";

export type ReferenceSuggestionId = "refined" | "cooler" | "warmer";

// Reference suggestions are deterministic theme variants used by the compare
// workflow, separate from the random palette generator.
const shiftUiSurface = (
  theme: Theme,
  nextBackground: string,
  selectionShift: { dl?: number; dc?: number; dh?: number },
  activeLineShift: { dl?: number; dc?: number; dh?: number },
  foregroundShift: { dl?: number; dc?: number; dh?: number },
) => ({
  background: normalizeHex(nextBackground, theme.ui.background),
  foreground: enforceContrast(adjustOklch(theme.ui.foreground, foregroundShift), nextBackground, 7),
  selection: enforceContrast(
    adjustOklch(theme.ui.selection, selectionShift),
    nextBackground,
    1.35,
    true,
  ),
  activeLine: enforceContrast(
    adjustOklch(theme.ui.activeLine, activeLineShift),
    nextBackground,
    1.12,
    true,
  ),
});

const buildReferenceTokens = (
  theme: Theme,
  nextBackground: string,
  shifts: Partial<Record<TokenKey, { dl?: number; dc?: number; dh?: number }>>,
) =>
  tokenKeys.reduce(
    (acc, key) => {
      const allowLower = key === "comment";
      const current = theme.tokens[key];
      const shifted = adjustOklch(current.color, shifts[key] ?? {});
      acc[key] = {
        ...current,
        color: enforceContrast(shifted, nextBackground, allowLower ? 3.2 : 4.5, allowLower),
      };
      return acc;
    },
    {} as Theme["tokens"],
  );

export const buildReferenceSuggestionTheme = (
  theme: Theme,
  suggestionId: ReferenceSuggestionId,
): Theme => {
  const next = cloneTheme(theme);
  const darkBg = isDarkColor(theme.ui.background);

  if (suggestionId === "refined") {
    const nextBackground = adjustOklch(theme.ui.background, {
      dl: darkBg ? -0.018 : 0.018,
      dc: -0.008,
    });
    next.name = `${theme.name} Refined`;
    next.ui = shiftUiSurface(
      theme,
      nextBackground,
      { dl: darkBg ? 0.08 : -0.08, dc: 0.02, dh: 6 },
      { dl: darkBg ? 0.045 : -0.045, dc: 0.01 },
      { dl: darkBg ? 0.025 : -0.025 },
    );
    next.tokens = buildReferenceTokens(theme, nextBackground, {
      keyword: { dc: 0.018, dh: 6 },
      string: { dc: 0.012, dh: 4 },
      number: { dc: 0.01, dh: 8 },
      comment: { dc: -0.01, dl: darkBg ? 0.03 : -0.03 },
      type: { dc: 0.018, dh: -4 },
      function: { dc: 0.02, dh: 8 },
      variable: { dl: darkBg ? 0.02 : -0.02 },
      operator: { dl: darkBg ? 0.025 : -0.025 },
      property: { dc: 0.015, dh: -6 },
      error: { dc: 0.01 },
    });
    next.typography = {
      ...theme.typography,
      editorLineHeight: Math.max(
        1.35,
        Number((theme.typography.editorLineHeight - 0.04).toFixed(2)),
      ),
      terminalLineHeight: Math.max(
        1.05,
        Number((theme.typography.terminalLineHeight - 0.03).toFixed(2)),
      ),
    };
  }

  if (suggestionId === "cooler") {
    const nextBackground = adjustOklch(theme.ui.background, {
      dh: -14,
      dc: 0.01,
      dl: darkBg ? -0.005 : 0.005,
    });
    next.name = `${theme.name} Cool Focus`;
    next.ui = shiftUiSurface(
      theme,
      nextBackground,
      { dl: darkBg ? 0.1 : -0.1, dc: 0.03, dh: -18 },
      { dl: darkBg ? 0.05 : -0.05, dc: 0.01, dh: -8 },
      { dh: -4 },
    );
    next.tokens = buildReferenceTokens(theme, nextBackground, {
      keyword: { dh: -18, dc: 0.02 },
      string: { dh: -10, dc: 0.005 },
      number: { dh: -8, dc: 0.012 },
      comment: { dh: -6, dc: -0.012 },
      type: { dh: -20, dc: 0.02 },
      function: { dh: -16, dc: 0.02 },
      variable: { dh: -6, dl: darkBg ? 0.015 : -0.015 },
      operator: { dh: -8, dl: darkBg ? 0.02 : -0.02 },
      property: { dh: -20, dc: 0.018 },
      error: { dh: -8 },
    });
  }

  if (suggestionId === "warmer") {
    const nextBackground = adjustOklch(theme.ui.background, {
      dh: 14,
      dc: 0.012,
      dl: darkBg ? -0.004 : 0.004,
    });
    next.name = `${theme.name} Warm Studio`;
    next.ui = shiftUiSurface(
      theme,
      nextBackground,
      { dl: darkBg ? 0.1 : -0.1, dc: 0.03, dh: 18 },
      { dl: darkBg ? 0.05 : -0.05, dc: 0.01, dh: 8 },
      { dh: 4 },
    );
    next.tokens = buildReferenceTokens(theme, nextBackground, {
      keyword: { dh: 16, dc: 0.018 },
      string: { dh: 18, dc: 0.02 },
      number: { dh: 16, dc: 0.012 },
      comment: { dh: 10, dc: -0.01 },
      type: { dh: 12, dc: 0.01 },
      function: { dh: 18, dc: 0.018 },
      variable: { dh: 8, dl: darkBg ? 0.012 : -0.012 },
      operator: { dh: 10, dl: darkBg ? 0.015 : -0.015 },
      property: { dh: 14, dc: 0.014 },
      error: { dh: 6 },
    });
  }

  next.meta.updatedAt = Date.now();
  return next;
};
