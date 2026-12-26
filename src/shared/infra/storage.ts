import {
  defaultTheme,
  lockedRolesOf,
  MAX_PIN_COUNT,
  resolveTokenKey,
  tokenKeys,
  type Theme,
  type TokenKey,
} from "@/shared/model/models";
import { LOCALE_OPTIONS, resolveLocale, type Locale } from "@/shared/model/i18n";
import { EXTENSION_DISPLAY_LOCALES } from "@/shared/model/i18n/types";
import { parseLocalePrefixFromPathname } from "@/shared/model/seoMeta";
import { sanitizeTheme } from "@/shared/model/sanitize";
import {
  defaultPreviewPresetId,
  findPreviewPreset,
  resolvePreviewPresetId,
  type PreviewPresetId,
} from "@/shared/model/preview";
import {
  defaultFamousThemeId,
  resolveFamousThemeId,
  type FamousThemeId,
} from "@/shared/model/famousThemes";

export const STORAGE_KEY_PREFIX = "huefy";
export const STORAGE_VERSION = "v1";

const buildStorageKey = (name: string) => `${STORAGE_KEY_PREFIX}:${name}:${STORAGE_VERSION}`;

export const THEME_STORAGE_KEY = buildStorageKey("theme");
export const PINS_STORAGE_KEY = buildStorageKey("pins");
export const LOCALE_STORAGE_KEY = buildStorageKey("locale");
export const PREVIEW_STORAGE_KEY = buildStorageKey("preview");
export const FAMOUS_THEME_STORAGE_KEY = buildStorageKey("famous-theme");
export const STORAGE_MIGRATION_BACKUP_KEY = buildStorageKey("migration-backup");
export const PREVIOUS_DRAFT_KEY = buildStorageKey("previous-draft");

export const ALL_STORAGE_KEYS = [
  THEME_STORAGE_KEY,
  PINS_STORAGE_KEY,
  LOCALE_STORAGE_KEY,
  PREVIEW_STORAGE_KEY,
  FAMOUS_THEME_STORAGE_KEY,
  STORAGE_MIGRATION_BACKUP_KEY,
] as const;

export type PreviewStorageState = {
  presetId: PreviewPresetId;
  fileName: string;
  text: string;
  activeTokenKey: TokenKey;
};

type StorageMigrationBackup = {
  migratedAt: string;
  entries: Record<string, string>;
};

export type StorageArea = "local" | "session";

const isBrowser = () => typeof window !== "undefined";

const resolveStorage = (area: StorageArea): Storage | null =>
  isBrowser() ? ((area === "session" ? window.sessionStorage : window.localStorage) ?? null) : null;

const mutateStorage = (area: StorageArea, run: (storage: Storage) => void): boolean => {
  try {
    const storage = resolveStorage(area);
    if (!storage) return false;
    run(storage);
    return true;
  } catch {
    return false;
  }
};

export const readStorageItem = (key: string, area: StorageArea = "local"): string | null => {
  try {
    return resolveStorage(area)?.getItem(key) ?? null;
  } catch {
    return null;
  }
};

// A mount-time autosave must not bypass a failed migration. Unrelated keys
// remain writable; explicit Retry can re-run migration after space is freed.
type MigrationChanges = Map<string, { raw: string; next: string }>;
const blockedMigrations = new WeakMap<Window, MigrationChanges>();
const isBlocked = (key: string) => isBrowser() && blockedMigrations.get(window)?.has(key);
export const hasPendingStorageMigration = () => isBrowser() && blockedMigrations.has(window);

export const writeStorageItem = (key: string, value: string, area: StorageArea = "local") =>
  !(area === "local" && isBlocked(key)) && mutateStorage(area, (s) => s.setItem(key, value));

export const removeStorageItem = (key: string, area: StorageArea = "local") =>
  mutateStorage(area, (s) => s.removeItem(key));

const safeNavigatorLanguage = (): string | null => {
  try {
    const language = window.navigator?.language;
    if (typeof language !== "string") return null;
    if (!language.trim()) return null;
    return language;
  } catch {
    return null;
  }
};

