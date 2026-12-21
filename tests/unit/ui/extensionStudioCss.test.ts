import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("ExtensionStudio CSS (Unified Floating Dock)", () => {
  it("keeps the extension tool chrome independent from generated theme appearance", () => {
    const source = readFileSync("src/product/ExtensionStudio.tsx", "utf8");
    const css = readFileSync("src/product/ExtensionStudio.module.css", "utf8");

    expect(source).not.toContain("inferColorScheme(theme.ui.background)");
    expect(source).not.toContain("data-theme-appearance");
    expect(css).not.toContain('.studio[data-theme-appearance="light"]');
    expect(css).not.toMatch(/(?:linear|radial|conic)-gradient\(/);
  });

  it("keeps the floating dock Hue Orb square (96px proud) and direct-child scoped in the VS Code webview", () => {
    const css = readFileSync("src/product/ExtensionStudio.module.css", "utf8");
    const colorFieldRule = css.match(
      /\.dockMount :global\(\[class\*="color-field"\]\) \{(?<body>[^}]+)\}/,
    )?.groups?.body;
    const orbSeatRule = css.match(
      /\.dockMount :global\(\[class\*="hue-orb-seat"\]\) \{(?<body>[^}]+)\}/,
    )?.groups?.body;

    expect(css).toContain('.dockMount > :global([class*="color-composer"])');
    expect(css).not.toMatch(/\.dockMount :global\(\[class\*="color-composer"\]\) \{/);
    expect(orbSeatRule).toContain("align-self: flex-start");
    expect(orbSeatRule).toContain("margin-top: var(--cb-orb-proud-offset)");
    expect(colorFieldRule).toContain("aspect-ratio: 1 / 1");
    expect(colorFieldRule).toContain("inline-size: var(--cb-orb-size-dock)");
    expect(colorFieldRule).toContain("block-size: var(--cb-orb-size-dock)");
  });

  it("locks the Live toggle to a fixed width and reserves dock clearance inside full-height editorShell", () => {
    const css = readFileSync("src/product/ExtensionStudio.module.css", "utf8");
    const liveBtnRule = css.match(/\.liveFixedBtn \{(?<body>[^}]+)\}/)?.groups?.body;
    const workspaceRule = css.match(/\.workspace \{(?<body>[^}]+)\}/)?.groups?.body;
    const editorShellRule = css.match(/\.editorShell \{(?<body>[^}]+)\}/)?.groups?.body;

    expect(liveBtnRule).toContain("width: 84px");
    expect(liveBtnRule).toContain("flex: 0 0 84px");
    expect(workspaceRule).toContain("min-height: 0");
    expect(workspaceRule).not.toContain("padding-bottom:");
    expect(editorShellRule).toContain("box-sizing: border-box");
    expect(editorShellRule).toContain("padding-bottom: var(--cb-workspace-dock-clearance)");
  });

  it("lets the VS Code webview stage flex/scroll cleanly without clipping", () => {
    const css = readFileSync("src/product/WebviewShell.module.css", "utf8");
    const shellRule = css.match(/\.shell \{(?<body>[^}]+)\}/)?.groups?.body;
    const stageRule = css.match(/\.stage \{(?<body>[^}]+)\}/)?.groups?.body;

    expect(shellRule).toContain("height: 100vh");
    expect(shellRule).toContain("overflow: hidden");
    expect(stageRule).toContain("min-height: 0");
    expect(stageRule).toContain("overflow: auto");
  });

  it("keeps VS Code webview shell chrome stable while generated themes change", () => {
    const css = readFileSync("src/product/WebviewShell.module.css", "utf8");

    expect(css).not.toContain('.shell:has([data-theme-appearance="light"])');
    expect(css).toContain("--huefy-webview-bg: var(--cb-page-bg);");
    expect(css).toContain("--huefy-webview-surface: var(--cb-glass-surface-strong);");
    expect(css).toContain("--huefy-webview-primary-bg: var(--cb-accent-primary);");
    expect(css).not.toContain("--huefy-webview-primary-bg: var(--vscode-button-background");
  });

  it("keeps the expanded composer scrollable in side-by-side and narrow layouts", () => {
    const css = readFileSync("src/product/ExtensionStudio.module.css", "utf8");
    const stageAreaFloating = css.match(
      /\.studio\.studioComposerFloating \.stageArea \{(?<body>[^}]+)\}/,
    )?.groups?.body;
    const floatingComposer = css.match(
      /\.studio\.studioComposerFloating\s+\.dockMount\s+>\s+:global\(\[class\*="color-composer"\]:not\(\[class\*="color-composer-toast"\]\)\)\s*\{(?<body>[^}]+)\}/,
    )?.groups?.body;
    const floatingOrb = css.match(
      /\.studio\.studioComposerFloating \.dockMount :global\(\[class\*="color-field"\]\) \{(?<body>[^}]+)\}/,
    )?.groups?.body;
    const narrowSection = css.slice(css.indexOf("@media (max-width: 600px)"));

    expect(stageAreaFloating).toContain("grid-template-columns: minmax(0, 1fr) 304px");
    expect(floatingComposer).toContain("display: grid");
    expect(floatingComposer).toContain("overflow-y: auto");
    expect(floatingOrb).toContain("inline-size: var(--cb-orb-size-expanded)");
    expect(css).toContain(".studio.studioComposerFloating .dockTools {\n  display: none;");
    expect(narrowSection).toContain("grid-template-columns: minmax(0, 1fr);");
  });
});
