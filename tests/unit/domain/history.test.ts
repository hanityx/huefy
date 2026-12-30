import { afterEach, describe, expect, it, vi } from "vitest";
import { hasOwnEdits, isThemeVisualEqual } from "../../../src/app/history/history";
import { planThemeSave } from "../../../src/app/persistence/persistence";
import { preserveReplacedDraft } from "../../../src/app/persistence/useThemePersistence";
import { loadPreviousDraft } from "../../../src/shared/infra/storage";
import {
  cloneTheme,
  defaultTheme,
  lockedRolesOf,
  withLockedRoles,
  withPaletteBase,
  type Theme,
} from "../../../src/shared/model/models";

const mountUseThemeHistory = async (
  draft: Theme,
  previousDraft: Theme | null = null,
  showToast = vi.fn(),
) => {
  const states: unknown[] = [];
  const refs: Array<{ current: unknown }> = [];
  let stateIndex = 0;
  let refIndex = 0;

  const reactMock = {
    useState: <T>(initial: T | (() => T)) => {
      const idx = stateIndex++;
      if (!(idx in states)) {
        states[idx] = typeof initial === "function" ? (initial as () => T)() : initial;
      }
      const setState = (next: T | ((prev: T) => T)) => {
        states[idx] =
          typeof next === "function" ? (next as (prev: T) => T)(states[idx] as T) : next;
      };
      return [states[idx] as T, setState] as const;
    },
    useRef: <T>(initial: T) => {
      const idx = refIndex++;
      if (!(idx in refs)) refs[idx] = { current: initial };
      return refs[idx] as { current: T };
    },
    useCallback: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  };

  vi.resetModules();
  vi.doMock("react", () => reactMock);
  const mod = await import("../../../src/app/history/useThemeHistory");
  const initial = mod.resumeHistory(draft, previousDraft);
  const render = () => {
    stateIndex = 0;
    refIndex = 0;
    return mod.useThemeHistory({
      initial,
      showToast,
      t: (key) => key,
    });
  };
  return { mod, render, showToast };
};

describe("theme snapshot equality", () => {
  it("compares themes by visual state only", () => {
    const left = cloneTheme(defaultTheme);
    const right = cloneTheme(defaultTheme);
    right.meta.updatedAt += 9999;

    expect(isThemeVisualEqual(left, right)).toBe(true);

    right.tokens.keyword.color = "#ffffff";
    expect(isThemeVisualEqual(left, right)).toBe(false);
  });

  it("treats theme name changes as visual changes", () => {
    const left = cloneTheme(defaultTheme);
    const right = cloneTheme(defaultTheme);
    right.name = "Renamed Theme";

    expect(isThemeVisualEqual(left, right)).toBe(false);
  });

  it("treats typography changes as visual changes", () => {
    const left = cloneTheme(defaultTheme);
    const right = cloneTheme(defaultTheme);
    right.typography.editorFontSize = 20;

    expect(isThemeVisualEqual(left, right)).toBe(false);
  });
});

describe("hasOwnEdits", () => {
  it("returns false when theme matches its paletteBase or has no paletteBase", () => {
    expect(hasOwnEdits(withPaletteBase(cloneTheme(defaultTheme)))).toBe(false);
    expect(hasOwnEdits(cloneTheme(defaultTheme))).toBe(false);
  });

  it("returns true when palette colors or locks diverge from paletteBase", () => {
    const tokenEdited = withPaletteBase(cloneTheme(defaultTheme));
    tokenEdited.tokens.keyword.color = "#e05297";
    expect(hasOwnEdits(tokenEdited)).toBe(true);

    const uiEdited = withPaletteBase(cloneTheme(defaultTheme));
    uiEdited.ui.background = "#101820";
    expect(hasOwnEdits(uiEdited)).toBe(true);

    const lockEdited = withLockedRoles(withPaletteBase(cloneTheme(defaultTheme)), ["keyword"]);
    expect(hasOwnEdits(lockEdited)).toBe(true);
  });

  it("returns true when typography diverges from defaultTheme even with unchanged palette", () => {
    const fontFamilyEdited = withPaletteBase(cloneTheme(defaultTheme));
    fontFamilyEdited.typography.editorFontFamily = "Fira Code";
    expect(hasOwnEdits(fontFamilyEdited)).toBe(true);

    const fontSizeEdited = withPaletteBase(cloneTheme(defaultTheme));
    fontSizeEdited.typography.editorFontSize = 18;
    expect(hasOwnEdits(fontSizeEdited)).toBe(true);

    const ligaturesEdited = withPaletteBase(cloneTheme(defaultTheme));
    ligaturesEdited.typography.editorLigatures = false;
    expect(hasOwnEdits(ligaturesEdited)).toBe(true);

    const terminalFontEdited = withPaletteBase(cloneTheme(defaultTheme));
    terminalFontEdited.typography.terminalFontFamily = "JetBrains Mono";
    expect(hasOwnEdits(terminalFontEdited)).toBe(true);
  });

  it("returns true when portableSource has recorded edits", () => {
    const base = withPaletteBase(cloneTheme(defaultTheme));
    base.meta.portableSource = { id: "a".repeat(64), edits: {} };
    expect(hasOwnEdits(base)).toBe(false);

    const edited = cloneTheme(base);
    edited.meta.portableSource = { id: "a".repeat(64), edits: { selection: "#7489a2" } };
    expect(hasOwnEdits(edited)).toBe(true);
  });

  it("detects name edits with paletteBase and name/color edits on legacy drafts without paletteBase", () => {
    const renamedWithBase = withPaletteBase(cloneTheme(defaultTheme));
    renamedWithBase.name = "Custom Name";
    expect(hasOwnEdits(renamedWithBase)).toBe(true);

    const legacyRenamed = cloneTheme(defaultTheme);
    legacyRenamed.name = "Legacy Draft";
    expect(hasOwnEdits(legacyRenamed)).toBe(true);

    const legacyRecolored = cloneTheme(defaultTheme);
    legacyRecolored.ui.background = "#101820";
    legacyRecolored.tokens.keyword.color = "#e05297";
    expect(hasOwnEdits(legacyRecolored)).toBe(true);

    const starter = cloneTheme(defaultTheme);
    starter.name = "Nordic Pine";
    starter.ui.background = "#101820";
    starter.tokens.keyword.color = "#7aa2f7";
    expect(hasOwnEdits(withPaletteBase(starter))).toBe(false);
  });
});

