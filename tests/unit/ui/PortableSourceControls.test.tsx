import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { translate } from "../../../src/shared/model/i18n";
import {
  computePortableSourceId,
  parsePortableThemeCandidate,
} from "../../../src/features/builder/builderThemeImport";
import { PortableSourceControls } from "../../../src/features/builder/PortableSourceControls";
import type { PortableSourceEditor } from "../../../src/features/builder/BuilderPanel.types";
import { cloneTheme, defaultTheme, type Theme } from "../../../src/shared/model/models";
import { savePortableSourceBaseline } from "../../../src/shared/infra/storage";

const t = translate.bind(null, "en");

const source: PortableSourceEditor = {
  active: true,
  sourceName: null,
  editable: null,
  diverged: false,
  resumeUnavailable: true,
  baselineUnavailable: true,
  storageIssue: false,
  edits: {},
  importOriginal: () => false,
  editOriginal: () => false,
  downloadOriginal: () => false,
};

describe("portable source comparison recovery", () => {
  it("offers a generated palette, not another purported original download", () => {
    const html = renderToStaticMarkup(
      <PortableSourceControls t={t} source={source} onDownloadEditedPalette={() => {}} />,
    );
    expect(html).toContain("Download edited palette JSON");
    expect(html).toContain("a new Huefy palette, not a copy of the original file");
    expect(html).not.toContain("Use Export to download the edited palette");
  });

  it("keeps existing desktop guidance and ordinary file reattachment separate", () => {
    const desktop = renderToStaticMarkup(<PortableSourceControls t={t} source={source} />);
    expect(desktop).toContain("Use Export to download the edited palette");
    expect(desktop).not.toContain("Download edited palette JSON");

    const missingFile = renderToStaticMarkup(
      <PortableSourceControls
        t={t}
        source={{ ...source, baselineUnavailable: false }}
        onDownloadEditedPalette={() => {}}
      />,
    );
    expect(missingFile).toContain("Choose the same original file again");
    expect(missingFile).toContain("Reconnect original file");
    expect(missingFile).not.toContain("Download edited palette JSON");
  });

  it("omits the Undo instruction after reload when canUndo is false and offers restoring original-only edits", () => {
    const divergedSource: PortableSourceEditor = {
      ...source,
      resumeUnavailable: false,
      baselineUnavailable: false,
      diverged: true,
    };

    const postReload = renderToStaticMarkup(
      <PortableSourceControls
        t={t}
        source={divergedSource}
        canUndo={false}
        onRestoreOriginalEdits={() => true}
      />,
    );
    expect(postReload).not.toContain("Undo those edits");
    expect(postReload).toContain("Restore original-only edits");

    const inSession = renderToStaticMarkup(
      <PortableSourceControls
        t={t}
        source={divergedSource}
        canUndo
        onRestoreOriginalEdits={() => true}
      />,
    );
    expect(inSession).toContain("Undo those edits");
    expect(inSession).not.toContain("Restore original-only edits");
  });
});

