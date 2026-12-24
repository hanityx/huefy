import { UUID, pendingPublications, type PublicationRef } from "./pendingPublications";

const PREFIX = "huefy:delete-token:v2:";
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const legacyKey = {
  localStorage: "huefy:delete-tokens:v1",
  sessionStorage: "huefy:delete-tokens:session:v1",
};
type Area = keyof typeof legacyKey;
type Entry = { token: string; pending?: PublicationRef };
const memory = new Map<string, Entry>();

function normalize(id = "") {
  const trimmed = id.trim();
  return UUID.test(trimmed) ? trimmed.toLowerCase() : trimmed;
}

function legacyEntries(area: Area): unknown[] {
  const items: unknown = JSON.parse(window[area].getItem(legacyKey[area]) ?? "[]");
  return Array.isArray(items) ? items : [];
}

function matches(item: unknown, id: string): item is Entry {
  return (
    !!item &&
    typeof item === "object" &&
    "id" in item &&
    typeof item.id === "string" &&
    normalize(item.id) === id &&
    "token" in item &&
    typeof item.token === "string" &&
    TOKEN.test(item.token.trim())
  );
}

function read(area: Area, id: string): Entry | null {
  try {
    const raw = window[area].getItem(PREFIX + id);
    if (raw) {
      const entry: Entry = JSON.parse(raw);
      if (typeof entry?.token === "string" && TOKEN.test(entry.token)) return entry;
    }
  } catch {
    // Still check for a valid legacy entry.
  }
  try {
    const entry = legacyEntries(area).find((item): item is Entry => matches(item, id));
    if (entry) return { token: entry.token.trim() };
  } catch {
    // Blocked or malformed. Do not rewrite the array.
  }
  return null;
}

// Each new right has its own key: two tabs never rewrite each other's array.
// An accepted setItem is not enough (e.g. a silent quota failure).
function write(area: Area, id: string, entry: Entry) {
  try {
    const storage = window[area];
    const key = PREFIX + id;
    const existing = storage.getItem(key);
    if (existing !== null && !TOKEN.test(JSON.parse(existing)?.token)) return false;
    const value = JSON.stringify(entry);
    storage.setItem(key, value);
    return storage.getItem(key) === value;
  } catch {
    return false;
  }
}

// Best-effort rollback bridge: mirror into v1 arrays for one release so a web
// rollback still sees delete buttons, without ever overwriting corrupt v1 data.
function mirrorLegacyV1(area: Area, id: string, token: string) {
  try {
    const storage = window[area];
    const key = legacyKey[area];
    const raw = storage.getItem(key);
    let entries: unknown[] = [];
    if (raw !== null) {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      entries = parsed;
    }
    const next = [...entries.filter((item) => !matches(item, id)), { id, token }];
    storage.setItem(key, JSON.stringify(next));
  } catch {
    // Keep corrupt or full v1 storage untouched; v2 remains authoritative.
  }
}

export function saveAnonDeleteToken(themeId: string, token: string, pending?: PublicationRef) {
  const id = normalize(themeId);
  if (!id || !TOKEN.test(token)) return null;
  const persisted = write("localStorage", id, { token });
  if (persisted) mirrorLegacyV1("localStorage", id, token);
  const entry: Entry = { token };
  if (!persisted && pending) entry.pending = { key: pending.key, requestId: pending.requestId };
  memory.set(id, entry);
  const mirrored = write("sessionStorage", id, entry);
  if (mirrored) mirrorLegacyV1("sessionStorage", id, token);
  return persisted ? "local" : mirrored ? "session" : "memory";
}

export function getAnonDeleteAccess(themeId?: string | null) {
  const id = normalize(themeId ?? "");
  if (!id) return null;
  const local = read("localStorage", id);
  if (local) return { ...local, storage: "local" };
  const session = read("sessionStorage", id);
  if (session) return { ...session, storage: "session" };
  const entry = memory.get(id);
  return entry ? { ...entry, storage: "memory" } : null;
}

export const getAnonDeleteToken = (id?: string | null) => getAnonDeleteAccess(id)?.token ?? null;
export const hasAnonDeleteToken = (id?: string | null) => getAnonDeleteToken(id) !== null;

export function removeAnonDeleteToken(themeId: string) {
  const id = normalize(themeId);
  memory.delete(id);
  for (const area of ["sessionStorage", "localStorage"] as const) {
    try {
      const storage = window[area];
      storage.removeItem(PREFIX + id);
      const entries = legacyEntries(area);
      const remaining = entries.filter((item) => !matches(item, id));
      if (remaining.length !== entries.length) {
        if (remaining.length) storage.setItem(legacyKey[area], JSON.stringify(remaining));
        else storage.removeItem(legacyKey[area]);
      }
    } catch {
      // The server already confirmed deletion.
    }
  }
}

export function parseDeleteBackup(text: string, id: string, origin: string): Entry | null {
  try {
    const data = JSON.parse(text);
    if (
      data.version === 1 &&
      data.origin === origin &&
      UUID.test(id) &&
      data.id === id &&
      typeof data.token === "string" &&
      TOKEN.test(data.token)
    ) {
      const pending =
        data.requestId && pendingPublications().find((item) => item.requestId === data.requestId);
      return { token: data.token, pending };
    }
  } catch {
    // Not a Huefy backup.
  }
  return null;
}

export const resetAnonDeleteTokenSessionForTests = () => memory.clear();