const resolveBrowserDefaultLocale = (language: string | null): Locale => {
  return resolveLocale(language);
};

const isThemeLikeCandidate = (input: unknown): input is Record<string, unknown> => {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  return "name" in input || "ui" in input || "tokens" in input || "meta" in input;
};

const safeParse = <T>(input: string | null, fallback: T): T => {
  if (!input) return fallback;
  try {
    return JSON.parse(input) as T;
  } catch {
    return fallback;
  }
};

// Keep the v1 theme shape readable by older clients. The source generation
// changes only on replacement; the revision also changes on ordinary edits.
export type StoredTheme = Theme & { revision?: number; sourceRevision?: number };

export const normalizeTheme = (raw: string, fallback: Theme = defaultTheme): StoredTheme => {
  const parsed = safeParse<StoredTheme | null>(raw, null);
  const theme: StoredTheme = sanitizeTheme(parsed, fallback);
  if (
    parsed &&
    Number.isSafeInteger(parsed.revision) &&
    Number.isSafeInteger(parsed.sourceRevision)
  ) {
    theme.revision = parsed.revision;
    theme.sourceRevision = parsed.sourceRevision;
  }
  return theme;
};

const normalizePins = (raw: string | null): Theme[] => {
  const parsed = safeParse<unknown>(raw, []);

  if (!Array.isArray(parsed)) return [];
  const normalized = parsed
    .filter((item) => isThemeLikeCandidate(item))
    .map((item) => sanitizeTheme(item, defaultTheme));
  return normalized.slice(-MAX_PIN_COUNT);
};

const normalizeLocaleValue = (saved: string | null): Locale => {
  if (saved) {
    const normalized = saved.trim().replaceAll("_", "-");
    if (!normalized) return resolveBrowserDefaultLocale(safeNavigatorLanguage());

    if (LOCALE_OPTIONS.some((option) => option.value === normalized)) {
      return normalized as Locale;
    }

    const resolved = resolveLocale(normalized);
    if (resolved !== "en" || normalized.toLowerCase().startsWith("en")) {
      return resolved;
    }
    return resolveBrowserDefaultLocale(safeNavigatorLanguage());
  }
  return resolveBrowserDefaultLocale(safeNavigatorLanguage());
};

const getMigrationFlagTarget = (): { __huefyStorageMigratedV1__?: boolean } | null => {
  if (!isBrowser()) return null;
  return window as typeof window & { __huefyStorageMigratedV1__?: boolean };
};

const ensureStorageMigrated = () => {
  if (!hasPendingStorageMigration()) migrateStorage();
};

export const readStoredTheme = (fallback = defaultTheme): StoredTheme | null => {
  ensureStorageMigrated();
  const raw = readStorageItem(THEME_STORAGE_KEY);
  return raw === null ? null : normalizeTheme(raw, fallback);
};

export const loadTheme = (fallback: Theme): StoredTheme =>
  readStoredTheme(fallback) ?? sanitizeTheme(fallback, fallback);

export const saveTheme = (theme: StoredTheme): boolean => {
  const { revision, sourceRevision } = theme;
  const snapshot = { ...sanitizeTheme(theme, defaultTheme), revision, sourceRevision };
  return writeStorageItem(THEME_STORAGE_KEY, JSON.stringify(snapshot));
};

export const loadPreviousDraft = (): Theme | null => {
  const raw = readStorageItem(PREVIOUS_DRAFT_KEY);
  return raw === null ? null : normalizeTheme(raw);
};

export const savePreviousDraft = (theme: Theme): boolean => {
  if (hasPendingStorageMigration()) return false;
  return writeStorageItem(PREVIOUS_DRAFT_KEY, JSON.stringify(sanitizeTheme(theme, defaultTheme)));
};

