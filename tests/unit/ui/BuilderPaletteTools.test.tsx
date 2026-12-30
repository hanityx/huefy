import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BuilderPaletteTools } from "../../../src/features/builder/BuilderPaletteTools";
import { buildPaletteToolPreviews } from "../../../src/features/builder/usePaletteToolPreviews";
import type { ColorBlindMode } from "../../../src/shared/domain/colorEngine";
import { translate } from "../../../src/shared/model/i18n";
import { cloneTheme, defaultTheme, tokenKeys, type Theme } from "../../../src/shared/model/models";

const themeWith = (background: string, colors: readonly string[]): Theme => {
  const theme = cloneTheme(defaultTheme);
  theme.ui.background = background;
  theme.ui.foreground = "#0000ff";
  tokenKeys.forEach((key, index) => (theme.tokens[key].color = colors[index]));
  return theme;
};

const render = (theme: Theme, colorBlindMode: ColorBlindMode = "none") =>
  renderToStaticMarkup(
    <BuilderPaletteTools
      t={(key, params) => translate("en", key, params)}
      theme={theme}
      colorBlindMode={colorBlindMode}
      onSetColorBlindMode={() => {}}
      history={{ canUndo: false, undo: () => {} }}
      tools={{
        ...buildPaletteToolPreviews(theme, "AA"),
        setWcagTarget: () => {},
        fixContrast: () => {},
        flipPair: () => {},
      }}
    />,
  );

// Ten grays, far enough apart to tell from each other in every simulation.
const grays = tokenKeys.map(
  (_, index) => `#${(index * 25 + 24).toString(16).padStart(2, "0").repeat(3)}`,
);

const closest = (markup: string) => [
  Number(/ΔE ([\d.]+)</.exec(markup)?.[1]),
  /tools-sep-(close|clear)/.exec(markup)?.[1],
];
const distinguishable = (markup: string) => /\d+ \/ \d+/.exec(markup)?.[0];

describe("BuilderPaletteTools", () => {
  it("calls two token colors close below ΔE 6", () => {
    const near = [...grays];
    near[1] = "#252525";
    expect(closest(render(themeWith("#000000", grays)))).toEqual([7.5, "clear"]);
    expect(closest(render(themeWith("#000000", near)))).toEqual([5.5, "close"]);
  });

  it("counts a comment hidden in the background as not distinguishable", () => {
    const comment = grays[tokenKeys.indexOf("comment")];
    expect(distinguishable(render(themeWith("#000000", grays), "protanopia"))).toBe("45 / 45");
    expect(distinguishable(render(themeWith(comment, grays), "protanopia"))).toBe("44 / 45");
  });
});
