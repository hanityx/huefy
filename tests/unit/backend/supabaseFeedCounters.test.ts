import "fake-indexeddb/auto";
import { clear, createStore } from "idb-keyval";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveThemeRow } from "../../../cli/themeSource";
import {
  deleteThemeAnon,
  fetchThemeById,
  fetchThemePage,
  fetchThemesByHandle,
  fetchMyLikedThemeIds,
  incrementInstall,
  LikeRateLimitError,
  likeTheme,
  PublishApiError,
  publishTheme,
  publishThemeAnon,
  unlikeTheme,
} from "../../../src/shared/infra/supabaseFeed";
import {
  getAnonDeleteToken,
  saveAnonDeleteToken,
} from "../../../src/shared/infra/anonDeleteTokens";

type Call = { url: string; method: string; body?: unknown; headers: Record<string, string> };

const calls: Call[] = [];

const makeLocalStorage = () => {
  const store = new Map<string, string>();
  return {
    keys: () => [...store.keys()],
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  };
};

const localStorage = makeLocalStorage();
const journal = createStore("huefy-publications", "pending");

const stubFetch = (response: unknown = [], ok = true, status = ok ? 200 : 404) => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({
        url,
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(init.body as string) : undefined,
        headers: (init?.headers as Record<string, string>) ?? {},
      });
      return { ok, status, json: async () => response } as Response;
    }),
  );
};

