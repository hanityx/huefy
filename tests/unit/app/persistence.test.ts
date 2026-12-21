import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isThemeListVisualEqual,
  shouldPersistPins,
  shouldPersistTheme,
  shouldPersistThemeWhenIdle,
} from "../../../src/app/persistence/persistence";
import {
  mergeThemeForPersistence,
  THEME_REVISION_STORAGE_KEY,
} from "../../../src/app/persistence/useThemePersistence";
import { THEME_STORAGE_KEY } from "../../../src/shared/infra/storage";
import {
  cloneTheme,
  defaultTheme,
  withPaletteBase,
  type Theme,
} from "../../../src/shared/model/models";

describe("isThemeListVisualEqual", () => {
  it("returns true for visually identical pin lists", () => {
    const left = [cloneTheme(defaultTheme)];
    const right = [cloneTheme(defaultTheme)];
    right[0].meta.updatedAt += 1000;

    expect(isThemeListVisualEqual(left, right)).toBe(true);
  });

  it("returns false when list length differs", () => {
    const list = [cloneTheme(defaultTheme)];
    expect(isThemeListVisualEqual(list, [])).toBe(false);
  });

  it("returns false when any theme differs visually", () => {
    const left = [cloneTheme(defaultTheme)];
    const right = [cloneTheme(defaultTheme)];
    right[0].tokens.keyword.color = "#ffffff";

    expect(isThemeListVisualEqual(left, right)).toBe(false);
  });

  it("decides whether theme persistence should run", () => {
    const saved = cloneTheme(defaultTheme);
    const current = cloneTheme(defaultTheme);

    expect(shouldPersistTheme(false, saved, current)).toBe(true);
    expect(shouldPersistTheme(true, saved, current)).toBe(false);

    current.ui.background = "#101010";
    expect(shouldPersistTheme(true, saved, current)).toBe(true);
  });

  it("skips theme persistence while preview updates are active", () => {
    const saved = cloneTheme(defaultTheme);
    const current = cloneTheme(defaultTheme);
    current.ui.background = "#101010";

    expect(shouldPersistThemeWhenIdle(true, true, saved, current)).toBe(false);
    expect(shouldPersistThemeWhenIdle(false, true, saved, current)).toBe(true);
  });

  it("decides whether pins persistence should run", () => {
    const saved = [cloneTheme(defaultTheme)];
    const current = [cloneTheme(defaultTheme)];

    expect(shouldPersistPins(false, saved, current)).toBe(true);
    expect(shouldPersistPins(true, saved, current)).toBe(false);

    current[0].tokens.keyword.color = "#ffffff";
    expect(shouldPersistPins(true, saved, current)).toBe(true);
  });
});