// Keep a small projected comparison snapshot, never the imported source text.
const PORTABLE_BASELINE_KEY = "huefy:portable-source-baseline:v1";
const portableId = (id: string) => /^[0-9a-f]{64}$/.test(id);
export const loadPortableSourceBaseline = (id: string): Theme | null => {
  if (!portableId(id)) return null;
  const value = safeParse<{ id?: string; theme?: unknown } | null>(
    readStorageItem(PORTABLE_BASELINE_KEY),
    null,
  );
  if (value?.id !== id || !isThemeLikeCandidate(value.theme)) return null;
  return sanitizeTheme(value.theme, defaultTheme);
};
export const savePortableSourceBaseline = (id: string, theme: Theme): boolean => {
  if (!portableId(id) || hasPendingStorageMigration()) return false;
  const payload = JSON.stringify({ id, theme: sanitizeTheme(theme, defaultTheme) });
  // An unusually large theme label/settings payload must not crowd out the
  // edited palette. The source stays usable in the current session.
  return payload.length <= 8192 && writeStorageItem(PORTABLE_BASELINE_KEY, payload);
};

export const PINS_STORAGE_EVENT_KEY = PINS_STORAGE_KEY;
export const PIN_ITEM_KEY_PREFIX = "huefy.pin.item.v1.";
export const PIN_DELETE_TOMBSTONE_PREFIX = "huefy.pin.del.v1.";

const listLocalStorageKeys = (): string[] => {
  try {
    const storage = resolveStorage("local");
    if (!storage) return [];
    if (typeof storage.key === "function" && typeof storage.length === "number") {
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (typeof key === "string") keys.push(key);
      }
      return keys;
    }
    return Object.keys(storage);
  } catch {
    return [];
  }
};

const readDeletedPinIds = (): Set<string> => {
  const deleted = new Set<string>();
  for (const key of listLocalStorageKeys()) {
    if (key.startsWith(PIN_DELETE_TOMBSTONE_PREFIX)) {
      const id = key.slice(PIN_DELETE_TOMBSTONE_PREFIX.length);
      if (id) deleted.add(id);
    }
  }
  return deleted;
};

let pinIdSequence = 0;

const createStablePinId = (): string => {
  pinIdSequence += 1;
  const ts = Date.now().toString(36).padStart(10, "0");
  const seq = pinIdSequence.toString(36).padStart(4, "0");
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `pin-${ts}-${seq}-${rand}`;
};

const fnv1a32 = (input: string, seed: number): string => {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
};

const canonicalLegacyPinSignature = (theme: Theme): string => {
  const { background, foreground, selection, activeLine } = theme.ui;
  const uiPart = [background, foreground, selection, activeLine].join("|");
  const locks = lockedRolesOf(theme);
  const tokensPart = tokenKeys
    .map((key) => `${key}:${theme.tokens[key].color}:${locks.includes(key) ? "1" : "0"}`)
    .join("|");
  const typo = theme.typography;
  const typoPart = [
    typo.editorFontFamily,
    typo.editorFontSize,
    typo.editorLineHeight,
    typo.editorLigatures ? "1" : "0",
    typo.terminalFontFamily,
    typo.terminalFontSize,
    typo.terminalLineHeight,
  ].join("|");
  return `${theme.name}||${uiPart}||${tokensPart}||${typoPart}||${theme.meta.createdAt}||${theme.meta.updatedAt}`;
};

const legacyPinStableId = (theme: Theme, occurrence = 0): string => {
  const sig = canonicalLegacyPinSignature(theme);
  const h1 = fnv1a32(sig, 0x811c9dc5);
  const h2 = fnv1a32(`${sig.length}:${sig}`, 0x9e3779b9);
  const ts = Math.max(0, Math.floor(theme.meta.createdAt)).toString(36).padStart(10, "0");
  const suffix = occurrence > 0 ? `-d${occurrence}` : "";
  return `pin-${ts}-0000-leg${h1}${h2}${suffix}`;
};