describe("supabase feed counters", () => {
  beforeEach(async () => {
    await clear(journal);
    calls.length = 0;
    localStorage.clear();
    localStorage.setItem("huefy.sb.access_token", "test-jwt");
    vi.stubEnv("VITE_ENABLE_GITHUB_AUTH", "1");
    vi.stubGlobal("window", { localStorage });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("likeTheme calls the authenticated like RPC carrying the user JWT without session_id and returns parsed count", async () => {
    stubFetch([{ is_liked: true, like_count: 5 }]);
    const result = await likeTheme("theme-1");
    expect(result).toEqual({ isLiked: true, likeCount: 5 });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("/rest/v1/rpc/toggle_theme_like");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].body).toEqual({ target_theme_id: "theme-1", liked: true });
    expect(calls[0].headers.Authorization).toBe("Bearer test-jwt");
  });

  it("unlikeTheme calls the authenticated like RPC with liked=false and returns parsed count", async () => {
    stubFetch([{ is_liked: false, like_count: 4 }]);
    const result = await unlikeTheme("theme-1");
    expect(result).toEqual({ isLiked: false, likeCount: 4 });
    expect(calls[0].url).toContain("/rest/v1/rpc/toggle_theme_like");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].body).toEqual({ target_theme_id: "theme-1", liked: false });
    expect(calls[0].headers.Authorization).toBe("Bearer test-jwt");
  });

  it("likeTheme routes anonymous likes through POST /api/like instead of calling Supabase directly and returns parsed count", async () => {
    localStorage.clear();
    stubFetch({ liked: true, likeCount: 7 });

    const result = await likeTheme("theme-1");

    expect(result).toEqual({ isLiked: true, likeCount: 7 });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("/api/like");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].body).toEqual({ themeId: "theme-1", liked: true });
    expect(calls[0].headers.Authorization).toBeUndefined();
  });

  it("likeTheme clears stale JWT on 401 and falls back to /api/like", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method ?? "GET",
          body: init?.body ? JSON.parse(init.body as string) : undefined,
          headers: (init?.headers as Record<string, string>) ?? {},
        });
        return {
          ok: calls.length > 1,
          status: calls.length > 1 ? 200 : 401,
          json: async () => (calls.length > 1 ? { liked: true, likeCount: 1 } : {}),
        } as Response;
      }),
    );

    await likeTheme("theme-1");

    expect(calls).toHaveLength(2);
    expect(calls[0].url).toContain("/rest/v1/rpc/toggle_theme_like");
    expect(calls[0].headers.Authorization).toBe("Bearer test-jwt");
    expect(calls[1].url).toBe("/api/like");
    expect(calls[1].body).toEqual({ themeId: "theme-1", liked: true });
    expect(localStorage.getItem("huefy.sb.access_token")).toBeNull();
  });

  it("likeTheme throws LikeRateLimitError on HTTP 429 from /api/like and DB 42901 from RPC", async () => {
    localStorage.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          ({
            ok: false,
            status: 429,
            json: async () => ({ error: "rate_limited" }),
          }) as Response,
      ),
    );
    await expect(likeTheme("theme-1")).rejects.toBeInstanceOf(LikeRateLimitError);

    localStorage.setItem("huefy.sb.access_token", "test-jwt");
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          ({
            ok: false,
            status: 400,
            json: async () => ({ code: "42901", message: "like rate limit exceeded" }),
          }) as Response,
      ),
    );
    await expect(likeTheme("theme-1")).rejects.toBeInstanceOf(LikeRateLimitError);
  });

  it("incrementInstall calls the install RPC with the theme id", async () => {
    stubFetch();
    vi.stubGlobal("crypto", { randomUUID: () => "session-1" });
    await incrementInstall("theme-2");
    expect(calls[0].url).toContain("/rest/v1/rpc/increment_install");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].body).toEqual({ theme: "theme-2", session_id: "session-1" });
  });

  it("fetchMyLikedThemeIds maps rows to ids; returns [] without a token", async () => {
    stubFetch([{ theme_id: "a" }, { theme_id: "b" }]);
    expect(await fetchMyLikedThemeIds()).toEqual(["a", "b"]);

    localStorage.clear();
    expect(await fetchMyLikedThemeIds()).toEqual([]);
  });

  it("v1 default (VITE_ENABLE_GITHUB_AUTH unset) ignores stale local JWT and routes likes anonymously", async () => {
    vi.stubEnv("VITE_ENABLE_GITHUB_AUTH", "");
    stubFetch({ liked: true, likeCount: 3 });

    expect(await fetchMyLikedThemeIds()).toEqual([]);
    const res = await likeTheme("theme-1");
    expect(res).toEqual({ isLiked: true, likeCount: 3 });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("/api/like");
  });

  it("deleteThemeAnon only drops the token on a genuine JSON not_found 404", async () => {
    const themeId = "4f7f15d4-52d8-4e62-8f38-fb6f16d38a21";
    const token = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde";
    saveAnonDeleteToken(themeId, token);

    const stubStatus = (status: number, json: () => Promise<unknown>) =>
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ ok: false, status, json }) as Response),
      );

    stubFetch({ deleted: false });
    await expect(deleteThemeAnon(themeId, token)).rejects.toThrow();
    expect(getAnonDeleteToken(themeId)).toBe(token);

    // HTML / proxy / misrouted 404: body is not JSON.
    stubStatus(404, async () => {
      throw new SyntaxError("Unexpected token '<'");
    });
    await expect(deleteThemeAnon(themeId, token)).rejects.toThrow("Theme delete failed: 404");
    expect(getAnonDeleteToken(themeId)).toBe(token);

    // JSON 404 that is not our API's not_found contract.
    stubStatus(404, async () => ({ message: "Not Found" }));
    await expect(deleteThemeAnon(themeId, token)).rejects.toThrow("Theme delete failed: 404");
    expect(getAnonDeleteToken(themeId)).toBe(token);

    stubStatus(403, async () => ({ error: "forbidden_origin" }));
    await expect(deleteThemeAnon(themeId, token)).rejects.toThrow("Theme delete failed: 403");
    expect(getAnonDeleteToken(themeId)).toBe(token);

    stubStatus(429, async () => ({ error: "rate_limited" }));
    await expect(deleteThemeAnon(themeId, token)).rejects.toMatchObject({
      name: "PublishApiError",
      code: "rate_limited",
    });
    expect(getAnonDeleteToken(themeId)).toBe(token);

    stubStatus(500, async () => ({ error: "upstream_error" }));
    await expect(deleteThemeAnon(themeId, token)).rejects.toThrow("Theme delete failed: 500");
    expect(getAnonDeleteToken(themeId)).toBe(token);

    stubStatus(404, async () => ({ error: "not_found" }));
    await expect(deleteThemeAnon(themeId, token)).resolves.toBe("not_found");
    expect(getAnonDeleteToken(themeId)).toBeNull();
  });

  it("does not send a publish if neither storage area can retain delete access", async () => {
    vi.stubGlobal("window", {});
    stubFetch();
    await expect(
      publishThemeAnon({
        name: "Pine",
        recipe: { schema: 1, hue: 162, mood: "safe", seed: 42 },
      }),
    ).rejects.toMatchObject({ code: "storage_unavailable" });
    expect(calls).toHaveLength(0);
  });

  const pine = { name: "Pine", recipe: { schema: 1, hue: 162, mood: "safe", seed: 42 } } as const;
  const publishedPine = {
    theme: { id: "4f7f15d4-52d8-4e62-8f38-fb6f16d38a21", recipe: pine.recipe },
    deleteToken: "A".repeat(43),
  };

  describe.each(["headers", "body"])("stalled %s", (stage) => {
    // Deliberately ignore abort, then deliver a late success. Neither a stuck
    // transport nor a delayed parser may complete a timed-out mutation.
    const stall = async (send: () => Promise<unknown>, payload?: unknown) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const started = Promise.withResolvers<void>();
      const headers = Promise.withResolvers<Response>();
      const body = Promise.withResolvers<unknown>();
      const res = { ok: true, status: 200, json: () => body.promise } as Response;
      const request = vi.fn<typeof fetch>(() => {
        started.resolve();
        return headers.promise;
      });
      vi.stubGlobal("fetch", request);
      const result = send().catch((error: unknown) => error);
      await started.promise;
      await vi.advanceTimersByTimeAsync(9_000);
      const init = request.mock.calls[0][1];
      expect(init?.signal?.aborted).not.toBe(true);
      if (stage === "body") headers.resolve(res);
      await vi.advanceTimersByTimeAsync(1_000);
      const error = await Promise.race([result, "still waiting"]);
      expect(error).toBeInstanceOf(Error);
      expect(init?.signal?.aborted).toBe(true);
      headers.resolve(res);
      body.resolve(payload);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(request).toHaveBeenCalledTimes(1);
      vi.useRealTimers();
      return { error, sent: init?.body };
    };

    it("retries a publication with the same request ID and frozen body", async () => {
      const { error, sent } = await stall(() => publishThemeAnon(pine), publishedPine);
      expect(error).toMatchObject({ code: "unconfirmed" });
      expect(getAnonDeleteToken(publishedPine.theme.id)).toBeNull();
      stubFetch(publishedPine);
      await publishThemeAnon(pine);
      expect(calls[0].body).toEqual(JSON.parse(String(sent)));
      expect(getAnonDeleteToken(publishedPine.theme.id)).toBe(publishedPine.deleteToken);
    });

    it("keeps deletion access until the next confirmed delete", async () => {
      const { theme, deleteToken } = publishedPine;
      saveAnonDeleteToken(theme.id, deleteToken);
      const remove = () => deleteThemeAnon(theme.id, deleteToken);
      await stall(remove, { deleted: true });
      expect(getAnonDeleteToken(theme.id)).toBe(deleteToken);
      stubFetch({ deleted: true });
      await expect(remove()).resolves.toBe("deleted");
      expect(getAnonDeleteToken(theme.id)).toBeNull();
    });

    it("does not repeat a signed-in or anonymous like", async () => {
      await stall(() => likeTheme("theme-1"));
      localStorage.clear();
      await stall(() => unlikeTheme("theme-1"));
    });

    it("bounds signed-in publishing and liked-theme reads", async () => {
      await stall(() => publishTheme({ ...pine, handle: "author" }));
      await stall(fetchMyLikedThemeIds);
    });

    it("ends a stalled CLI lookup and accepts the next response", async () => {
      const lookup = () =>
        resolveThemeRow("theme-1", {
          supabaseUrl: "https://supabase.test",
          supabaseAnonKey: "test",
        });
      const { error } = await stall(lookup);
      expect(error).toMatchObject({ message: expect.stringMatching(/timed out/i) });
      stubFetch([{ id: "theme-1" }]);
      await expect(lookup()).resolves.toMatchObject({ id: "theme-1" });
    });
  });

  it("reuses the committed intent when the second tab still sees an empty local cache", async () => {
    stubFetch({});
    await expect(publishThemeAnon(pine)).rejects.toMatchObject({ code: "unconfirmed" });
    const other = makeLocalStorage();
    vi.stubGlobal("window", { localStorage: other });
    await expect(publishThemeAnon(pine)).rejects.toMatchObject({ code: "unconfirmed" });
    expect(calls).toHaveLength(2);
    expect(calls[1].body).toEqual(calls[0].body);
    stubFetch(publishedPine);
    await publishThemeAnon(pine);
    expect(calls[2].body).toEqual(calls[0].body);
    await publishThemeAnon(pine);
    expect(calls[3].body).not.toEqual(calls[0].body);
  });

  it("requires verified durable storage of the complete intent before sending", async () => {
    vi.stubGlobal("window", {
      localStorage: {
        ...localStorage,
        setItem(key: string, value: string) {
          if (!value.includes("Pine")) localStorage.setItem(key, value);
        },
      },
      sessionStorage: makeLocalStorage(),
    });
    stubFetch(publishedPine);
    await expect(publishThemeAnon(pine)).rejects.toMatchObject({ code: "storage_unavailable" });
    expect(calls).toHaveLength(0);
  });

  it("keeps the original request after a 201 if storage drops the delete key", async () => {
    vi.stubGlobal("window", {
      localStorage: {
        ...localStorage,
        setItem(key: string, value: string) {
          if (!value.includes(publishedPine.deleteToken)) localStorage.setItem(key, value);
        },
      },
    });
    stubFetch(publishedPine);
    await publishThemeAnon(pine);
    vi.stubGlobal("window", { localStorage });
    await publishThemeAnon(pine);
    expect(calls[1].body).toEqual(calls[0].body);
    await publishThemeAnon(pine);
    expect(calls[2].body).not.toEqual(calls[0].body);
  });

  it("requires the tab-only warning before starting a session journal and reuses it on retry", async () => {
    const sessionStorage = makeLocalStorage();
    vi.stubGlobal("window", { sessionStorage });
    stubFetch({});
    await expect(publishThemeAnon(pine)).rejects.toMatchObject({ code: "storage_unavailable" });
    expect(calls).toHaveLength(0);
    await expect(publishThemeAnon({ ...pine, sessionOnly: true })).rejects.toMatchObject({
      code: "unconfirmed",
    });
    vi.stubGlobal("window", { localStorage, sessionStorage });
    stubFetch(publishedPine);
    await publishThemeAnon(pine);
    expect(calls[1].body).toEqual(calls[0].body);
    await publishThemeAnon(pine);
    expect(calls[2].body).not.toEqual(calls[0].body);
  });

  it("does not silently fall back to a tab when only the probe fits on disk", async () => {
    vi.stubGlobal("window", {
      localStorage: {
        ...localStorage,
        setItem(key: string, value: string) {
          if (value.length > 80) throw new DOMException("Full", "QuotaExceededError");
          localStorage.setItem(key, value);
        },
      },
      sessionStorage: makeLocalStorage(),
    });
    stubFetch(publishedPine);
    await expect(publishThemeAnon(pine)).rejects.toMatchObject({ code: "storage_unavailable" });
    expect(calls).toHaveLength(0);
  });

  it("preserves invalid records and requires explicit new publication for undated IDs", async () => {
    stubFetch({});
    await expect(publishThemeAnon(pine)).rejects.toMatchObject({ code: "unconfirmed" });
    const key = localStorage.keys().find((key) => key.startsWith("huefy:publish:v2:"))!;
    const record = JSON.parse(localStorage.getItem(key)!);
    const malformed = JSON.stringify({ ...record, requestId: [record.requestId] });
    localStorage.setItem(key, malformed);
    await expect(publishThemeAnon(pine)).rejects.toMatchObject({ code: "storage_unavailable" });
    expect(localStorage.getItem(key)).toBe(malformed);
    localStorage.removeItem(key);
    await clear(journal);
    const legacyKey = key.replace(":v2:", ":v1:");
    localStorage.setItem(legacyKey, record.requestId);
    await expect(publishThemeAnon(pine)).rejects.toMatchObject({ code: "expired" });
    expect(calls).toHaveLength(1);
    stubFetch(publishedPine);
    await publishThemeAnon({ ...pine, startNew: true });
    expect(calls[1].body).not.toEqual(calls[0].body);
    expect(localStorage.getItem(legacyKey)).toBeNull();
    // Subsequent publishes of other themes are no longer blocked by the retired v1 key.
    await publishThemeAnon({ ...pine, name: "Cedar" });
    expect(calls).toHaveLength(3);
  });

  it("asks before publishing when a different v1 ID cannot be linked to its original body, then retires it", async () => {
    const sessionStorage = makeLocalStorage();
    vi.stubGlobal("window", { localStorage, sessionStorage });
    const key = "huefy:publish:v1:opaque";
    const id = crypto.randomUUID();
    sessionStorage.setItem(key, id);
    stubFetch(publishedPine);
    await expect(publishThemeAnon(pine)).rejects.toMatchObject({ code: "expired" });
    expect(calls).toHaveLength(0);
    await publishThemeAnon({ ...pine, startNew: true });
    expect(sessionStorage.getItem(key)).toBeNull();
    expect(calls).toHaveLength(1);
    await publishThemeAnon({ ...pine, name: "Birch" });
    expect(calls).toHaveLength(2);
  });

  it("blocks expired retries from both an old form and a new tab", async () => {
    const now = vi.spyOn(Date, "now");
    const start = now();
    const intent = new Map<string, string>();
    stubFetch({});
    try {
      await expect(publishThemeAnon({ ...pine, intent })).rejects.toMatchObject({
        code: "unconfirmed",
      });
      now.mockReturnValue(start + (48 * 60 - 1) * 60000);
      await expect(publishThemeAnon(pine)).rejects.toMatchObject({ code: "unconfirmed" });
      expect(calls[1].body).toEqual(calls[0].body);
      now.mockReturnValue(start + 49 * 3600000);
      for (const form of [intent, undefined]) {
        await expect(publishThemeAnon({ ...pine, intent: form })).rejects.toMatchObject({
          code: "expired",
        });
      }
      expect(calls).toHaveLength(2);
    } finally {
      now.mockRestore();
    }
  });

  it("keeps a pending publish across ambiguous replies, then starts a fresh intent", async () => {
    const input = {
      name: "Pine",
      recipe: { schema: 1, hue: 162, mood: "safe", seed: 42 },
    } as const;
    stubFetch({}, true);
    await expect(publishThemeAnon(input)).rejects.toThrow("Invalid publish response");
    stubFetch({
      theme: { id: "4f7f15d4-52d8-4e62-8f38-fb6f16d38a21", recipe: input.recipe },
      deleteToken: "A".repeat(43),
    });
    await publishThemeAnon(input);
    await publishThemeAnon(input);
    const requests = calls.map((call) => (call.body as { requestId: string }).requestId);
    expect(requests[0]).toBeTruthy();
    expect(requests[1]).toBe(requests[0]);
    expect(requests[2]).not.toBe(requests[0]);
  });

  it("binds retries to the open form across other tabs' recovery, deletion and new publishes", async () => {
    const actions = fc.constantFrom(
      "lost",
      "recover",
      "delete",
      "new",
      "retry",
      "edit",
      "transient",
    );
    await fc.assert(
      fc.asyncProperty(fc.array(actions, { minLength: 1, maxLength: 20 }), async (steps) => {
        localStorage.clear();
        await clear(journal);
        calls.length = 0;
        const original = new Map<string, string>();
        const input = {
          name: "Pine",
          recipe: { schema: 1, hue: 162, mood: "safe", seed: 42 },
        } as const;
        const ok = {
          theme: { id: "4f7f15d4-52d8-4e62-8f38-fb6f16d38a21", recipe: input.recipe },
          deleteToken: "A".repeat(43),
        };
        const lastId = () => (calls.at(-1)!.body as { requestId: string }).requestId;
        const lost = async (intent?: Map<string, string>, name: string = input.name) => {
          stubFetch({}, true);
          await expect(publishThemeAnon({ ...input, name, intent })).rejects.toMatchObject({
            code: "unconfirmed",
          });
          return lastId();
        };
        const first = await lost(original);
        let pending: string | undefined = first;
        let removed = false;
        for (const action of steps) {
          if (action === "transient") {
            stubFetch({ error: "missing_client_ip" }, false, 400);
            await expect(publishThemeAnon({ ...input, intent: original })).rejects.toThrow();
            expect(lastId()).toBe(first);
          } else if (action === "edit") {
            expect(await lost(original, "Cedar")).not.toBe(first);
          } else if (action === "new") {
            const next = await lost();
            if (pending) expect(next).toBe(pending);
            else expect(next).not.toBe(first);
            pending = next;
          } else if (action === "recover" && pending) {
            stubFetch(ok);
            await publishThemeAnon(input);
            expect(lastId()).toBe(pending);
            pending = undefined;
          } else if (action === "delete" && pending !== first) {
            removed = true;
          } else if (action === "retry") {
            stubFetch(
              removed ? { error: "publication_removed" } : ok,
              !removed,
              removed ? 410 : 201,
            );
            const request = publishThemeAnon({ ...input, intent: original });
            if (removed)
              await expect(request).rejects.toMatchObject({ code: "publication_removed" });
            else await request;
            expect(lastId()).toBe(first);
            if (pending === first) pending = undefined;
          } else if (action === "lost") {
            expect(await lost(original)).toBe(first);
          }
        }
        if (pending) expect(await lost()).toBe(pending);
      }),
      {
        examples: [
          [["recover", "delete", "new", "retry", "lost"]],
          [["recover", "edit", "retry", "new"]],
          [["transient", "lost", "new", "recover"]],
        ],
      },
    );
  });

  it("publishThemeAnon stores the returned deleteToken and deleteThemeAnon removes it on success", async () => {
    const token = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde";
    const createdTheme = {
      id: "4f7f15d4-52d8-4e62-8f38-fb6f16d38a21",
      handle: "community",
      name: "Midnight Pine",
      recipe: { schema: 1, hue: 162, mood: "safe", appearance: "dark", seed: 42 },
      parent_id: null,
      install_count: 0,
      like_count: 0,
      created_at: "2026-12-18T00:00:00Z",
    };
    stubFetch({ theme: createdTheme, deleteToken: token }, true);

    const published = await publishThemeAnon({
      name: "Midnight Pine",
      recipe: { schema: 1, hue: 162, mood: "safe", appearance: "dark", seed: 42 },
    });
    expect(published.theme.id).toBe(createdTheme.id);
    expect(published.theme.handle).toBe("community");
    expect(getAnonDeleteToken(createdTheme.id)).toBe(token);
    expect(published.deleteTokenStorage).toBe("local");
    expect(calls[0].url).toBe("/api/publish");

    calls.length = 0;
    stubFetch({ deleted: true }, true);
    const delResult = await deleteThemeAnon(createdTheme.id, token);
    expect(delResult).toBe("deleted");
    expect(getAnonDeleteToken(createdTheme.id)).toBeNull();
    expect(calls[0].url).toBe("/api/theme-delete");

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          ({
            ok: false,
            status: 422,
            json: async () => ({ error: "title_not_allowed" }),
          }) as Response,
      ),
    );
    await expect(
      publishThemeAnon({
        name: "Bad Title",
        recipe: { schema: 1, hue: 162, mood: "safe", appearance: "dark", seed: 42 },
      }),
    ).rejects.toMatchObject({ name: "PublishApiError", code: "title_not_allowed" });

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          ({
            ok: false,
            status: 409,
            json: async () => ({ error: "handle_reserved" }),
          }) as Response,
      ),
    );
    await expect(
      publishThemeAnon({
        name: "Nord 2.0",
        handle: "alice.one",
        recipe: { schema: 1, hue: 162, mood: "safe", appearance: "dark", seed: 42 },
      }),
    ).rejects.toMatchObject({ name: "PublishApiError", code: "handle_reserved" });

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          ({
            ok: false,
            status: 422,
            json: async () => ({ error: "handle_not_allowed" }),
          }) as Response,
      ),
    );
    await expect(
      publishThemeAnon({
        name: "Nord 2.0",
        handle: "admin",
        recipe: { schema: 1, hue: 162, mood: "safe", appearance: "dark", seed: 42 },
      }),
    ).rejects.toMatchObject({ name: "PublishApiError", code: "handle_not_allowed" });

    expect(new PublishApiError("rate_limited").code).toBe("rate_limited");
  });

  it("public theme reads ignore stale local auth tokens", async () => {
    stubFetch([]);
    await fetchThemePage({ sort: "Recent", limit: 60 });
    await fetchThemeById("theme-1");
    await fetchThemesByHandle("demo-user");

    expect(calls).toHaveLength(3);
    expect(calls[0].url).toContain("/rest/v1/rpc/feed_ranked");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].body).toEqual({
      feed_sort: "Recent",
      result_limit: 61,
      cursor_score: null,
      cursor_created_at: null,
      cursor_id: null,
      mood_filter: null,
      hue_min: null,
      hue_max: null,
      hue_wrap: false,
      search_query: null,
    });
    expect(calls[1].url).toContain("/rest/v1/rpc/theme_detail");
    expect(calls[1].method).toBe("POST");
    expect(calls[1].body).toEqual({ theme: "theme-1" });
    expect(calls[2].url).toContain("/rest/v1/rpc/themes_by_handle");
    expect(calls[2].method).toBe("POST");
    expect(calls[2].body).toEqual({ profile_handle: "demo-user", result_limit: 120 });
    for (const call of calls) {
      expect(call.headers.Authorization).not.toBe("Bearer test-jwt");
      expect(call.headers.Authorization).toBe("Bearer test-anon-key");
    }
  });

  it("cancels an in-flight read when the user changes the feed filter", async () => {
    const request = new AbortController();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => reject(init.signal?.reason), {
              once: true,
            });
          }),
      ),
    );
    const old = fetchThemePage({ filters: { query: "ice" }, signal: request.signal });
    request.abort();
    await expect(old).rejects.toMatchObject({ name: "AbortError" });
  });

  it("fetchThemePage sends cursor filters and returns the next cursor", async () => {
    stubFetch([
      {
        id: "theme-a",
        handle: "one",
        name: "Carbon One",
        recipe: { schema: 1, name: "Carbon One", hue: 220, mood: "bold", seed: 1 },
        parent_id: null,
        install_count: 7,
        like_count: 11,
        created_at: "2026-05-31T01:00:00.000Z",
        rank_score: 91,
      },
      {
        id: "theme-b",
        handle: "two",
        name: "Carbon Two",
        recipe: { schema: 1, name: "Carbon Two", hue: 240, mood: "bold", seed: 2 },
        parent_id: null,
        install_count: 5,
        like_count: 10,
        created_at: "2026-05-31T00:30:00.000Z",
        rank_score: 88,
      },
      {
        id: "theme-c",
        handle: "three",
        name: "Carbon Three",
        recipe: { schema: 1, name: "Carbon Three", hue: 260, mood: "bold", seed: 3 },
        parent_id: null,
        install_count: 3,
        like_count: 9,
        created_at: "2026-05-31T00:00:00.000Z",
        rank_score: 70,
      },
    ]);

    const page = await fetchThemePage({
      sort: "Trending",
      limit: 2,
      cursor: {
        rankScore: 100,
        createdAt: "2026-05-31T02:00:00.000Z",
        id: "cursor-id",
      },
      filters: { mood: "bold", hueMin: 321, hueMax: 70, hueWrap: true, query: "Carbon" },
    });

    expect(calls[0].body).toEqual({
      feed_sort: "Trending",
      result_limit: 3,
      cursor_score: 100,
      cursor_created_at: "2026-05-31T02:00:00.000Z",
      cursor_id: "cursor-id",
      mood_filter: "bold",
      hue_min: 321,
      hue_max: 70,
      hue_wrap: true,
      search_query: "Carbon",
    });
    expect(page.items).toHaveLength(2);
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toEqual({
      rankScore: 88,
      createdAt: "2026-05-31T00:30:00.000Z",
      id: "theme-b",
    });
  });

  it("fetchThemePage normalizes leading @ handle queries before calling feed_ranked", async () => {
    stubFetch([]);
    await fetchThemePage({
      sort: "Recent",
      limit: 10,
      filters: { query: "@violet.river" },
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("/rest/v1/rpc/feed_ranked");
    expect(calls[0].body).toMatchObject({
      search_query: "violet.river",
    });
  });

  it("normalizes malformed feed recipe rows before UI consumption", async () => {
    stubFetch([
      {
        id: "theme-bad",
        handle: "bad",
        name: "Bad Row",
        recipe: { schema: 1, hue: 721, mood: "weird", seed: "oops" },
        parent_id: null,
        install_count: 0,
        like_count: 0,
        created_at: "2026-05-31T00:00:00.000Z",
        rank_score: "5",
      },
    ]);

    const page = await fetchThemePage({ sort: "Recent", limit: 1 });

    expect(page.items[0].recipe).toMatchObject({
      schema: 1,
      id: "theme-bad",
      name: "Bad Row",
      hue: 1,
      mood: "safe",
    });
    expect(page.items[0].rank_score).toBe(5);
  });

  it("publishTheme uses the backend-owned publish RPC", async () => {
    stubFetch([
      {
        id: "theme-new",
        handle: "server.handle",
        name: "Published",
        recipe: {
          schema: 1,
          name: "Published",
          hue: 156,
          mood: "safe",
          seed: 10,
          overrides: { keyword: "#f8fafc" },
        },
        parent_id: null,
        install_count: 0,
        like_count: 0,
        created_at: "2026-05-31T00:00:00.000Z",
      },
    ]);

    await publishTheme({
      handle: "client-ignored",
      name: "Published",
      recipe: {
        schema: 1,
        name: "Published",
        hue: 156,
        mood: "safe",
        appearance: "dark",
        seed: 10,
        overrides: { keyword: "#f8fafc" },
      },
      parentId: null,
    });

    expect(calls[0].url).toContain("/rest/v1/rpc/publish_theme");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].body).toEqual({
      theme_name: "Published",
      theme_recipe: {
        schema: 1,
        parentId: null,
        name: "Published",
        hue: 156,
        mood: "safe",
        appearance: "dark",
        seed: 10,
        overrides: { keyword: "#f8fafc" },
      },
      parent: null,
    });
    expect(calls[0].headers.Authorization).toBe("Bearer test-jwt");
  });

  it("does not silently use legacy reads when the unfiltered feed RPC fails", async () => {
    stubFetch([], false);

    await expect(fetchThemePage({ sort: "Trending" })).rejects.toThrow(
      "feed_ranked first page failed",
    );

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("/rest/v1/rpc/feed_ranked");
  });

  it("does not silently use legacy reads when filtered feed RPC is unavailable", async () => {
    stubFetch([], false);

    await expect(fetchThemePage({ filters: { mood: "bold" } })).rejects.toThrow(
      "feed_ranked filtered first page failed",
    );

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("/rest/v1/rpc/feed_ranked");
  });

  it("publishTheme clears a stale JWT on 401 and rejects empty publish rows", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) }) as Response),
    );

    await expect(
      publishTheme({
        handle: "",
        name: "Expired",
        recipe: {
          schema: 1,
          name: "Expired",
          hue: 210,
          mood: "safe",
          appearance: "dark",
          seed: 7,
        },
      }),
    ).rejects.toThrow("Supabase publish failed: 401");
    expect(localStorage.getItem("huefy.sb.access_token")).toBeNull();

    localStorage.setItem("huefy.sb.access_token", "fresh-jwt");
    stubFetch([]);
    await expect(
      publishTheme({
        handle: "",
        name: "Empty",
        recipe: {
          schema: 1,
          name: "Empty",
          hue: 210,
          mood: "safe",
          appearance: "dark",
          seed: 7,
        },
      }),
    ).rejects.toThrow("Supabase publish returned no row");
  });

  it("fetchMyLikedThemeIds clears a stale JWT on 401", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) }) as Response),
    );

    await expect(fetchMyLikedThemeIds()).rejects.toThrow("Supabase likes fetch failed: 401");
    expect(localStorage.getItem("huefy.sb.access_token")).toBeNull();
  });

  it("incrementInstall swallows network errors as fire-and-forget", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );

    await expect(incrementInstall("theme-offline")).resolves.toBeUndefined();
  });

  it("rejects malformed non-array JSON payloads from RPC endpoints", async () => {
    stubFetch({ unexpected: true });

    await expect(fetchThemePage({ sort: "Recent", limit: 5 })).rejects.toThrow(
      "Supabase feed_ranked returned invalid payload",
    );
    await expect(fetchThemeById("theme-1")).rejects.toThrow(
      "Supabase theme_detail returned invalid payload",
    );
    await expect(fetchThemesByHandle("author")).rejects.toThrow(
      "Supabase themes_by_handle returned invalid payload",
    );
  });

  it("demo/local mode (!supabaseConfigured) keeps likes local and never calls /api/like", async () => {
    vi.resetModules();
    vi.doMock("../../../src/shared/infra/supabaseConfig", () => ({
      SUPABASE_URL: undefined,
      SUPABASE_ANON_KEY: undefined,
      supabaseConfigured: false,
    }));
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    try {
      const demoFeed = await import("../../../src/shared/infra/supabaseFeed");
      expect(demoFeed.supabaseConfigured).toBe(false);
      await expect(demoFeed.likeTheme("theme-demo")).resolves.toBeUndefined();
      await expect(demoFeed.unlikeTheme("theme-demo")).resolves.toBeUndefined();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock("../../../src/shared/infra/supabaseConfig");
      vi.resetModules();
    }
  });
});
