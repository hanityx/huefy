import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LikeRateLimitError } from "../../../src/shared/infra/supabaseFeed";

type EffectEntry = {
  deps: unknown[] | undefined;
  cleanup?: (() => void) | void;
};

type HookHarness<T> = {
  current: () => T;
  rerender: () => T;
  unmount: () => void;
};

const createLocalStorage = () => {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  };
};

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

const createHookEnvironment = () => {
  const states: unknown[] = [];
  const refs: Array<{ current: unknown }> = [];
  const effects: Array<EffectEntry | undefined> = [];
  let stateCursor = 0;
  let refCursor = 0;
  let effectCursor = 0;
  let pendingEffects: Array<() => void> = [];
  let renderFn: (() => unknown) | null = null;
  let latest: unknown;

  const rerender = () => {
    if (!renderFn) throw new Error("Hook harness not mounted");
    stateCursor = 0;
    refCursor = 0;
    effectCursor = 0;
    pendingEffects = [];
    latest = renderFn();
    const toRun = pendingEffects;
    pendingEffects = [];
    for (const run of toRun) run();
    return latest;
  };

  const reactMock = {
    useState: <S>(initial: S | (() => S)) => {
      const index = stateCursor++;
      if (!(index in states)) {
        states[index] = typeof initial === "function" ? (initial as () => S)() : initial;
      }
      const setState = (updater: S | ((prev: S) => S)) => {
        const prev = states[index] as S;
        const next = typeof updater === "function" ? (updater as (p: S) => S)(prev) : updater;
        if (!Object.is(prev, next)) {
          states[index] = next;
          rerender();
        }
      };
      return [states[index] as S, setState] as const;
    },
    useRef: <T>(initial: T) => {
      const index = refCursor++;
      if (!(index in refs)) {
        refs[index] = { current: initial };
      }
      return refs[index] as { current: T };
    },
    useEffect: (effect: () => void | (() => void), deps?: unknown[]) => {
      const index = effectCursor++;
      const prev = effects[index];
      const changed =
        !prev ||
        !deps ||
        !prev.deps ||
        deps.length !== prev.deps.length ||
        deps.some((dep, i) => !Object.is(dep, prev.deps?.[i]));
      if (changed) {
        pendingEffects.push(() => {
          prev?.cleanup?.();
          effects[index] = { deps, cleanup: effect() };
        });
      }
    },
  };

  const mount = <T>(hook: () => T): HookHarness<T> => {
    renderFn = hook;
    rerender();
    return {
      current: () => latest as T,
      rerender: () => rerender() as T,
      unmount: () => {
        for (const entry of effects) entry?.cleanup?.();
      },
    };
  };

  return { reactMock, mount };
};