describe("useThemeHistory and resumeHistory", () => {
  afterEach(() => {
    vi.doUnmock("react");
    vi.resetModules();
    delete (globalThis as typeof globalThis & { window?: unknown }).window;
  });

  it("records typography-only and lock-only edits as undoable/redoable steps", async () => {
    const initial = withPaletteBase(cloneTheme(defaultTheme));
    const { mod, render, showToast } = await mountUseThemeHistory(initial);
    mod.resetThemeHistoryCacheForTests();

    let state = render();
    expect(state.canUndo).toBe(false);
    expect(state.canRedo).toBe(false);

    // Typography-only edit
    state.pushHistory((draft) => {
      draft.typography.editorFontFamily = "Fira Code";
      return draft;
    });
    state = render();
    expect(state.canUndo).toBe(true);
    expect(state.theme.typography.editorFontFamily).toBe("Fira Code");

    // Lock-only edit
    state.pushHistory((draft) => withLockedRoles(draft, ["keyword"]));
    state = render();
    expect(lockedRolesOf(state.theme)).toEqual(["keyword"]);

    // Undo lock-only edit
    state.undo();
    state = render();
    expect(lockedRolesOf(state.theme)).toEqual([]);
    expect(state.theme.typography.editorFontFamily).toBe("Fira Code");
    expect(state.canRedo).toBe(true);

    // Undo typography-only edit
    state.undo();
    state = render();
    expect(state.theme.typography.editorFontFamily).toBe("Geist Mono");
    expect(state.canUndo).toBe(false);

    // Redo both steps back
    state.redo();
    state = render();
    expect(state.theme.typography.editorFontFamily).toBe("Fira Code");

    state.redo();
    state = render();
    expect(lockedRolesOf(state.theme)).toEqual(["keyword"]);
    expect(state.canRedo).toBe(false);
    expect(showToast).toHaveBeenCalledWith("toast.undo");
    expect(showToast).toHaveBeenCalledWith("toast.redo");
  });

  it("preserves past/future when returning to matching draft and resets on mismatch", async () => {
    const initial = withPaletteBase(cloneTheme(defaultTheme));
    const { mod, render } = await mountUseThemeHistory(initial);

    let state = render();
    state.setThemePreview((draft) => {
      draft.tokens.keyword.color = "#e05297";
      return draft;
    });
    state = render();
    expect(state.isPreviewActive).toBe(true);

    state.commitThemePreview();
    state = render();
    expect(state.isPreviewActive).toBe(false);
    expect(state.canUndo).toBe(true);
    const dragged = cloneTheme(state.theme);

    // Returning from /themes with the same saved draft keeps the cached history stack.
    const resumedSame = mod.resumeHistory(cloneTheme(dragged), null);
    expect(resumedSame.past).toHaveLength(1);
    expect(resumedSame.past[0].tokens.keyword.color).toBe(defaultTheme.tokens.keyword.color);
    expect(resumedSame.present.tokens.keyword.color).toBe("#e05297");

    // Returning when another tab changed the saved draft starts a fresh history.
    const otherTabDraft = cloneTheme(dragged);
    otherTabDraft.tokens.keyword.color = "#22aa88";
    const resumedOther = mod.resumeHistory(otherTabDraft, dragged);
    expect(resumedOther.past).toEqual([dragged]);
    expect(resumedOther.present.tokens.keyword.color).toBe("#22aa88");

    // Resetting the cache behaves like a full page reload.
    mod.resetThemeHistoryCacheForTests();
    const afterReload = mod.resumeHistory(cloneTheme(dragged), null);
    expect(afterReload.past).toEqual([]);
  });

  it("seeds previousDraft on typography or lock diffs and skips identical/null", async () => {
    const active = withPaletteBase(cloneTheme(defaultTheme));
    const { mod } = await mountUseThemeHistory(active);
    mod.resetThemeHistoryCacheForTests();

    expect(mod.resumeHistory(active, null).past).toEqual([]);
    expect(mod.resumeHistory(active, cloneTheme(active)).past).toEqual([]);

    const fontDraft = cloneTheme(active);
    fontDraft.typography.editorFontFamily = "JetBrains Mono";
    expect(mod.resumeHistory(active, fontDraft).past).toEqual([fontDraft]);

    const lockDraft = withLockedRoles(cloneTheme(active), ["string"]);
    expect(mod.resumeHistory(active, lockDraft).past).toEqual([lockDraft]);
  });

  it("updates present via replaceTheme without pushing past or clearing future", async () => {
    const initial = withPaletteBase(cloneTheme(defaultTheme));
    const { render } = await mountUseThemeHistory(initial);

    let state = render();
    state.pushHistory((draft) => {
      draft.tokens.keyword.color = "#e05297";
      return draft;
    });
    state = render();
    state.undo();
    state = render();
    expect(state.canUndo).toBe(false);
    expect(state.canRedo).toBe(true);

    const newOriginal = cloneTheme(defaultTheme);
    newOriginal.name = "Reference Base";
    state.replaceTheme((current) => withPaletteBase(current, newOriginal));
    state = render();

    expect(state.theme.meta.paletteBase?.name).toBe("Reference Base");
    expect(state.canUndo).toBe(false);
    expect(state.canRedo).toBe(true);
  });

  it("keeps shared-link edits recoverable across reload, Undo, Redo, and reload", async () => {
    const store = new Map<string, string>();
    (globalThis as typeof globalThis & { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
        key: (index: number) => Array.from(store.keys())[index] ?? null,
        get length() {
          return store.size;
        },
      },
    };

    const draftA = withPaletteBase(cloneTheme(defaultTheme));
    draftA.tokens.keyword.color = "#e05297";

    const linkB = cloneTheme(defaultTheme);
    linkB.name = "Shared Link B";
    linkB.tokens.keyword.color = "#81c1e6";
    const linkBWithBase = withPaletteBase(linkB);

    // Opening shared link B replaces draft A and preserves draft A in previous-draft.
    const openPlan = planThemeSave(draftA, linkBWithBase, draftA);
    preserveReplacedDraft(openPlan, draftA);
    expect(loadPreviousDraft()?.tokens.keyword.color).toBe("#e05297");

    // Editing color C on top of link B keeps draft A in previous-draft.
    const editedC = cloneTheme(linkBWithBase);
    editedC.tokens.keyword.color = "#ff8800";
    const editPlan = planThemeSave(linkBWithBase, editedC, linkBWithBase);
    expect(editPlan.kind).toBe("merge");
    preserveReplacedDraft(editPlan, linkBWithBase);
    expect(loadPreviousDraft()?.tokens.keyword.color).toBe("#e05297");

    // Reload on C: history starts at [A] -> C.
    const { mod, render } = await mountUseThemeHistory(editedC, loadPreviousDraft());
    let state = render();
    expect(state.theme.tokens.keyword.color).toBe("#ff8800");
    expect(state.canUndo).toBe(true);

    // Undo to A: replacing C with A preserves C in previous-draft.
    state.undo();
    state = render();
    expect(state.theme.tokens.keyword.color).toBe("#e05297");
    expect(state.canRedo).toBe(true);
    const undoSavePlan = planThemeSave(editedC, state.theme, editedC);
    expect(undoSavePlan.kind).toBe("replace");
    preserveReplacedDraft(undoSavePlan, editedC);
    expect(loadPreviousDraft()?.tokens.keyword.color).toBe("#ff8800");

    // Redo returns immediately to C.
    state.redo();
    state = render();
    expect(state.theme.tokens.keyword.color).toBe("#ff8800");

    // Even if reloaded while on A, C is recoverable via Undo.
    mod.resetThemeHistoryCacheForTests();
    const afterReloadOnA = mod.resumeHistory(draftA, loadPreviousDraft());
    expect(afterReloadOnA.past).toHaveLength(1);
    expect(afterReloadOnA.past[0].tokens.keyword.color).toBe("#ff8800");
  });
});
