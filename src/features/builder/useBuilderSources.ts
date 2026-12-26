import { useState } from "react";
import { saveFamousThemeId } from "@/shared/infra/storage";
import {
  famousThemes,
  type FamousTheme,
  type FamousThemeAppearanceFilter,
} from "@/shared/model/famousThemes";
import { famousThemeNoteMessageKey } from "@/shared/model/i18n";
import type { BuilderPanelProps } from "./BuilderPanel.types";
import { getFamousThemeName, pickFamousThemeSwatches } from "./builderPanelThemeItems";
import { useBuilderThemeImport } from "./useBuilderThemeImport";

/** Runs in the panel, not in the sheet: a search or half-pasted JSON must survive
 * closing the sheet and moving between the dock and the phone tabs. */
export function useBuilderSources({
  t,
  theme,
  reference,
  pins,
  mutations,
  portableSource,
  onAppearanceChange,
}: Pick<
  BuilderPanelProps,
  "t" | "theme" | "reference" | "pins" | "mutations" | "portableSource" | "onAppearanceChange"
>) {
  const [query, setQuery] = useState("");
  const [appearance, setAppearance] = useState<FamousThemeAppearanceFilter>("all");
  const themeImport = useBuilderThemeImport({
    portableSource,
    onApplyPopularTheme: mutations.applyPopularTheme,
    onLoadReferenceJson: reference.loadReferenceJson,
  });

  const isActive = (sample: FamousTheme) =>
    !portableSource.active && theme.name === getFamousThemeName(sample.json, sample.label);
  const toItem = (sample: FamousTheme) => ({
    key: `famous-${sample.id}`,
    label: sample.label,
    detail: t(famousThemeNoteMessageKey(sample.id)),
    swatches: pickFamousThemeSwatches(sample.json),
    active: isActive(sample),
    apply: () => {
      saveFamousThemeId(sample.id);
      mutations.applyPopularTheme(sample.json, sample.label);
      themeImport.cancelPendingImport();
      reference.loadReferenceJson(sample.json);
      onAppearanceChange(sample.appearance);
    },
  });

  return {
    query,
    setQuery,
    appearance,
    setAppearance,
    themeImport,
    toItem,
    quickItems: famousThemes.slice(0, 4).map(toItem),
    activeLabel: famousThemes.find(isActive)?.label,
    pins: {
      ...pins,
      applyPin: (index: number) => {
        // A deliberate palette choice supersedes a file still being read.
        themeImport.cancelPendingImport();
        pins.applyPin(index);
      },
    },
  };
}

export type BuilderSources = ReturnType<typeof useBuilderSources>;