describe("useFeedLikes optimistic state, rollback, and routing", () => {
  const localStorage = createLocalStorage();

  beforeEach(() => {
    localStorage.clear();
    vi.stubEnv("VITE_ENABLE_GITHUB_AUTH", "1");
    vi.stubGlobal("window", { localStorage });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock("react");
    vi.doUnmock("@/shared/infra/supabaseFeed");
    vi.doUnmock("@/shared/infra/supabaseAuth");
    vi.resetModules();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("keeps likes local in demo mode (!supabaseConfigured) without calling /api/like", async () => {
    vi.resetModules();
    const env = createHookEnvironment();
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    vi.doMock("react", () => env.reactMock);
    vi.doMock("@/shared/infra/supabaseFeed", () => ({
      supabaseConfigured: false,
      LikeRateLimitError,
      fetchMyLikedThemeIds: vi.fn(async () => []),
      likeTheme: vi.fn(async () => {}),
      unlikeTheme: vi.fn(async () => {}),
      incrementInstall: vi.fn(async () => {}),
    }));
    vi.doMock("@/shared/infra/supabaseAuth", () => ({
      isSignedIn: () => false,
    }));

    const { useFeedLikes } = await import("../../../src/features/gallery/useFeedLikes");
    const hook = env.mount(() => useFeedLikes());

    hook.current().toggleLike("titanium-ice");
    await flushMicrotasks();

    expect(hook.current().likedOf("titanium-ice")).toBe(true);
    expect(hook.current().deltaOf("titanium-ice")).toBe(1);
    expect(hook.current().likeError).toBeNull();
    expect(JSON.parse(localStorage.getItem("huefy.liked.theme_ids") ?? "[]")).toEqual([
      "titanium-ice",
    ]);
    expect(fetchSpy).not.toHaveBeenCalled();

    hook.unmount();
  });

  it("rolls back optimistic like and surfaces rate_limited error on HTTP 429, then auto-dismisses", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    const env = createHookEnvironment();
    let rejectLike!: (error: unknown) => void;
    const likeThemeMock = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectLike = reject;
        }),
    );

    vi.doMock("react", () => env.reactMock);
    vi.doMock("@/shared/infra/supabaseFeed", () => ({
      supabaseConfigured: true,
      LikeRateLimitError,
      fetchMyLikedThemeIds: vi.fn(async () => []),
      likeTheme: likeThemeMock,
      unlikeTheme: vi.fn(async () => {}),
      incrementInstall: vi.fn(async () => {}),
    }));
    vi.doMock("@/shared/infra/supabaseAuth", () => ({
      isSignedIn: () => false,
    }));

    const { useFeedLikes } = await import("../../../src/features/gallery/useFeedLikes");
    const hook = env.mount(() => useFeedLikes());

    hook.current().toggleLike("theme-429");
    // Optimistic state is applied immediately before server response.
    expect(hook.current().likedOf("theme-429")).toBe(true);
    expect(hook.current().deltaOf("theme-429")).toBe(1);
    expect(JSON.parse(localStorage.getItem("huefy.liked.theme_ids") ?? "[]")).toEqual([
      "theme-429",
    ]);

    rejectLike(new LikeRateLimitError());
    await flushMicrotasks();

    expect(hook.current().likedOf("theme-429")).toBe(false);
    expect(hook.current().deltaOf("theme-429")).toBe(0);
    expect(hook.current().likeError).toBe("rate_limited");
    expect(JSON.parse(localStorage.getItem("huefy.liked.theme_ids") ?? "[]")).toEqual([]);

    vi.advanceTimersByTime(4000);
    expect(hook.current().likeError).toBeNull();

    hook.unmount();
  });

  it("rolls back optimistic unlike and surfaces generic failed error on network errors", async () => {
    vi.resetModules();
    localStorage.setItem("huefy.liked.theme_ids", JSON.stringify(["theme-err"]));
    const env = createHookEnvironment();
    const unlikeThemeMock = vi.fn(async () => {
      throw new Error("Anonymous unlike failed: 503");
    });

    vi.doMock("react", () => env.reactMock);
    vi.doMock("@/shared/infra/supabaseFeed", () => ({
      supabaseConfigured: true,
      LikeRateLimitError,
      fetchMyLikedThemeIds: vi.fn(async () => []),
      likeTheme: vi.fn(async () => {}),
      unlikeTheme: unlikeThemeMock,
      incrementInstall: vi.fn(async () => {}),
    }));
    vi.doMock("@/shared/infra/supabaseAuth", () => ({
      isSignedIn: () => false,
    }));

    const { useFeedLikes } = await import("../../../src/features/gallery/useFeedLikes");
    const hook = env.mount(() => useFeedLikes());

    expect(hook.current().likedOf("theme-err")).toBe(true);
    hook.current().toggleLike("theme-err");
    await flushMicrotasks();

    expect(unlikeThemeMock).toHaveBeenCalledWith("theme-err");
    expect(hook.current().likedOf("theme-err")).toBe(true);
    expect(hook.current().deltaOf("theme-err")).toBe(0);
    expect(hook.current().likeError).toBe("failed");
    expect(JSON.parse(localStorage.getItem("huefy.liked.theme_ids") ?? "[]")).toEqual([
      "theme-err",
    ]);

    hook.unmount();
  });

  it("hydrates signed-in user likes from Supabase on mount", async () => {
    vi.resetModules();
    const env = createHookEnvironment();
    const fetchMyLikedThemeIdsMock = vi.fn(async () => ["signed-theme-1"]);

    vi.doMock("react", () => env.reactMock);
    vi.doMock("@/shared/infra/supabaseFeed", () => ({
      supabaseConfigured: true,
      LikeRateLimitError,
      fetchMyLikedThemeIds: fetchMyLikedThemeIdsMock,
      likeTheme: vi.fn(async () => {}),
      unlikeTheme: vi.fn(async () => {}),
      incrementInstall: vi.fn(async () => {}),
    }));
    vi.doMock("@/shared/infra/supabaseAuth", () => ({
      isSignedIn: () => true,
    }));

    const { useFeedLikes } = await import("../../../src/features/gallery/useFeedLikes");
    const hook = env.mount(() => useFeedLikes());
    await flushMicrotasks();

    expect(fetchMyLikedThemeIdsMock).toHaveBeenCalledTimes(1);
    expect(hook.current().likedOf("signed-theme-1")).toBe(true);

    hook.unmount();
  });

  it("does not double-count likes after sorting fetches updated server totals", async () => {
    vi.resetModules();
    const env = createHookEnvironment();
    const likeThemeMock = vi.fn(async () => ({ isLiked: true, likeCount: 5 }));
    const unlikeThemeMock = vi.fn(async () => ({ isLiked: false, likeCount: 4 }));

    vi.doMock("react", () => env.reactMock);
    vi.doMock("@/shared/infra/supabaseFeed", () => ({
      supabaseConfigured: true,
      LikeRateLimitError,
      fetchMyLikedThemeIds: vi.fn(async () => []),
      likeTheme: likeThemeMock,
      unlikeTheme: unlikeThemeMock,
      incrementInstall: vi.fn(async () => {}),
    }));
    vi.doMock("@/shared/infra/supabaseAuth", () => ({
      isSignedIn: () => false,
    }));

    const { useFeedLikes } = await import("../../../src/features/gallery/useFeedLikes");
    const hook = env.mount(() => useFeedLikes());

    // Initial Trending row has like_count = 4.
    expect(hook.current().countOf("theme-sort", 4)).toBe(4);

    // Click Like: optimistic 5 before server settles.
    hook.current().toggleLike("theme-sort");
    expect(hook.current().countOf("theme-sort", 4)).toBe(5);

    await flushMicrotasks();

    // Settled: pending delta cleared, server count 5 held even for stale Trending row (4),
    // and switching to New sort with fresh server row (5) stays 5 (never 6!).
    expect(hook.current().deltaOf("theme-sort")).toBe(0);
    expect(hook.current().countOf("theme-sort", 4)).toBe(5);
    expect(hook.current().countOf("theme-sort", 5)).toBe(5);

    // Unlike settles cleanly back to 4 for both fresh (5) and cached (4) rows.
    hook.current().toggleLike("theme-sort");
    await flushMicrotasks();
    expect(hook.current().likedOf("theme-sort")).toBe(false);
    expect(hook.current().countOf("theme-sort", 5)).toBe(4);
    expect(hook.current().countOf("theme-sort", 4)).toBe(4);

    hook.unmount();
  });

  it("reconciles server-cleared signed-in likes, guards slow hydration races, and isolates logout cache", async () => {
    vi.resetModules();
    const listeners = new Map<string, Set<() => void>>();
    const win = {
      localStorage,
      addEventListener: (name: string, fn: () => void) => {
        const set = listeners.get(name) ?? new Set();
        set.add(fn);
        listeners.set(name, set);
      },
      removeEventListener: (name: string, fn: () => void) => {
        listeners.get(name)?.delete(fn);
      },
      dispatchEvent: (event: Event) => {
        for (const fn of listeners.get(event.type) ?? []) fn();
        return true;
      },
    };
    vi.stubGlobal("window", win);

    // Anonymous user liked "anon-theme" previously; signed-in user had stale cache for "auth-theme".
    localStorage.setItem("huefy.liked.theme_ids", JSON.stringify(["anon-theme"]));
    localStorage.setItem(
      "huefy.liked.auth.theme_ids",
      JSON.stringify(["auth-theme", "stale-other-device"]),
    );

    let signedIn = true;
    let resolveHydration!: (ids: string[]) => void;
    const hydrationPromise = new Promise<string[]>((resolve) => {
      resolveHydration = resolve;
    });
    const unlikeThemeMock = vi.fn(async () => ({ isLiked: false, likeCount: 4 }));

    const env = createHookEnvironment();
    vi.doMock("react", () => env.reactMock);
    vi.doMock("@/shared/infra/supabaseFeed", () => ({
      supabaseConfigured: true,
      LikeRateLimitError,
      fetchMyLikedThemeIds: vi.fn(() => hydrationPromise),
      likeTheme: vi.fn(async () => ({ isLiked: true, likeCount: 5 })),
      unlikeTheme: unlikeThemeMock,
      incrementInstall: vi.fn(async () => {}),
    }));
    vi.doMock("@/shared/infra/supabaseAuth", () => ({
      isSignedIn: () => signedIn,
    }));

    const { useFeedLikes } = await import("../../../src/features/gallery/useFeedLikes");
    const hook = env.mount(() => useFeedLikes());

    expect(hook.current().likedOf("auth-theme")).toBe(true);
    expect(hook.current().likedOf("stale-other-device")).toBe(true);

    // User unlikes "auth-theme" while hydration is still in-flight; server confirms count 4.
    hook.current().toggleLike("auth-theme");
    await flushMicrotasks();
    expect(hook.current().likedOf("auth-theme")).toBe(false);
    expect(hook.current().countOf("auth-theme", 4)).toBe(4);

    // Earlier slow hydration resolves with ["auth-theme"] (and without "stale-other-device").
    // "stale-other-device" is reconciled away, while "auth-theme" stays unliked!
    resolveHydration(["auth-theme"]);
    await flushMicrotasks();
    expect(hook.current().likedOf("auth-theme")).toBe(false);
    expect(hook.current().likedOf("stale-other-device")).toBe(false);
    expect(JSON.parse(localStorage.getItem("huefy.liked.auth.theme_ids") ?? "[]")).toEqual([]);
    // Anonymous cache was never mixed or clobbered.
    expect(JSON.parse(localStorage.getItem("huefy.liked.theme_ids") ?? "[]")).toEqual([
      "anon-theme",
    ]);

    // Sign out clears auth cache and restores anonymous local intent cleanly.
    signedIn = false;
    localStorage.removeItem("huefy.liked.auth.theme_ids");
    win.dispatchEvent(new Event("huefy:auth-changed"));
    expect(hook.current().likedOf("auth-theme")).toBe(false);
    expect(hook.current().likedOf("anon-theme")).toBe(true);

    hook.unmount();
  });
});
