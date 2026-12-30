import { type ColorBlindMode } from "@/shared/domain/colorEngine";
import { DEFAULT_RECIPE, type ThemeRecipe } from "@/shared/domain/themeRecipe";
import type { FineTuneUiRole } from "@/shared/infra/vscode";
import type { MessageKey } from "@/shared/model/i18n";
import { tokenKeys, type TokenKey } from "@/shared/model/models";
import { SURFACE_DEFAULTS } from "@/shared/model/surfaceDefaults";
import type { ExtensionStudioCopyKey } from "@/extension/extensionStudioCopy";
import type { presentExtensionStudioStatus } from "@/extension/extensionStudioStatus";

export type StudioTranslate = (
  key: ExtensionStudioCopyKey,
  params?: Record<string, string | number>,
) => string;

export type SharedTranslate = (key: MessageKey, params?: Record<string, string | number>) => string;

export type StudioStatusModel = ReturnType<typeof presentExtensionStudioStatus>;

export type DeeplinkRecipe = {
  sequence: number;
  commandId?: string;
  hostCommandId?: string;
  recipe: string;
};

export type ExtSheet = "finetune" | "tools" | "export";

export type FineTuneRole = { kind: "ui"; key: FineTuneUiRole } | { kind: "token"; key: TokenKey };

export const DEFAULT_EXTENSION_RECIPE: ThemeRecipe = {
  ...DEFAULT_RECIPE,
  name: "Huefy Graphite",
  hue: 222,
  overrides: {
    ...SURFACE_DEFAULTS.dark,
    keyword: "#8ab4f8",
    function: "#5fd4d0",
    string: "#b5e28a",
    number: "#ffb36b",
    comment: "#787e88",
    type: "#f2cf7a",
    variable: "#dde1e7",
    operator: "#9aa4b2",
    property: "#c8d0da",
    error: "#f4707c",
  },
};

export const sheetInitialFocus = (sheet: ExtSheet) =>
  sheet === "finetune"
    ? 'input[type="text"]:not(:disabled)'
    : "button:not(:disabled), input:not(:disabled)";

export const EDITOR_ROLES: readonly { key: FineTuneUiRole; labelKey: ExtensionStudioCopyKey }[] = [
  { key: "background", labelKey: "ui.background" },
  { key: "foreground", labelKey: "ui.foreground" },
  { key: "selection", labelKey: "ui.selection" },
  { key: "activeLine", labelKey: "ui.activeLine" },
];

export const SYNTAX_COL_1: readonly TokenKey[] = tokenKeys.slice(0, 5);
export const SYNTAX_COL_2: readonly TokenKey[] = tokenKeys.slice(5);

export const CVD_MODES: readonly { mode: ColorBlindMode; labelKey: MessageKey }[] = [
  { mode: "none", labelKey: "studio.cvdNormal" },
  { mode: "protanopia", labelKey: "studio.cvdProtan" },
  { mode: "deuteranopia", labelKey: "studio.cvdDeutan" },
  { mode: "tritanopia", labelKey: "studio.cvdTritan" },
];

export const nextVariantName = (
  baseName: string,
  existing: readonly { name: string }[],
): string => {
  let index = existing.length + 1;
  while (existing.some((variant) => variant.name === `${baseName} #${index}`)) index++;
  return `${baseName} #${index}`;
};