const readLiveAtomicPins = (): Theme[] => {
  const deletedIds = readDeletedPinIds();
  const byId = new Map<string, Theme>();
  const legacyItems: Theme[] = [];
  const legacySigCounts = new Map<string, number>();

  for (const key of listLocalStorageKeys()) {
    if (!key.startsWith(PIN_ITEM_KEY_PREFIX)) continue;
    const pinId = key.slice(PIN_ITEM_KEY_PREFIX.length);
    if (!pinId || deletedIds.has(pinId)) continue;
    const raw = readStorageItem(key);
    const parsed = safeParse<unknown>(raw, null);
    if (!isThemeLikeCandidate(parsed)) continue;
    const sanitized = sanitizeTheme(parsed, defaultTheme);
    sanitized.meta.pinId = pinId;
    byId.set(pinId, sanitized);
  }

  for (const pin of normalizePins(readStorageItem(PINS_STORAGE_KEY))) {
    const pinId = pin.meta.pinId;
    if (pinId) {
      if (deletedIds.has(pinId) || byId.has(pinId)) continue;
      byId.set(pinId, pin);
    } else {
      const sig = canonicalLegacyPinSignature(pin);
      const occurrence = legacySigCounts.get(sig) ?? 0;
      legacySigCounts.set(sig, occurrence + 1);
      const migratedId = legacyPinStableId(pin, occurrence);
      if (deletedIds.has(migratedId) || byId.has(migratedId)) continue;
      legacyItems.push(pin);
    }
  }

  const orderedById = Array.from(byId.values()).sort((a, b) =>
    (a.meta.pinId ?? "").localeCompare(b.meta.pinId ?? ""),
  );

  return [...legacyItems, ...orderedById];
};

/**
 * Migrate any legacy pins without stable IDs into atomic per-ID keys so concurrent
 * multi-tab additions can never drop legacy pins during capacity enforcement.
 */
const migrateLegacyPinsToAtomicKeys = (): void => {
  if (!isBrowser()) return;
  const deletedIds = readDeletedPinIds();
  const rawLegacy = normalizePins(readStorageItem(PINS_STORAGE_KEY));
  let migratedAny = false;
  const legacySigCounts = new Map<string, number>();

  for (const pin of rawLegacy) {
    if (pin.meta.pinId) {
      continue;
    }
    const sig = canonicalLegacyPinSignature(pin);
    const occurrence = legacySigCounts.get(sig) ?? 0;
    legacySigCounts.set(sig, occurrence + 1);
    const stableId = legacyPinStableId(pin, occurrence);
    if (deletedIds.has(stableId)) {
      migratedAny = true;
      continue;
    }
    const migrated: Theme = {
      ...pin,
      meta: { ...pin.meta, pinId: stableId },
    };
    const key = `${PIN_ITEM_KEY_PREFIX}${stableId}`;
    if (!readStorageItem(key)) {
      writeStorageItem(key, JSON.stringify(migrated));
    }
    migratedAny = true;
  }

  if (migratedAny) {
    const refreshed = readLiveAtomicPins().slice(0, MAX_PIN_COUNT);
    writeStorageItem(PINS_STORAGE_KEY, JSON.stringify(refreshed));
  }
};

export const loadPins = (): Theme[] => {
  ensureStorageMigrated();
  return readLiveAtomicPins().slice(0, MAX_PIN_COUNT);
};

/**
 * Append a pin snapshot under its own atomic per-ID key (`huefy.pin.item.v1.<pinId>`)
 * with legacy migration and post-write deterministic capacity tie-breaking so concurrent
 * Studio tabs never exceed `cap`, never drop legacy pins, and never leave hidden pins.
 */