describe("portable source semantic reconnect and post-reload divergence recovery", () => {
  afterEach(() => {
    vi.doUnmock("react");
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  it("reattaches a reformatted copy of the same file while preserving saved edits and marks post-reload divergence non-undoable", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
        clear: () => store.clear(),
      },
    });

    const originalText = [
      "// Original formatting",
      "{",
      '  "name": "Solar Harbor",',
      '  "colors": { "editor.background": "#182430", "editor.selectionBackground": "#587bb640" }',
      "}",
    ].join("\n");
    const reformattedText = [
      "{",
      '    "colors": { "editor.selectionBackground": "#587bb640", "editor.background": "#182430" },',
      '    "name": "Solar Harbor"',
      "}",
    ].join("\r\n");
    const differentText = JSON.stringify({
      name: "Solar Harbor",
      colors: { "editor.background": "#182431", "editor.selectionBackground": "#587bb640" },
    });

    const parsedOriginal = parsePortableThemeCandidate(originalText, "solar");
    const parsedReformatted = parsePortableThemeCandidate(reformattedText, "solar");
    const parsedDifferent = parsePortableThemeCandidate(differentText, "solar");
    expect(parsedOriginal.ok && parsedReformatted.ok && parsedDifferent.ok).toBe(true);
    if (!parsedOriginal.ok || !parsedReformatted.ok || !parsedDifferent.ok) return;

    const idOriginal = await computePortableSourceId(
      parsedOriginal.document,
      parsedOriginal.label,
      globalThis.crypto.subtle,
    );
    const idReformatted = await computePortableSourceId(
      parsedReformatted.document,
      parsedReformatted.label,
      globalThis.crypto.subtle,
    );
    const idDifferent = await computePortableSourceId(
      parsedDifferent.document,
      parsedDifferent.label,
      globalThis.crypto.subtle,
    );

    expect(idReformatted).toBe(idOriginal);
    expect(idDifferent).not.toBe(idOriginal);

    // Simulate post-reload state: baseline is saved, theme has both portable edit (background)
    // and an unrelated general palette edit (keyword) made before reload.
    const savedBaseline = cloneTheme(defaultTheme);
    savedBaseline.name = "Solar Harbor";
    savedBaseline.ui.background = "#182430";
    expect(savePortableSourceBaseline(idOriginal, savedBaseline)).toBe(true);

    let activeTheme: Theme = cloneTheme(savedBaseline);
    activeTheme.ui.background = "#223344";
    activeTheme.tokens.keyword.color = "#ffaa00"; // General palette edit before reload!
    activeTheme.meta.portableSource = { id: idOriginal, edits: { background: "#223344" } };

    const states: unknown[] = [];
    const effects: Array<() => void> = [];
    let sc = 0;
    const reactMock = {
      useState: <S,>(init: S | (() => S)) => {
        const i = sc++;
        if (!(i in states)) states[i] = typeof init === "function" ? (init as () => S)() : init;
        const set = (u: S | ((p: S) => S)) => {
          const next = typeof u === "function" ? (u as (p: S) => S)(states[i] as S) : u;
          states[i] = next;
        };
        return [states[i] as S, set] as const;
      },
      useCallback: <T,>(fn: T) => fn,
      useMemo: <T,>(fn: () => T) => fn(),
      useEffect: (fn: () => void | (() => void)) => {
        effects.push(() => {
          fn();
        });
      },
    };

    vi.resetModules();
    vi.doMock("react", () => reactMock);
    const { usePortableThemeSource: runPortableSource } =
      await import("../../../src/app/builder/usePortableThemeSource");
    const { getPortableSourceMeta: readPortableMeta } =
      await import("../../../src/features/builder/builderThemeImport");
    const pushTheme = vi.fn((next: Theme) => {
      activeTheme = next;
    });
    const showOriginal = vi.fn();

    const renderHook = () => {
      sc = 0;
      const result = runPortableSource({ theme: activeTheme, pushTheme, showOriginal });
      for (const run of effects.splice(0)) run();
      return result;
    };

    const beforeReconnect = renderHook();
    expect(beforeReconnect.resumeUnavailable).toBe(true);
    expect(readPortableMeta(beforeReconnect)?.expectedId).toBe(idOriginal);

    // Reconnecting the reformatted file preserves saved edits and does NOT call pushTheme to wipe them!
    expect(
      beforeReconnect.importOriginal(
        parsedReformatted.document,
        parsedReformatted.label,
        idReformatted,
      ),
    ).toBe(true);
    expect(pushTheme).not.toHaveBeenCalled();

    const afterReconnect = renderHook();
    expect(afterReconnect.resumeUnavailable).toBe(false);
    expect(afterReconnect.edits).toEqual({ background: "#223344" });
    expect(afterReconnect.diverged).toBe(true);

    // Because divergence existed before reload, canUndoDivergence is false, and restoreOriginalEdits fixes it!
    const meta = readPortableMeta(afterReconnect);
    expect(meta?.canUndoDivergence).toBe(false);
    expect(meta?.restoreOriginalEdits?.()).toBe(true);
    expect(pushTheme).toHaveBeenCalledTimes(1);
    expect(activeTheme.ui.background).toBe("#223344");
    expect(activeTheme.tokens.keyword.color).toBe(savedBaseline.tokens.keyword.color);
    expect(activeTheme.meta.portableSource).toEqual({
      id: idOriginal,
      edits: { background: "#223344" },
    });

    const afterRestore = renderHook();
    expect(afterRestore.diverged).toBe(false);
  });
});
