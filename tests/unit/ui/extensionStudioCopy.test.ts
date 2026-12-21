import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { translateExtensionStudio } from "../../../src/product/extensionStudioCopy";
import type { Locale } from "../../../src/shared/model/i18n";

describe("ExtensionStudio copy & unified store wiring", () => {
  it("translates VS Code webview controls for Korean", () => {
    expect(translateExtensionStudio("ko", "action.apply")).toBe("VS Code에 적용");
    expect(translateExtensionStudio("ko", "action.revert")).toBe("적용 취소");
    expect(translateExtensionStudio("ko", "nav.packs")).toBe("테마 팩");
    expect(translateExtensionStudio("ko", "live.shortOn")).toBe("라이브");
    expect(translateExtensionStudio("ko", "live.shortOff")).toBe("라이브");
    expect(translateExtensionStudio("ko", "picker.baseLabel")).toBe("기준");
  });

  it("translates VS Code webview controls for Brazilian Portuguese", () => {
    expect(translateExtensionStudio("pt-BR", "action.apply")).toBe("Aplicar no VS Code");
    expect(translateExtensionStudio("pt-BR", "action.revert")).toBe("Reverter");
    expect(translateExtensionStudio("pt-BR", "nav.studio")).toBe("Studio");
    expect(translateExtensionStudio("pt-BR", "nav.packs")).toBe("Pacotes");
    expect(translateExtensionStudio("pt-BR", "picker.baseLabel")).toBe("Origem");
  });

  it("describes source-load failure without implying any local draft was lost", () => {
    expect(translateExtensionStudio("en", "picker.failedSource")).toContain(
      "Your draft is unchanged.",
    );
    expect(translateExtensionStudio("ko", "picker.failedSource")).toContain("초안은 그대로예요.");
    expect(translateExtensionStudio("pt-BR", "picker.failedSource")).toContain(
      "Seu rascunho não foi alterado.",
    );
    expect(translateExtensionStudio("fr" as Locale, "picker.failedSource")).toBe(
      translateExtensionStudio("en", "picker.failedSource"),
    );
  });

  it("falls back to English for unsupported runtime locale strings", () => {
    expect(translateExtensionStudio("fr" as Locale, "action.apply")).toBe("Apply to VS Code");
    expect(translateExtensionStudio("fr" as Locale, "picker.baseLabel")).toBe("Source");
  });

  it("routes ExtensionStudio state through createStudioDraftStore with installed picker and 4-state handling", () => {
    const source = readFileSync("src/product/ExtensionStudio.tsx", "utf8");

    expect(source).toContain("createStudioDraftStore");
    expect(source).toContain("store.start()");
    expect(source).toContain("store.pauseForViewSwitch()");
    expect(source).toContain("store.applyExplicit()");
    expect(source).toContain("store.revertHostTheme()");
    expect(source).toContain("store.setLiveEnabled(!state.hostApply.liveEnabled)");
    expect(source).toContain("store.requestInstalledThemes()");
    expect(source).toContain("store.requestLoadInstalledTheme(themeId)");
    expect(source).toContain("store.requestActiveThemeSnapshot()");
    expect(source).toContain("store.retryPersistence()");
    expect(source).toContain("store.exportDraftJson()");
    expect(source).toContain("applyIncomingRecipe(");
    expect(source).toContain("deeplinkRecipe.recipe");
    expect(source).not.toContain("postOpenSamplesToVsCode");
  });

  it("keeps ExtensionStudio mounted across Studio/Packs switches in WebviewShell", () => {
    const shellSource = readFileSync("src/product/WebviewShell.tsx", "utf8");

    expect(shellSource).toContain('isActive={view === "create"}');
    expect(shellSource).toContain("styles.surfaceHidden");
  });

  it("routes dynamic preview colors through CSS variables instead of ad-hoc background styles", () => {
    const source = readFileSync("src/product/ExtensionStudio.tsx", "utf8");
    const canvas = readFileSync("src/product/CodePreviewCanvas.tsx", "utf8");
    const css = readFileSync("src/product/ExtensionStudio.module.css", "utf8");
    expect(source).toContain("<CodePreviewCanvas");

    expect(source).not.toContain("style={{ background:");
    expect(source).not.toContain("<i style={{ background");
    expect(canvas).toContain('"--huefy-preview-bg"');
    expect(canvas).toContain('"--huefy-preview-fg"');
    expect(css).toContain("var(--huefy-preview-bg)");
    expect(css).toContain("var(--huefy-preview-fg)");
  });

  it("keeps ExtensionStudio live apply explicit, opt-in, and wired to color engine tools", () => {
    const source = readFileSync("src/product/ExtensionStudio.tsx", "utf8");

    const previews = readFileSync("src/features/builder/usePaletteToolPreviews.ts", "utf8");

    expect(source).toContain("aria-pressed={state.hostApply.liveEnabled}");
    expect(source).toContain("usePaletteToolPreviews(editingTheme, wcagTarget, lockedRoles)");
    expect(source).toContain("store.setEditingTheme(contrastTheme)");
    expect(source).toContain("store.setEditingTheme(pairedPreviewTheme)");
    expect(previews).toContain("autoFixThemeContrast(theme, {");
    expect(previews).toContain("generatePairedTheme(theme, appearance, {");
    expect(source).toContain("checkSyntaxColorConflicts(editingTheme)");
    expect(source).toContain("simulateColorBlindTheme");
    expect(source).not.toContain("LIVE_APPLY_THROTTLE_MS");
    // The component may dismiss local feedback, but never schedule an apply.
    const withoutFeedbackExpiry = source.replace(
      /window\.setTimeout\(\(\)\s*=>\s*setStatusFeedback\(null\),\s*[\d_]+\)/,
      "",
    );
    expect(withoutFeedbackExpiry).not.toMatch(/\bset(?:Timeout|Interval)\s*\(/);
    const picker = readFileSync("src/product/ExtensionSourcePicker.tsx", "utf8");
    const model = readFileSync("src/product/extensionSourceModel.ts", "utf8");
    expect(source).toContain("<ExtensionSourcePicker");
    expect(model).not.toContain("KNOWN_INSTALLED_PALETTES");
    expect(picker).toContain("data-roles-found=");
    expect(source).toContain("copy-text-result");
  });
});