export const appendStoredPin = (
  theme: Theme,
  cap = MAX_PIN_COUNT,
): { ok: boolean; kind: "append" | "limit" | "error"; pins: Theme[]; pinId?: string } => {
  ensureStorageMigrated();
  if (isBlocked(PINS_STORAGE_KEY)) {
    return { ok: false, kind: "error", pins: loadPins().slice(0, cap) };
  }
  migrateLegacyPinsToAtomicKeys();
  const current = readLiveAtomicPins();
  if (current.length >= cap) {
    return { ok: true, kind: "limit", pins: current.slice(0, cap) };
  }
  const pinId = createStablePinId();
  const snapshot = sanitizeTheme(
    {
      ...theme,
      meta: {
        ...theme.meta,
        pinId,
      },
    },
    defaultTheme,
  );

  const itemKey = `${PIN_ITEM_KEY_PREFIX}${pinId}`;
  const itemWritten = writeStorageItem(itemKey, JSON.stringify(snapshot));
  if (!itemWritten) {
    return { ok: false, kind: "error", pins: current.slice(0, cap) };
  }

  // Deterministic post-write capacity enforcement: if a sibling tab raced at capacity,
  // deterministically prune AND tombstone EVERY key past `cap` (regardless of tab write
  // ordering) so delayed sibling mirrors or flushes can NEVER resurrect a hidden overflow pin.
  const allLive = readLiveAtomicPins();
  const accepted = allLive.slice(0, cap);
  if (allLive.length > cap) {
    const overflow = allLive.slice(cap);
    const pruneTs = String(Date.now());
    for (const extraPin of overflow) {
      if (extraPin.meta.pinId) {
        writeStorageItem(`${PIN_DELETE_TOMBSTONE_PREFIX}${extraPin.meta.pinId}`, pruneTs);
        removeStorageItem(`${PIN_ITEM_KEY_PREFIX}${extraPin.meta.pinId}`);
      }
    }
    writeStorageItem(PINS_STORAGE_KEY, JSON.stringify(accepted));
    if (!accepted.some((pin) => pin.meta.pinId === pinId)) {
      writeStorageItem(`${PIN_DELETE_TOMBSTONE_PREFIX}${pinId}`, pruneTs);
      removeStorageItem(itemKey);
      return { ok: true, kind: "limit", pins: accepted };
    }
  }

  const nextPins = accepted.some((pin) => pin.meta.pinId === pinId)
    ? accepted
    : [...current, snapshot].slice(0, cap);
  const mirrorWritten = writeStorageItem(PINS_STORAGE_KEY, JSON.stringify(nextPins));
  return {
    ok: itemWritten && mirrorWritten,
    kind: "append",
    pins: nextPins,
    pinId,
  };
};

// A tab that lost its shared slot keeps updating its own recovery pin.
// Never overwrite a manual pin or resurrect a pin removed in another tab.
export const saveRecoveryPin = (theme: Theme, previousId?: string) => {
  if (previousId && !isBlocked(PINS_STORAGE_KEY)) {
    const key = PIN_ITEM_KEY_PREFIX + previousId;
    if (readStorageItem(key) && !readStorageItem(PIN_DELETE_TOMBSTONE_PREFIX + previousId)) {
      const snapshot = sanitizeTheme(theme, defaultTheme);
      snapshot.meta.pinId = previousId;
      if (!writeStorageItem(key, JSON.stringify(snapshot))) return undefined;
      writeStorageItem(PINS_STORAGE_KEY, JSON.stringify(loadPins()));
      return previousId;
    }
  }
  return appendStoredPin(theme).pinId;
};

/**
 * Remove a single pin transactionally by writing a delete tombstone (`huefy.pin.del.v1.<pinId>`)
 * and removing its per-pin key so sibling-tab pins stay intact and stale flushes never
 * resurrect deleted pins.
 */
export const removeStoredPin = (
  targetPin: Theme,
  fallbackIndex: number,
): { ok: boolean; pins: Theme[]; removed: boolean } => {
  const current = loadPins();
  if (isBlocked(PINS_STORAGE_KEY)) return { ok: false, pins: current, removed: false };
  const targetId = targetPin.meta.pinId;

  if (targetId) {
    const exists = current.some((pin) => pin.meta.pinId === targetId);
    if (!exists) {
      return { ok: true, pins: current, removed: false };
    }
    const tombstoned = writeStorageItem(
      `${PIN_DELETE_TOMBSTONE_PREFIX}${targetId}`,
      String(Date.now()),
    );
    if (!tombstoned) {
      return { ok: false, pins: current, removed: false };
    }
    removeStorageItem(`${PIN_ITEM_KEY_PREFIX}${targetId}`);
    const nextPins = loadPins().filter((pin) => pin.meta.pinId !== targetId);
    const mirrorOk = writeStorageItem(PINS_STORAGE_KEY, JSON.stringify(nextPins));
    return { ok: tombstoned && mirrorOk, pins: nextPins, removed: true };
  }

  let removeIndex = -1;
  if (Number.isInteger(fallbackIndex) && fallbackIndex >= 0 && fallbackIndex < current.length) {
    const candidate = current[fallbackIndex];
    if (
      candidate &&
      !candidate.meta.pinId &&
      candidate.name === targetPin.name &&
      candidate.meta.updatedAt === targetPin.meta.updatedAt
    ) {
      removeIndex = fallbackIndex;
    }
  }
  if (removeIndex < 0) {
    return { ok: true, pins: current, removed: false };
  }
  const nextPins = current.filter((_, idx) => idx !== removeIndex);
  const ok = writeStorageItem(PINS_STORAGE_KEY, JSON.stringify(nextPins));
  return { ok, pins: ok ? nextPins : current, removed: ok };
};

