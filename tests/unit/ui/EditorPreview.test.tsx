import React from "react";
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
});
