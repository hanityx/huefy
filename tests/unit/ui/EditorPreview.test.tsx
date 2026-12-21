import React from "react";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import EditorPreview from "../../../src/features/editor/EditorPreview";
import { defaultTheme } from "../../../src/shared/model/models";

describe("EditorPreview", () => {
  it("renders the editor container with an explicit aria-label", () => {
    const markup = renderToStaticMarkup(
      <EditorPreview
        value="const status = 'ok';"
        theme={defaultTheme}
        language="ts"
        ariaLabel="Builder preview"
        loadingText="Loading preview…"
        unavailableText="Live editor unavailable."
      />,
    );

    expect(markup).toContain('aria-label="Builder preview"');
    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain('role="status"');
    expect(markup).toContain("Loading preview…");
    expect(markup).not.toContain("<pre");
  });

  it("routes discrete theme refreshes through the Monaco scheduler with 0ms delay", () => {
    const source = readFileSync("src/features/editor/EditorPreview.tsx", "utf8");

    expect(source).toContain("createMonacoThemeRefreshScheduler");
    expect(source).toContain("themeRefreshSchedulerRef.current?.schedule");
    expect(source).toContain("MONACO_THEME_REFRESH_DELAY_MS");
    expect(source).not.toContain("themeRefreshFrameRef");
  });

  it("routes live drag updates through the native theme controller and hooks font remeasure", () => {
    const source = readFileSync("src/features/editor/EditorPreview.tsx", "utf8");

    expect(source).toContain("createMonacoLivePreviewController");
    expect(source).toContain("controller.updateLiveTheme(theme)");
    expect(source).toContain("controller.commitTheme(theme)");
    expect(source).toContain("attachMonacoFontRemeasure");
    expect(source).toContain("remeasureFonts()");
    expect(source).not.toContain("getComputedStyle");
  });

  it("keeps read-only changes routed through Monaco options and blocks read-only edits", () => {
    const source = readFileSync("src/features/editor/EditorPreview.tsx", "utf8");

    expect(source).toContain("readOnlyRef.current = readOnly");
    expect(source).toContain("monacoTools.buildMonacoEditorOptions(themeRef.current, readOnly");
    expect(source).toContain("editor.updateOptions(");
    expect(source).toContain("if (readOnlyRef.current || !onChangeRef.current) return;");
  });

  it("keeps Monaco hosts sized by the VS Code preview shell", () => {
    const source = readFileSync("src/shared/ui/VscodePreviewShell.module.css", "utf8");
    const shellSource = readFileSync("src/shared/ui/VscodePreviewShell.tsx", "utf8");

    expect(source).toContain('[data-preview-engine="monaco"]');
    expect(source).toMatch(/min-height:\s*430px/);
    expect(source).not.toContain("grid-template-columns: minmax(0, 1fr) 60px");
    expect(shellSource).not.toContain("styles.minimap");
  });
});