const safeWindowPathname = (): string | null => {
  try {
    const pathname = window.location?.pathname;
    return typeof pathname === "string" && pathname.length > 0 ? pathname : null;
  } catch {
    return null;
  }
};

export const loadLocale = (): Locale => {
  ensureStorageMigrated();
  if (!isBrowser()) return "en";
  const pathname = safeWindowPathname();
  if (pathname) {
    const urlLocale = parseLocalePrefixFromPathname(pathname);
    if (urlLocale) return urlLocale;
  }
  return normalizeLocaleValue(readStorageItem(LOCALE_STORAGE_KEY));
};

/** VS Code owns its display language; never use browser preferences to override the editor. */
export const loadDisplayLocale = (): Locale => {
  const tag =
    typeof document !== "undefined" &&
    document.documentElement?.getAttribute("data-huefy-vscode-locale");
  if (!tag) return loadLocale();
  const normalized = resolveLocale(tag);
  return EXTENSION_DISPLAY_LOCALES.find((locale) => locale === normalized) ?? "en";
};

export const saveLocale = (locale: Locale): boolean => writeStorageItem(LOCALE_STORAGE_KEY, locale);

export const applyDocumentLocale = (locale: Locale): boolean => {
  if (typeof document === "undefined") return false;
  document.documentElement.lang = locale;
  return true;
};

export const loadFamousThemeId = (): FamousThemeId => {
  ensureStorageMigrated();
  return resolveFamousThemeId(readStorageItem(FAMOUS_THEME_STORAGE_KEY) ?? defaultFamousThemeId);
};

export const saveFamousThemeId = (id: FamousThemeId): boolean =>
  writeStorageItem(FAMOUS_THEME_STORAGE_KEY, resolveFamousThemeId(id));

const defaultPreviewStorageState = (): PreviewStorageState => ({
  presetId: defaultPreviewPresetId,
  fileName: findPreviewPreset(defaultPreviewPresetId).fileName,
  text: findPreviewPreset(defaultPreviewPresetId).code,
  activeTokenKey: "keyword",
});

const normalizePreviewState = (raw: string | null): PreviewStorageState => {
  const fallback = defaultPreviewStorageState();
  const parsed = safeParse<unknown>(raw, null);

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fallback;
  const candidate = parsed as Record<string, unknown>;

  const presetInput =
    typeof candidate.presetId === "string" ? candidate.presetId : defaultPreviewPresetId;
  const presetId = resolvePreviewPresetId(presetInput);
  const fallbackText = findPreviewPreset(presetId).code;
  const fallbackFileName = findPreviewPreset(presetId).fileName;
  const fileName =
    typeof candidate.fileName === "string" && candidate.fileName.trim().length > 0
      ? candidate.fileName
      : fallbackFileName;
  const text =
    typeof candidate.text === "string" && candidate.text.trim().length > 0
      ? candidate.text
      : fallbackText;
  const activeTokenKey = resolveTokenKey(
    typeof candidate.activeTokenKey === "string" ? candidate.activeTokenKey : "keyword",
  );

  return {
    presetId,
    fileName,
    text,
    activeTokenKey,
  };
};

const serializePreviewState = (preview: PreviewStorageState): string =>
  JSON.stringify({
    presetId: preview.presetId,
    fileName: preview.fileName,
    text: preview.text,
    activeTokenKey: preview.activeTokenKey,
  } satisfies PreviewStorageState);

