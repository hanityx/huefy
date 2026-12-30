import { afterEach, describe, expect, it, vi } from "vitest";
import { planThemeSave } from "../../../src/app/persistence/persistence";
import { preserveReplacedDraft } from "../../../src/app/persistence/useThemePersistence";
import {
  loadPins,
  loadPreviousDraft,
  PREVIOUS_DRAFT_KEY,
  readStoredTheme,
  savePreviousDraft,
  saveTheme,
} from "../../../src/shared/infra/storage";
import {
  cloneTheme,
  defaultTheme,
  lockedRolesOf,
  withLockedRoles,
  withPaletteBase,
  type Theme,
} from "../../../src/shared/model/models";

describe("concurrent two-tab theme persistence", () => {
  it("preserves disjoint edits across tabs (Tab A background + Tab B keyword)", () => {
    const base = cloneTheme(defaultTheme);
    base.ui.background = "#324550";
    base.tokens.keyword.color = "#7cd4c6";

    const storedByTabA = withLockedRoles(cloneTheme(base), ["background"]);
    storedByTabA.ui.background = "#283e5a";
    storedByTabA.typography.editorFontSize = 16;
    storedByTabA.meta.updatedAt = 2000;

    const editedInTabB = withLockedRoles(cloneTheme(base), ["keyword"]);
    editedInTabB.tokens.keyword.color = "#e3b960";
    editedInTabB.meta.updatedAt = 2100;

    const merged = planThemeSave(base, editedInTabB, storedByTabA);

    if (merged.kind !== "merge") throw new Error("Expected merged draft");
    expect(merged.theme.ui.background).toBe("#283e5a");
    expect(merged.theme.typography.editorFontSize).toBe(16);
    expect(merged.theme.tokens.keyword.color).toBe("#e3b960");
    expect(lockedRolesOf(merged.theme)).toEqual(["background", "keyword"]);
    expect(merged.theme.meta.updatedAt).toBe(2100);
  });

  it("keeps the original comparison on the first save of a pre-baseline draft", () => {
    const legacy = cloneTheme(defaultTheme);
    const loaded = withPaletteBase(legacy);
    const edited = cloneTheme(loaded);
    edited.tokens.comment.color = "#e68c52";

    const saved = planThemeSave(loaded, edited, legacy);
    if (saved.kind !== "merge") throw new Error("Expected merged draft");
    expect(saved.theme.tokens.comment.color).toBe("#e68c52");
    expect(saved.theme.meta.paletteBase?.tokens.comment.color).toBe(legacy.tokens.comment.color);
  });

  it("merges disjoint portable source role edits for the same original id", () => {
    const sharedId = "a".repeat(64);
    const base = cloneTheme(defaultTheme);
    base.meta.portableSource = { id: sharedId, edits: {} };

    const storedByTabA = cloneTheme(base);
    storedByTabA.ui.background = "#283e5a";
    storedByTabA.meta.portableSource = { id: sharedId, edits: { background: "#283e5a" } };

    const editedInTabB = cloneTheme(base);
    editedInTabB.tokens.comment.color = "#9aa5b1";
    editedInTabB.meta.portableSource = { id: sharedId, edits: { comment: "#9aa5b1" } };

    const merged = planThemeSave(base, editedInTabB, storedByTabA);
    if (merged.kind !== "merge") throw new Error("Expected merged draft");
    expect(merged.theme.ui.background).toBe("#283e5a");
    expect(merged.theme.tokens.comment.color).toBe("#9aa5b1");
    expect(merged.theme.meta.portableSource).toEqual({
      id: sharedId,
      edits: { background: "#283e5a", comment: "#9aa5b1" },
    });
  });

  it("keeps two snapshots for a same-role conflict or a different source generation", () => {
    const base = withPaletteBase(defaultTheme);
    const local = cloneTheme(base);
    local.tokens.comment.color = "#eeeeee";
    const stored = cloneTheme(base);
    stored.tokens.comment.color = "#bbbbbb";
    expect(planThemeSave(base, local, stored)).toEqual({ kind: "recover" });
    expect(planThemeSave(base, local, { ...base, sourceRevision: 2 })).toEqual({ kind: "recover" });
    expect(stored.tokens.comment.color).toBe("#bbbbbb");
  });

  it("does not combine two source IDs even when their comparison palettes match", () => {
    const base = withPaletteBase(defaultTheme);
    base.meta.portableSource = { id: "a".repeat(64), edits: {} };
    const local = cloneTheme(base);
    local.tokens.comment.color = "#eeeeee";
    const stored = cloneTheme(base);
    stored.meta.portableSource = { id: "b".repeat(64), edits: {} };
    expect(planThemeSave(base, local, stored)).toEqual({ kind: "recover" });
    const newer = { ...local, revision: 2 };
    expect(planThemeSave(base, stored, newer)).toEqual({
      kind: "replace",
      theme: stored,
      backup: newer,
    });
  });

  it("applies an explicit pin as a whole instead of merging sibling edits into it", () => {
    const base = withPaletteBase(defaultTheme);
    const pin = cloneTheme(base);
    pin.meta.pinId = "pin-1";
    const stored = cloneTheme(base);
    stored.ui.background = "#333333";
    expect(planThemeSave(base, pin, stored)).toMatchObject({ kind: "replace", theme: pin });
  });
});