describe("concurrent two-tab theme persistence merge", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock("react");
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  it("preserves disjoint edits across tabs (Tab A background + Tab B keyword)", () => {
    const base = cloneTheme(defaultTheme);
    base.ui.background = "#324550";
    base.tokens.keyword.color = "#7cd4c6";

    const storedByTabA = cloneTheme(base);
    storedByTabA.ui.background = "#283e5a";
    storedByTabA.typography.editorFontSize = 16;
    storedByTabA.meta.updatedAt = 2000;

    const editedInTabB = cloneTheme(base);
    editedInTabB.tokens.keyword.color = "#e3b960";
    editedInTabB.tokens.keyword.locked = true;
    editedInTabB.meta.updatedAt = 2100;

    const merged = mergeThemeForPersistence(base, editedInTabB, storedByTabA);

    expect(merged.ui.background).toBe("#283e5a");
    expect(merged.typography.editorFontSize).toBe(16);
    expect(merged.tokens.keyword.color).toBe("#e3b960");
    expect(merged.tokens.keyword.locked).toBe(true);
    expect(merged.meta.updatedAt).toBe(2100);
  });

  it("keeps the original comparison on the first save of a pre-baseline draft", () => {
    const legacy = cloneTheme(defaultTheme);
    const loaded = withPaletteBase(legacy);
    const edited = cloneTheme(loaded);
    edited.tokens.comment.color = "#e68c52";

    const saved = mergeThemeForPersistence(loaded, edited, legacy);
    expect(saved.tokens.comment.color).toBe("#e68c52");
    expect(saved.meta.paletteBase?.tokens.comment.color).toBe(legacy.tokens.comment.color);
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

    const merged = mergeThemeForPersistence(base, editedInTabB, storedByTabA);
    expect(merged.ui.background).toBe("#283e5a");
    expect(merged.tokens.comment.color).toBe("#9aa5b1");
    expect(merged.meta.portableSource).toEqual({
      id: sharedId,
      edits: { background: "#283e5a", comment: "#9aa5b1" },
    });
  });

  it("two tabs sharing localStorage keep both edits across debounced saves and storage events", async () => {
    vi.useFakeTimers();
    const store = new Map<string, string>();
    const storageListeners = new Set<(event: StorageEvent) => void>();
    const localStorageMock = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
    };
    const win = {
      localStorage: localStorageMock,
      addEventListener: (name: string, fn: (event: StorageEvent) => void) => {
        if (name === "storage") storageListeners.add(fn);
      },
      removeEventListener: (name: string, fn: (event: StorageEvent) => void) => {
        if (name === "storage") storageListeners.delete(fn);
      },
    };
    const doc = {
      visibilityState: "visible",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", doc);

    const initial = cloneTheme(defaultTheme);
    initial.ui.background = "#324550";
    initial.tokens.keyword.color = "#7cd4c6";
    localStorageMock.setItem(THEME_STORAGE_KEY, JSON.stringify(initial));

    const mountTab = async (initialTheme: Theme) => {
      const states: unknown[] = [];
      const refs: Array<{ current: unknown }> = [];
      const effects: Array<
        { deps: unknown[] | undefined; cleanup?: (() => void) | void } | undefined
      > = [];
      let sc = 0;
      let rc = 0;
      let ec = 0;
      let pending: Array<() => void> = [];
      let currentTheme = initialTheme;

      const reactMock = {
        useState: <S>(init: S | (() => S)) => {
          const i = sc++;
          if (!(i in states)) states[i] = typeof init === "function" ? (init as () => S)() : init;
          const set = (u: S | ((p: S) => S)) => {
            const next = typeof u === "function" ? (u as (p: S) => S)(states[i] as S) : u;
            if (!Object.is(states[i], next)) states[i] = next;
          };
          return [states[i] as S, set] as const;
        },
        useRef: <T>(init: T) => {
          const i = rc++;
          if (!(i in refs)) refs[i] = { current: init };
          return refs[i] as { current: T };
        },
        useCallback: <T>(fn: T) => fn,
        useEffect: (effect: () => void | (() => void), deps?: unknown[]) => {
          const i = ec++;
          const prev = effects[i];
          const changed =
            !prev ||
            !deps ||
            !prev.deps ||
            deps.length !== prev.deps.length ||
            deps.some((d, idx) => !Object.is(d, prev.deps?.[idx]));
          if (changed) {
            pending.push(() => {
              prev?.cleanup?.();
              effects[i] = { deps, cleanup: effect() };
            });
          }
        },
      };

      vi.resetModules();
      vi.doMock("react", () => reactMock);
      const { useThemePersistence: runPersistence } =
        await import("../../../src/app/persistence/useThemePersistence");
      const render = (nextTheme: Theme) => {
        currentTheme = nextTheme;
        sc = 0;
        rc = 0;
        ec = 0;
        pending = [];
        runPersistence({ theme: currentTheme, pins: [] });
        const queue = pending;
        pending = [];
        for (const run of queue) run();
      };
      render(initialTheme);
      return {
        render,
        unmount: () => {
          for (const e of effects) e?.cleanup?.();
        },
      };
    };

    // Both Tab A and Tab B open on the same initial theme.
    const tabA = await mountTab(cloneTheme(initial));
    const tabB = await mountTab(cloneTheme(initial));

    // Tab A edits background to #283e5a and persists.
    const nextA = cloneTheme(initial);
    nextA.ui.background = "#283e5a";
    tabA.render(nextA);
    vi.advanceTimersByTime(200);

    // Notify Tab B via storage event.
    for (const listener of storageListeners) {
      listener({ key: THEME_STORAGE_KEY } as StorageEvent);
    }

    // Tab B (loaded earlier with #324550) edits ONLY keyword to #e3b960 and persists.
    const nextB = cloneTheme(initial);
    nextB.tokens.keyword.color = "#e3b960";
    tabB.render(nextB);
    vi.advanceTimersByTime(200);

    const saved = JSON.parse(localStorageMock.getItem(THEME_STORAGE_KEY) ?? "null") as Theme;
    expect(saved.ui.background).toBe("#283e5a");
    expect(saved.tokens.keyword.color).toBe("#e3b960");
    expect(Number(localStorageMock.getItem(THEME_REVISION_STORAGE_KEY))).toBeGreaterThanOrEqual(2);

    tabA.unmount();
    tabB.unmount();
  });
});
