import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { getFamousThemeName } from "../../../src/features/builder/builderPanelThemeItems";
import { useBuilderSources } from "../../../src/features/builder/useBuilderSources";
import { famousThemes } from "../../../src/shared/model/famousThemes";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";

const [sample] = famousThemes;

function Probe({ imported }: { imported: boolean }) {
  const theme = cloneTheme(defaultTheme);
  theme.name = getFamousThemeName(sample.json, sample.label);
  const sources = useBuilderSources({
    t: (key) => key,
    theme,
    reference: { theme, discardPalette: () => {}, loadReferenceJson: () => {} },
    pins: { items: [], pinCurrent: () => {}, applyPin: () => {}, removePin: () => {} },
    mutations: {
      setUiColor: () => {},
      setTokenColor: () => {},
      setLockedRoles: () => {},
      applyPopularTheme: () => {},
    },
    portableSource: {
      active: imported,
      sourceName: null,
      editable: null,
      diverged: false,
      resumeUnavailable: false,
      baselineUnavailable: false,
      storageIssue: false,
      edits: {},
      importOriginal: () => false,
      editOriginal: () => false,
      downloadOriginal: () => false,
    },
    onAppearanceChange: () => {},
  });
  return (
    <>
      {sources.activeLabel ?? "no sample"} / {String(sources.toItem(sample).active)}
    </>
  );
}

describe("useBuilderSources", () => {
  it("marks the sample in use, but not for an imported file with the same name", () => {
    expect(renderToStaticMarkup(<Probe imported={false} />)).toBe(`${sample.label} / true`);
    expect(renderToStaticMarkup(<Probe imported />)).toBe("no sample / false");
  });
});
