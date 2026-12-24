import { publicationStorage } from "../../../src/shared/infra/pendingPublications";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  parseDeleteBackup,
  getAnonDeleteToken,
  hasAnonDeleteToken,
  getAnonDeleteAccess,
  removeAnonDeleteToken,
  resetAnonDeleteTokenSessionForTests,
  saveAnonDeleteToken,
} from "../../../src/shared/infra/anonDeleteTokens";

const validToken = (seed: number) =>
  `Tok_${String(seed).padStart(4, "0")}_${"a".repeat(34)}`.slice(0, 43);

const STORAGE_KEY = "huefy:delete-tokens:v1";
const SESSION_KEY = "huefy:delete-tokens:session:v1";

const makeStorage = () => {
  const store = new Map<string, string>();
  let failWrites: Error | null = null;
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (failWrites) throw failWrites;
      store.set(key, value);
    },
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
    failWritesWith: (error: Error | null) => {
      failWrites = error;
    },
    raw: (key: string) => store.get(key) ?? null,
  };
};

const quotaError = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");

describe("anonDeleteTokens localStorage store", () => {
  const storage = makeStorage();

  beforeEach(() => {
    storage.clear();
    storage.failWritesWith(null);
    resetAnonDeleteTokenSessionForTests();
    vi.stubGlobal("window", { localStorage: storage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("saves, reads, checks, and removes valid 43-char base64url tokens", () => {
    const token = validToken(1);
    expect(saveAnonDeleteToken("theme-1", token)).toBe("local");

    expect(hasAnonDeleteToken("theme-1")).toBe(true);
    expect(getAnonDeleteToken("theme-1")).toBe(token);
    expect(getAnonDeleteAccess("theme-1")?.storage).toBe("local");

    removeAnonDeleteToken("theme-1");
    expect(hasAnonDeleteToken("theme-1")).toBe(false);
    expect(getAnonDeleteToken("theme-1")).toBeNull();
    expect(storage.raw(STORAGE_KEY)).toBeNull();
  });

  it("rejects malformed tokens without touching storage", () => {
    expect(saveAnonDeleteToken("bad", "too-short")).toBeNull();
    expect(hasAnonDeleteToken("bad")).toBe(false);
    expect(storage.raw(STORAGE_KEY)).toBeNull();
  });

  it("keeps each of 501 rights after a new session, including the first", () => {
    for (let i = 1; i <= 501; i++) saveAnonDeleteToken(`theme-${i}`, validToken(i));
    resetAnonDeleteTokenSessionForTests();
    for (let i = 1; i <= 501; i++) expect(getAnonDeleteToken(`theme-${i}`)).toBe(validToken(i));
  });

  it("mirrors saved tokens into v1 arrays for rollback compatibility and removes both copies", () => {
    const token = validToken(9);
    expect(saveAnonDeleteToken("theme-rollback", token)).toBe("local");
    // Simulate a rolled-back 0.1.1 client that only reads huefy:delete-tokens:v1.
    storage.removeItem("huefy:delete-token:v2:theme-rollback");
    resetAnonDeleteTokenSessionForTests();
    expect(JSON.parse(storage.raw(STORAGE_KEY) ?? "[]")).toEqual([{ id: "theme-rollback", token }]);
    expect(getAnonDeleteToken("theme-rollback")).toBe(token);
    removeAnonDeleteToken("theme-rollback");
    expect(storage.raw(STORAGE_KEY)).toBeNull();
  });

  it("never overwrites corrupt v1 data or unrelated entries from old tabs", () => {
    storage.setItem(STORAGE_KEY, "[corrupt");
    saveAnonDeleteToken("theme-a", validToken(1));
    expect(storage.raw(STORAGE_KEY)).toBe("[corrupt");
    storage.setItem(STORAGE_KEY, JSON.stringify([{ id: "legacy", token: validToken(2) }]));
    resetAnonDeleteTokenSessionForTests();
    expect(getAnonDeleteToken("theme-a")).toBe(validToken(1));
    expect(getAnonDeleteToken("legacy")).toBe(validToken(2));
    removeAnonDeleteToken("legacy");
    expect(getAnonDeleteToken("legacy")).toBeNull();
    expect(getAnonDeleteToken("theme-a")).toBe(validToken(1));
  });

  it("does not overwrite damaged per-theme data", () => {
    const key = "huefy:delete-token:v2:damaged";
    storage.setItem(key, "[corrupt");
    expect(saveAnonDeleteToken("damaged", validToken(8))).toBe("memory");
    expect(storage.raw(key)).toBe("[corrupt");
    expect(getAnonDeleteToken("damaged")).toBe(validToken(8));
  });

  it("does not claim persistence when writes silently disappear", () => {
    vi.stubGlobal("window", { localStorage: { ...storage, setItem: () => {} } });
    expect(saveAnonDeleteToken("silent", validToken(7))).toBe("memory");
    expect(getAnonDeleteToken("silent")).toBe(validToken(7));
  });

  it("keeps previously published rights on quota failure, falling back to the current tab", () => {
    const session = makeStorage();
    vi.stubGlobal("window", { localStorage: storage, sessionStorage: session });
    saveAnonDeleteToken("old", validToken(2));
    storage.failWritesWith(quotaError());
    expect(saveAnonDeleteToken("recent", validToken(3))).toBe("session");
    resetAnonDeleteTokenSessionForTests();
    expect(getAnonDeleteAccess("recent")).toMatchObject({
      token: validToken(3),
      storage: "session",
    });
    session.clear();
    expect(getAnonDeleteToken("old")).toBe(validToken(2));
    expect(getAnonDeleteToken("recent")).toBeNull();
  });

  it("retains a mirror when local storage becomes unreadable and removes all copies", () => {
    const session = makeStorage();
    vi.stubGlobal("window", { localStorage: storage, sessionStorage: session });
    const id = "4F7F15D4-52D8-4E62-8F38-FB6F16D38A21";
    saveAnonDeleteToken(id, validToken(5));
    resetAnonDeleteTokenSessionForTests();
    vi.stubGlobal("window", { sessionStorage: session });
    expect(getAnonDeleteToken(id.toLowerCase())).toBe(validToken(5));
    vi.stubGlobal("window", { localStorage: storage, sessionStorage: session });
    removeAnonDeleteToken(id.toLowerCase());
    expect(getAnonDeleteToken(id)).toBeNull();
  });

  it("preserves unrelated v1 entries including malformed items on deletion", () => {
    const session = makeStorage();
    vi.stubGlobal("window", { sessionStorage: session });
    const stale = { id: "legacy", token: validToken(4) };
    const others = [null, "malformed", { id: "old", token: validToken(6) }];
    session.setItem(SESSION_KEY, JSON.stringify([stale, ...others]));
    expect(getAnonDeleteToken("legacy")).toBe(validToken(4));
    removeAnonDeleteToken("legacy");
    expect(session.getItem(SESSION_KEY)).toBe(JSON.stringify(others));
  });

  it("can still delete until reload when browser storage is blocked", () => {
    vi.stubGlobal("window", {
      get localStorage() {
        throw quotaError();
      },
      get sessionStorage() {
        throw quotaError();
      },
    });
    expect(saveAnonDeleteToken("blocked", validToken(3))).toBe("memory");
    expect(getAnonDeleteToken("blocked")).toBe(validToken(3));
    resetAnonDeleteTokenSessionForTests();
    expect(getAnonDeleteToken("blocked")).toBeNull();
  });

  it("accepts backups only for this origin, version and theme", () => {
    const id = "4f7f15d4-52d8-4e62-8f38-fb6f16d38a21";
    const origin = "https://example.test";
    const backup = { version: 1, origin, id, token: validToken(5) };
    expect(parseDeleteBackup(JSON.stringify(backup), id, origin)?.token).toBe(backup.token);
    for (const invalid of [
      { version: 2 },
      { origin: "https://other.test" },
      { id: "another" },
      { token: "invalid" },
    ]) {
      expect(parseDeleteBackup(JSON.stringify({ ...backup, ...invalid }), id, origin)).toBeNull();
    }
    expect(parseDeleteBackup("{", id, origin)).toBeNull();
  });

  it("distinguishes session-only from blocked storage", () => {
    expect(publicationStorage()).toBe("local");
    storage.failWritesWith(quotaError());
    vi.stubGlobal("window", { localStorage: storage, sessionStorage: makeStorage() });
    expect(publicationStorage()).toBe("session");
    vi.stubGlobal("window", { localStorage: storage });
    expect(publicationStorage()).toBe("none");
    expect(storage.raw("huefy:publish:v2:probe")).toBeNull();
  });
});
