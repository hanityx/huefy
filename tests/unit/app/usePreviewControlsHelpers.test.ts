import { afterEach, describe, expect, it } from "vitest";
import {
  cloneTheme,
  defaultTheme,
  lockedRolesOf,
  withLockedRoles,
} from "../../../src/shared/model/models";
import {
  buildPreviewStorageSnapshot,
  loadPersistedPreviewState,
  persistPreviewState,
  resolvePreviewPresetDraft,
} from "../../../src/app/preview/previewState";
import {
  buildTokenColorThemePatch as buildPreviewTokenThemePatch,
  buildUiColorThemePatch as buildPreviewUiThemePatch,
} from "../../../src/app/mutations/themeMutationHelpers";
import {
  buildPreviewPaletteThemePatch,
  buildPreviewRemixThemePatch,
} from "../../../src/app/preview/previewThemePatch";
import { DEFAULT_RECIPE, recipeToPalette } from "../../../src/shared/domain/themeRecipe";
import { PREVIEW_STORAGE_KEY } from "../../../src/shared/infra/storage";

type MockWindow = {
  localStorage: {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
  };
};

const setupWindow = () => {
  const store = new Map<string, string>();
  const target = globalThis as typeof globalThis & { window?: MockWindow };
  target.window = {
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
    },
  };

  return { store };
};

afterEach(() => {
  const target = globalThis as typeof globalThis & { window?: MockWindow };
  delete target.window;
});

describe("preview helpers", () => {
  it("resolves preset draft from preset id", () => {
    const draft = resolvePreviewPresetDraft("json");

    expect(draft.presetId).toBe("json");
    expect(draft.text).toContain('"Huefy"');
  });

  it("builds preview storage snapshot", () => {
    const snapshot = buildPreviewStorageSnapshot("ts", "types.ts", "const value = 1;", "keyword");

    expect(snapshot).toEqual({
      presetId: "ts",
      fileName: "types.ts",
      text: "const value = 1;",
      activeTokenKey: "keyword",
    });
  });

  it("loads persisted preview state through the preview state helper", () => {
    const { store } = setupWindow();
    const saved = {
      presetId: "json",
      fileName: "theme.json",
      text: '{\n  "ok": true\n}',
      activeTokenKey: "string",
    } as const;

    store.set(PREVIEW_STORAGE_KEY, JSON.stringify(saved));

    expect(loadPersistedPreviewState()).toEqual(saved);
  });

  it("persists preview state through the preview state helper", () => {
    const { store } = setupWindow();
    const persisted = persistPreviewState("ts", "types.ts", "const count = 1;", "number");

    expect(persisted).toBe(true);
    expect(JSON.parse(store.get(PREVIEW_STORAGE_KEY) ?? "null")).toEqual({
      presetId: "ts",
      fileName: "types.ts",
      text: "const count = 1;",
      activeTokenKey: "number",
    });
  });

  it("builds preview ui patch without touching other surfaces", () => {
    const nextTheme = buildPreviewUiThemePatch(cloneTheme(defaultTheme), "selection", "#112233");

    expect(nextTheme.ui.selection).toBe("#112233");
    expect(nextTheme.ui.background).toBe(defaultTheme.ui.background);
    expect(nextTheme.tokens.keyword.color).toBe(defaultTheme.tokens.keyword.color);
  });

  it("builds preview token patch without touching unrelated tokens", () => {
    const nextTheme = buildPreviewTokenThemePatch(cloneTheme(defaultTheme), "string", "#abcdef");

    expect(nextTheme.tokens.string.color).toBe("#abcdef");
    expect(nextTheme.tokens.keyword.color).toBe(defaultTheme.tokens.keyword.color);
    expect(nextTheme.ui.background).toBe(defaultTheme.ui.background);
  });

  it("builds a full composer palette patch in one theme update", () => {
    const nextTheme = buildPreviewPaletteThemePatch(cloneTheme(defaultTheme), {
      background: "#101010",
      foreground: "#f0f0f0",
      selection: "#334455",
      activeLine: "#202020",
      keyword: "#ff0000",
      function: "#00ff00",
      string: "#0000ff",
      number: "#ffff00",
      comment: "#777777",
      type: "#ff00ff",
      variable: "#00ffff",
      operator: "#cccccc",
      property: "#ff8800",
      error: "#ff3355",
    });

    expect(nextTheme.ui.background).toBe("#101010");
    expect(nextTheme.ui.foreground).toBe("#f0f0f0");
    expect(nextTheme.ui.selection).toBe("#334455");
    expect(nextTheme.ui.activeLine).toBe("#202020");
    expect(nextTheme.tokens.keyword.color).toBe("#ff0000");
    expect(nextTheme.tokens.string.color).toBe("#0000ff");
    expect(nextTheme.tokens.error.color).toBe("#ff3355");
  });

  it("keeps locked UI and token colors when applying a full composer palette patch", () => {
    const theme = withLockedRoles(cloneTheme(defaultTheme), ["background", "keyword", "error"]);
    const lockedBackground = theme.ui.background;
    const lockedKeyword = theme.tokens.keyword.color;
    const lockedError = theme.tokens.error.color;

    const nextTheme = buildPreviewPaletteThemePatch(theme, {
      background: "#101010",
      foreground: "#f0f0f0",
      selection: "#334455",
      activeLine: "#202020",
      keyword: "#ff0000",
      function: "#00ff00",
      string: "#0000ff",
      number: "#ffff00",
      comment: "#777777",
      type: "#ff00ff",
      variable: "#00ffff",
      operator: "#cccccc",
      property: "#ff8800",
      error: "#ff3355",
    });

    expect(nextTheme.ui.background).toBe(lockedBackground);
    expect(nextTheme.tokens.keyword.color).toBe(lockedKeyword);
    expect(nextTheme.tokens.error.color).toBe(lockedError);
    expect(lockedRolesOf(nextTheme)).toEqual(["background", "keyword", "error"]);
    expect(nextTheme.tokens.string.color).toBe("#0000ff");
    expect(nextTheme.ui.foreground).toBe("#f0f0f0");
  });

  it("starts a fresh source from a shared link and keeps only the user's typography", () => {
    const draft = withLockedRoles(cloneTheme(defaultTheme), ["keyword"]);
    draft.meta.pinId = "pin-of-the-previous-draft";
    draft.typography.editorFontFamily = "Fira Code";
    const source = { ...DEFAULT_RECIPE, appearance: "light" as const, name: "Shared one" };
    const original = recipeToPalette(source);
    const edited = { ...original, string: "#0000ff" };

    const next = buildPreviewRemixThemePatch(draft, edited, source, ["string"]);

    expect(next.name).toBe("Shared one");
    expect(next.meta.pinId).toBeUndefined();
    expect(next.typography.editorFontFamily).toBe("Fira Code");
    expect(next.appearanceHint).toEqual({
      mode: "light",
      background: original.background.toLowerCase(),
    });
    expect(next.tokens.keyword.color).toBe(original.keyword);
    expect(next.tokens.string.color).toBe("#0000ff");
    expect(next.meta.paletteBase?.tokens.string.color).toBe(original.string);
    expect(lockedRolesOf(next)).toEqual(["string"]);
    expect(lockedRolesOf(draft)).toEqual(["keyword"]);
  });
});
