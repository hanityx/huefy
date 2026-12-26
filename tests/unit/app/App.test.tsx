import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultTheme } from "../../../src/shared/model/models";

vi.mock("../../../src/app/controller/useAppController", () => ({
  useAppController: () => ({
    t: (key: string) => key,
    toolbarProps: {
      locale: "en",
      t: (key: string) => key,
      onSetLocale: () => {},
    },
    builder: {
      themeState: {
        theme: defaultTheme,
        toast: { visible: true, message: "Saved theme" },
      },
      reference: { theme: defaultTheme },
      history: { canUndo: false, canRedo: false, undo: () => {}, redo: () => {} },
      previewSession: { isPreviewActive: false },
      exports: { exportThemeJson: () => {} },
    },
    preview: {
      previewText: "const status = 'ok';",
      selectedPreviewLanguage: "ts",
      previewFileName: "preview.ts",
      setPreviewText: () => {},
    },
  }),
}));

import App from "../../../src/app/App";

describe("App toast", () => {
  it("renders toast as an accessible live region", () => {
    const markup = renderToStaticMarkup(<App />);

    expect(markup).toContain("Saved theme");
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain('aria-atomic="true"');
  });
});