export const migrateStorage = (): boolean => {
  const flagTarget = getMigrationFlagTarget();
  if (!isBrowser() || flagTarget?.__huefyStorageMigratedV1__ === true) return false;

  const pending = blockedMigrations.get(window);
  const changes: MigrationChanges = new Map();
  const stage = (key: string, normalize: (raw: string) => string) => {
    const raw = readStorageItem(key);
    if (raw === null) return;
    const next = normalize(raw);
    if (next !== raw) changes.set(key, { raw, next });
  };

  stage(THEME_STORAGE_KEY, (raw) => JSON.stringify(normalizeTheme(raw, defaultTheme)));
  stage(PINS_STORAGE_KEY, (raw) => JSON.stringify(normalizePins(raw)));
  stage(LOCALE_STORAGE_KEY, normalizeLocaleValue);
  stage(FAMOUS_THEME_STORAGE_KEY, resolveFamousThemeId);
  stage(PREVIEW_STORAGE_KEY, (raw) => serializePreviewState(normalizePreviewState(raw)));

  let backupRaw = changes.size || pending ? readStorageItem(STORAGE_MIGRATION_BACKUP_KEY) : null;
  const previous = safeParse<StorageMigrationBackup | null>(backupRaw, null)?.entries;
  // Retry only our own snapshot or a migration completed by another tab.
  // A newer edit must not be replaced by this tab's deferred autosave.
  if (pending) {
    for (const [key, { raw, next }] of pending) {
      const current = readStorageItem(key);
      if (current !== raw && !(current === next && previous?.[key] === raw)) return false;
    }
  }

  // A retry of a partial migration must keep the full backup, not replace
  // it with the remaining subset. Do not include unrelated storage entries.
  const backedUp = [...changes].every(([key, { raw }]) => previous?.[key] === raw);
  if (!backedUp) {
    const entries: Record<string, string> = {};
    if (pending && previous) {
      for (const key of ALL_STORAGE_KEYS) {
        if (key !== STORAGE_MIGRATION_BACKUP_KEY && typeof previous[key] === "string") {
          entries[key] = previous[key];
        }
      }
    }
    for (const [key, { raw }] of changes) entries[key] = raw;
    const backup: StorageMigrationBackup = { migratedAt: new Date().toISOString(), entries };
    backupRaw = JSON.stringify(backup);
    if (!writeStorageItem(STORAGE_MIGRATION_BACKUP_KEY, backupRaw)) {
      blockedMigrations.set(window, changes);
      return false;
    }
  }

  blockedMigrations.delete(window);
  const failed: MigrationChanges = new Map();
  for (const [key, change] of changes) {
    // Read back the backup and guard against sibling writes before each rewrite.
    if (
      readStorageItem(key) !== change.raw ||
      readStorageItem(STORAGE_MIGRATION_BACKUP_KEY) !== backupRaw ||
      !writeStorageItem(key, change.next)
    ) {
      failed.set(key, change);
    }
  }

  if (failed.size) blockedMigrations.set(window, failed);
  else if (flagTarget) flagTarget.__huefyStorageMigratedV1__ = true;
  return changes.size > failed.size;
};

export const loadPreviewState = (): PreviewStorageState => {
  ensureStorageMigrated();
  return normalizePreviewState(readStorageItem(PREVIEW_STORAGE_KEY));
};

export const savePreviewState = (preview: PreviewStorageState): boolean => {
  const presetId = resolvePreviewPresetId(preview.presetId);
  const fallbackText = findPreviewPreset(presetId).code;
  const fallbackFileName = findPreviewPreset(presetId).fileName;
  const fileName = preview.fileName.trim().length > 0 ? preview.fileName : fallbackFileName;
  const text = preview.text.trim().length > 0 ? preview.text : fallbackText;

  const safePreview: PreviewStorageState = {
    presetId,
    fileName,
    text,
    activeTokenKey: resolveTokenKey(preview.activeTokenKey),
  };

  return writeStorageItem(PREVIEW_STORAGE_KEY, serializePreviewState(safePreview));
};
