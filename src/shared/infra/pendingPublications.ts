import { createStore, promisifyRequest } from "idb-keyval";
import { clampRecipe, type ThemeRecipe } from "@/shared/domain/themeRecipe";

const PREFIX = "huefy:publish:v2:";
const journal = createStore("huefy-publications", "pending");
// The RPC can forget a receipt after 48h. Never treat an old request as a new one.
const RETRY_WINDOW = 48 * 60 * 60 * 1000;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Publication = {
  name: string;
  handle?: string;
  recipe: ThemeRecipe;
  parentId?: string | null;
};
export type PublicationRef = { key: string; requestId: string };
export type PendingPublication = PublicationRef & { createdAt: number; data: Publication };
export type PublicationInput = Publication & {
  intent?: Map<string, string>;
  retry?: PendingPublication;
  startNew?: boolean;
  sessionOnly?: boolean;
};

function normalize(input: Publication): Publication {
  return {
    name: input.name,
    handle: input.handle?.trim() || undefined,
    recipe: clampRecipe({ ...input.recipe, name: input.name }),
    parentId: input.parentId ?? null,
  };
}

export function canRetry({ createdAt }: PendingPublication) {
  const age = Date.now() - createdAt;
  return Number.isSafeInteger(createdAt) && age >= 0 && age < RETRY_WINDOW;
}

function parseRecord(raw: string, key: string): PendingPublication {
  const record: PendingPublication = JSON.parse(raw);
  if (
    record.key !== key ||
    typeof record.requestId !== "string" ||
    !UUID.test(record.requestId) ||
    typeof record.data?.name !== "string" ||
    JSON.stringify(normalize(record.data)) !== JSON.stringify(record.data)
  ) {
    throw new Error("Invalid pending publication");
  }
  return record;
}

function storageAreas() {
  const areas: Array<{ name: "localStorage" | "sessionStorage"; storage: Storage }> = [];
  for (const name of ["localStorage", "sessionStorage"] as const) {
    try {
      const storage = window[name];
      if (storage) {
        storage.getItem(PREFIX);
        areas.push({ name, storage });
      }
    } catch {
      // The other area may still work.
    }
  }
  return areas;
}

export function publicationStorage() {
  const key = PREFIX + "probe";
  const value = "x".repeat(64);
  for (const { name, storage } of storageAreas()) {
    try {
      storage.setItem(key, value);
      if (storage.getItem(key) === value) return name === "sessionStorage" ? "session" : "local";
    } catch {
      // Try the other area.
    } finally {
      try {
        storage.removeItem(key);
      } catch {
        // Storage is blocked.
      }
    }
  }
  return "none";
}

export function pendingPublications(): PendingPublication[] {
  const pending: PendingPublication[] = [];
  for (const { storage } of storageAreas()) {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      try {
        pending.push(parseRecord(storage.getItem(key) ?? "", key));
      } catch {
        // Leave corrupt records untouched. They must never be replayed.
      }
    }
  }
  return pending.sort((a, b) => b.createdAt - a.createdAt);
}

// v1 only stored an opaque ID: neither its age nor the original palette can
// be verified. Ask before creating a new publication, then retire v1 keys once
// the user explicitly starts a fresh one so later publishes are not blocked.
function hasUndatedRequest(area: Storage) {
  for (let i = 0; i < area.length; i++) {
    if (area.key(i)?.startsWith("huefy:publish:v1:")) return true;
  }
  return false;
}

function retireUndatedRequests(areas: Storage[]) {
  for (const area of areas) {
    try {
      const keys: string[] = [];
      for (let i = 0; i < area.length; i++) {
        const key = area.key(i);
        if (key?.startsWith("huefy:publish:v1:")) keys.push(key);
      }
      for (const key of keys) area.removeItem(key);
    } catch {
      // Best-effort cleanup after an explicit new publication is already reserved.
    }
  }
}

// A full snapshot already determines every color. Selection and deck state
// can change on reload; only ignore them for lookup, never rewrite the POST.
function intentKey(data: Publication) {
  const { recipe } = data;
  if (Object.keys(recipe.overrides ?? {}).length !== 14) return JSON.stringify(data);
  return JSON.stringify({
    ...data,
    recipe: { ...recipe, hue: undefined, mood: undefined, seed: undefined },
  });
}

// A Web Lock serializes the recovery list but does not refresh another tab's
// localStorage cache in WebKit. Read and reserve the ID in one transaction.
async function changePublication(
  key: string,
  change: (record: PendingPublication | null) => PendingPublication | null,
) {
  return journal("readwrite", async (store) => {
    const raw = await promisifyRequest(store.get(key));
    const current = raw === undefined ? null : parseRecord(raw, key);
    const next = change(current);
    if (next !== current) {
      if (next) store.put(JSON.stringify(next), key);
      else store.delete(key);
      await promisifyRequest(store.transaction);
    }
    return next;
  });
}

export async function beginPublication(
  input: PublicationInput,
): Promise<PendingPublication | null> {
  const data = normalize(input.retry?.data ?? input);
  const identity = intentKey(data);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
  const key = PREFIX + btoa(String.fromCharCode(...new Uint8Array(hash)));
  const fromForm = input.retry ? JSON.stringify(input.retry) : input.intent?.get(key);
  if (fromForm) {
    const previous = parseRecord(fromForm, key);
    if (intentKey(previous.data) !== identity) throw new Error("Mismatched publication");
    if (canRetry(previous)) return previous;
    if (!input.startNew) return null;
  }

  return navigator.locks.request(key, async () => {
    const areas = storageAreas().map((area) => area.storage);
    const cached = areas.map((area) => area.getItem(key)).find((value) => value !== null);
    const local = cached == null ? null : parseRecord(cached, key);

    let superseded = false;
    const reserve = (committed: PendingPublication | null) => {
      const saved = committed ?? local;
      if (saved) {
        if (intentKey(saved.data) !== identity) throw new Error("Mismatched publication");
        if (canRetry(saved)) {
          // The form expired while another tab created a newer attempt.
          superseded = Boolean(fromForm);
          return saved;
        }
      }
      if (!input.startNew && (saved || areas.some(hasUndatedRequest))) return committed;
      const record = { key, requestId: crypto.randomUUID(), createdAt: Date.now(), data };
      const serialized = JSON.stringify(record);
      // The synchronous list also links a restored delete key to its pending request.
      // Never downgrade a form that promised cross-tab recovery to session storage.
      const storage = input.sessionOnly ? window.sessionStorage : window.localStorage;
      storage.setItem(key, serialized);
      if (storage.getItem(key) !== serialized) throw new Error("Publication not saved");
      return record;
    };

    const record = input.sessionOnly ? reserve(null) : await changePublication(key, reserve);
    if (superseded || !record || !canRetry(record)) return null;
    if (input.startNew) retireUndatedRequests(areas);
    input.intent?.set(key, JSON.stringify(record));
    return record;
  });
}

export async function finishPublication(ref?: PublicationRef) {
  if (typeof ref?.key !== "string" || !ref.key.startsWith(PREFIX)) return;
  try {
    await navigator.locks.request(ref.key, async () => {
      const matches = (raw: string | null) =>
        raw && parseRecord(raw, ref.key).requestId === ref.requestId;
      for (const { storage } of storageAreas()) {
        if (matches(storage.getItem(ref.key))) storage.removeItem(ref.key);
      }
      await changePublication(ref.key, (saved) =>
        saved?.requestId === ref.requestId ? null : saved,
      );
    });
  } catch {
    // A confirmed publish must not look failed if cleanup becomes unavailable.
  }
}
