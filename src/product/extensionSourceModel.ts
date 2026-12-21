import { detectThemeAppearance } from "@/shared/domain/colorEngine";
import {
  countVsCodeThemeRoles,
  parseVsCodeJsonc,
  parseVsCodeThemeValue,
} from "@/shared/infra/vscodeParser";
import type {
  InstalledThemeEntry,
  InstalledThemePreview,
} from "@/shared/infra/vscodeBridgeMessages";
import { famousThemes, filterFamousThemes } from "@/shared/model/famousThemes";
import { famousThemeNoteMessageKey, translate, type Locale } from "@/shared/model/i18n";
import { defaultTheme, type Theme } from "@/shared/model/models";

export type PickerTab = "installed" | "samples";

export type PickerItemModel = {
  id: string;
  label: string;
  subline: string;
  extensionDisplay: string;
  kind: "dark" | "light";
  isHostActive: boolean;
  isEditingSource: boolean;
  palette?: InstalledThemePreview;
} & ({ source: "installed" } | { source: "sample"; sampleValue: unknown });

const themeToPreviewPalette = (theme: Theme, rolesFound: number): InstalledThemePreview => ({
  kind: detectThemeAppearance(theme),
  bg: theme.ui.background,
  fg: theme.ui.foreground,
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
  rolesFound,
});

const isLightUiTheme = (uiTheme?: string, label?: string): boolean => {
  if (uiTheme === "vs" || uiTheme === "hc-light") return true;
  if (uiTheme === "vs-dark" || uiTheme === "hc-black") return false;
  return Boolean(label && /\blight\b/i.test(label));
};

// The built-in JSON strings are immutable. Parse each once, only if Samples
// is opened. Keep the raw document so selection can use the current draft
// (not the preview defaults) for any roles omitted by the sample.
const parseSamples = () =>
  famousThemes.map((sample) => {
    const parsed = parseVsCodeJsonc(sample.json);
    return {
      sample,
      parsed,
      palette: themeToPreviewPalette(
        parseVsCodeThemeValue(parsed, defaultTheme),
        countVsCodeThemeRoles(parsed),
      ),
    };
  });

let samples: ReturnType<typeof parseSamples> | undefined;

const normalizeInstalledSearch = (value: string) => value.normalize("NFC").toLowerCase();

export function pickerItems(
  tab: PickerTab,
  installed: readonly InstalledThemeEntry[],
  sourceId: string | undefined,
  sampleLabel: string,
  query: string,
  locale: Locale = "en",
) {
  const search = normalizeInstalledSearch(query.trim());
  const matches = (value: string) => normalizeInstalledSearch(value).includes(search);
  const dark: PickerItemModel[] = [];
  const light: PickerItemModel[] = [];
  const add = (item: PickerItemModel) => (item.kind === "dark" ? dark : light).push(item);

  if (tab === "installed") {
    for (const entry of installed) {
      if (
        search &&
        !matches(entry.label) &&
        !matches(entry.extensionId) &&
        !matches(entry.extensionName ?? "")
      )
        continue;
      add({
        source: "installed",
        id: entry.id,
        label: entry.label,
        subline: entry.extensionId,
        extensionDisplay: entry.extensionId,
        isHostActive: Boolean(entry.isActive),
        isEditingSource: sourceId !== undefined && entry.id === sourceId,
        kind:
          entry.preview?.kind ?? (isLightUiTheme(entry.uiTheme, entry.label) ? "light" : "dark"),
        // A previous draft contains inferred colors. It cannot prove 14/14
        // coverage if the host has supplied no measured preview for this file.
        palette: entry.preview,
      });
    }
  } else {
    samples ??= parseSamples();
    const matchedIds = new Set(filterFamousThemes(famousThemes, query).map((item) => item.id));
    for (const { sample, parsed, palette } of samples) {
      if (search && !matchedIds.has(sample.id)) continue;
      add({
        source: "sample",
        id: sample.id,
        label: sample.label,
        subline: translate(locale, famousThemeNoteMessageKey(sample.id)),
        extensionDisplay: sampleLabel,
        isHostActive: false,
        isEditingSource: sourceId !== undefined && sourceId === sample.id,
        kind: palette.kind,
        palette,
        sampleValue: parsed,
      });
    }
  }

  return { dark, light, ordered: [...dark, ...light] };
}