describe("previous-draft preservation on replace", () => {
  const setupStorage = () => {
    const store = new Map<string, string>();
    const target = globalThis as typeof globalThis & {
      window?: {
        localStorage: {
          getItem: (key: string) => string | null;
          setItem: (key: string, value: string) => void;
          removeItem: (key: string) => void;
          key: (index: number) => string | null;
          readonly length: number;
        };
      };
    };
    target.window = {
      localStorage: {
        getItem: (key) => store.get(key) ?? null,
        setItem: (key, value) => {
          store.set(key, value);
        },
        removeItem: (key) => {
          store.delete(key);
        },
        key: (index) => Array.from(store.keys())[index] ?? null,
        get length() {
          return store.size;
        },
      },
    };
    return store;
  };

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.doUnmock("react");
    delete (globalThis as typeof globalThis & { window?: unknown }).window;
  });

  it("preserves an edited stored draft on replace without touching pins", () => {
    setupStorage();
    const draft = withPaletteBase(cloneTheme(defaultTheme));
    draft.tokens.keyword.color = "#e05297";
    draft.tokens.string.color = "#59d185";

    const incoming = cloneTheme(defaultTheme);
    incoming.name = "Shared Link Theme";
    incoming.tokens.keyword.color = "#81c1e6";
    const incomingWithBase = withPaletteBase(incoming);

    const plan = planThemeSave(draft, incomingWithBase, draft);
    expect(plan.kind).toBe("replace");

    preserveReplacedDraft(plan, draft);

    const preserved = loadPreviousDraft();
    expect(preserved?.tokens.keyword.color).toBe("#e05297");
    expect(preserved?.tokens.string.color).toBe("#59d185");
    expect(loadPins()).toEqual([]);
  });

  it("keeps the earlier edited draft when browsing unedited themes", () => {
    setupStorage();
    const originalDraft = withPaletteBase(cloneTheme(defaultTheme));
    originalDraft.tokens.keyword.color = "#e05297";
    expect(savePreviousDraft(originalDraft)).toBe(true);

    const firstShared = cloneTheme(defaultTheme);
    firstShared.name = "Shared A";
    firstShared.tokens.keyword.color = "#81c1e6";
    const firstSharedWithBase = withPaletteBase(firstShared);

    const secondShared = cloneTheme(defaultTheme);
    secondShared.name = "Shared B";
    secondShared.tokens.keyword.color = "#ffaa44";
    const secondSharedWithBase = withPaletteBase(secondShared);

    const plan = planThemeSave(firstSharedWithBase, secondSharedWithBase, firstSharedWithBase);
    expect(plan.kind).toBe("replace");

    preserveReplacedDraft(plan, firstSharedWithBase);

    expect(loadPreviousDraft()?.tokens.keyword.color).toBe("#e05297");
  });

  it("does not overwrite previous-draft on merge or identical replace", () => {
    setupStorage();
    const originalDraft = withPaletteBase(cloneTheme(defaultTheme));
    originalDraft.tokens.keyword.color = "#e05297";
    expect(savePreviousDraft(originalDraft)).toBe(true);

    const edited = withPaletteBase(cloneTheme(defaultTheme));
    edited.tokens.keyword.color = "#123456";
    const furtherEdited = cloneTheme(edited);
    furtherEdited.tokens.string.color = "#654321";

    const mergePlan = planThemeSave(edited, furtherEdited, edited);
    expect(mergePlan.kind).toBe("merge");
    preserveReplacedDraft(mergePlan, edited);
    expect(loadPreviousDraft()?.tokens.keyword.color).toBe("#e05297");

    const sameReplacePlan = planThemeSave(edited, edited, edited, true);
    expect(sameReplacePlan.kind).toBe("replace");
    preserveReplacedDraft(sameReplacePlan, edited);
    expect(loadPreviousDraft()?.tokens.keyword.color).toBe("#e05297");
  });

  it("keeps the stored draft until its backup is saved, across later edits", async () => {
    const store = setupStorage();
    let quotaFull = true;
    const { localStorage } = window;
    const setItem = localStorage.setItem;
    localStorage.setItem = (key, value) => {
      if (quotaFull && key === PREVIOUS_DRAFT_KEY) throw new Error("quota");
      setItem(key, value);
    };
    window.addEventListener = () => {};
    vi.stubGlobal("document", { addEventListener: () => {} });
    vi.useFakeTimers();

    // Run the real hook: a render commits its effects at once.
    const cells: unknown[] = [];
    let cell = 0;
    vi.resetModules();
    vi.doMock("react", () => ({
      useState: (initial: unknown) => {
        const index = cell++;
        if (!(index in cells)) cells[index] = initial;
        return [cells[index], (next: unknown) => (cells[index] = next)];
      },
      useRef: (current: unknown) => (cells[cell++] ??= { current }),
      useCallback: (callback: unknown) => callback,
      useEffect: (effect: () => void) => effect(),
    }));
    const mod = await import("../../../src/app/persistence/useThemePersistence");
    const draft = withPaletteBase(cloneTheme(defaultTheme));
    draft.tokens.keyword.color = "#e05297";
    expect(saveTheme(draft)).toBe(true);
    const show = (theme: Theme) => {
      const render = () => {
        cell = 0;
        return mod.useThemePersistence({
          initial: draft,
          theme,
          replacements: 0,
          setPins: () => {},
          pauseThemePersistence: false,
        });
      };
      render().retryPersistence();
      return { failed: render().storageError, stored: readStoredTheme()?.tokens.keyword.color };
    };
    show(draft);

    const shared = cloneTheme(defaultTheme);
    shared.name = "Shared Link Theme";
    const opened = withPaletteBase(shared);
    expect(show(opened)).toEqual({ failed: true, stored: "#e05297" });

    const edited = cloneTheme(opened);
    edited.tokens.keyword.color = "#ff8800";
    expect(show(edited)).toEqual({ failed: true, stored: "#e05297" });
    expect(store.has(PREVIOUS_DRAFT_KEY)).toBe(false);

    quotaFull = false;
    expect(show(edited)).toEqual({ failed: false, stored: "#ff8800" });
    expect(loadPreviousDraft()?.tokens.keyword.color).toBe("#e05297");
  });

  it("persists explicit replacements immediately while keeping edits debounced", async () => {
    setupStorage();
    window.addEventListener = () => {};
    vi.stubGlobal("document", { addEventListener: () => {} });
    vi.useFakeTimers();

    const cells: unknown[] = [];
    let cell = 0;
    const cleanups: Array<() => void> = [];
    vi.resetModules();
    vi.doMock("react", () => ({
      useState: (initial: unknown) => {
        const index = cell++;
        if (!(index in cells)) cells[index] = initial;
        return [cells[index], (next: unknown) => (cells[index] = next)];
      },
      useRef: (current: unknown) => (cells[cell++] ??= { current }),
      useCallback: (callback: unknown) => callback,
      useEffect: (effect: () => void | (() => void)) => {
        const cleanup = effect();
        if (typeof cleanup === "function") cleanups.push(cleanup);
      },
    }));
    const mod = await import("../../../src/app/persistence/useThemePersistence");
    const initial = withPaletteBase(cloneTheme(defaultTheme));
    expect(saveTheme(initial)).toBe(true);

    const render = (theme: Theme, replacements: number) => {
      cell = 0;
      mod.useThemePersistence({
        initial,
        theme,
        replacements,
        setPins: () => {},
        pauseThemePersistence: false,
      });
    };

    render(initial, 0);

    const edited = withPaletteBase(cloneTheme(defaultTheme));
    edited.tokens.keyword.color = "#e05297";
    render(edited, 0);
    expect(readStoredTheme()?.tokens.keyword.color).toBe(defaultTheme.tokens.keyword.color);
    vi.advanceTimersByTime(180);
    expect(readStoredTheme()?.tokens.keyword.color).toBe("#e05297");

    const sharedBase = cloneTheme(defaultTheme);
    sharedBase.name = "Shared Link Theme";
    sharedBase.tokens.keyword.color = "#81c1e6";
    const shared = withPaletteBase(sharedBase);
    render(shared, 1);
    expect(readStoredTheme()?.tokens.keyword.color).toBe("#81c1e6");
    expect(loadPreviousDraft()?.tokens.keyword.color).toBe("#e05297");
    cleanups.length = 0;
  });
});
