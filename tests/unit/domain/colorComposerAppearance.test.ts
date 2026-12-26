import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getComposerDisplayName } from "../../../src/features/builder/composer/colorComposerDisplayName";

describe("ColorComposer appearance styling", () => {
  it("uses an appearance-safe generated name instead of showing a mismatched base theme", () => {
    const t = (key: string) => key;
    expect(getComposerDisplayName("Tokyo Night", "light", t)).toBe("composer.generatedLight");
    expect(getComposerDisplayName("Morning Paper", "dark", t)).toBe("composer.generatedDark");
    expect(getComposerDisplayName("Dracula", "dark", t)).toBe("Dracula");
  });

  it("renders and exports the imported name before falling back to a generated one", () => {
    const source = readFileSync("src/features/builder/composer/ColorComposer.tsx", "utf8");

    expect(source).toMatch(/portableSourceName\s*\?\?\s*getComposerDisplayName\(/);
    expect(source).toContain("<strong>{composerDisplayName}</strong>");
    expect(source).toContain("name: composerDisplayName");
  });

  it("exposes the active appearance on the composer root for theme-specific chrome", () => {
    const source = readFileSync("src/features/builder/composer/ColorComposer.tsx", "utf8");

    expect(source).toContain("data-appearance={appearance}");
  });

  it("uses a light composer chrome when light appearance is active", () => {
    const css = readFileSync("src/features/builder/composer/ColorComposer.module.css", "utf8");
    const dockCss = readFileSync("src/features/builder/BuilderPanel.module.css", "utf8");

    expect(css).toContain('.color-composer[data-appearance="light"]');
    expect(css).toContain('.color-composer[data-appearance="light"] .color-composer-head strong');
    expect(css).toContain('.color-composer[data-appearance="light"] .composer-hex-row input');
    expect(css).toContain('.color-composer[data-appearance="light"] .composer-tokens span b');
    expect(css).toContain('.color-composer[data-appearance="light"] .composer-preset-name');
    expect(dockCss).toContain('.layout-dock .color-composer[data-appearance="light"]');
    expect(dockCss).toContain(
      '.layout-dock .color-composer[data-appearance="light"] .composer-inline-vscode',
    );
  });
});
