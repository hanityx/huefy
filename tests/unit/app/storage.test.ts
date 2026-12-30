import { afterEach, describe, expect, it } from "vitest";
import {
  cloneTheme,
  defaultTheme,
  lockedRolesOf,
  MAX_PIN_COUNT,
  withLockedRoles,
  withPaletteBase,
} from "../../../src/shared/model/models";
import { defaultFamousThemeId } from "../../../src/shared/model/famousThemes";
import { defaultPreviewPresetId, findPreviewPreset } from "../../../src/shared/model/preview";
import {
  ALL_STORAGE_KEYS,
  appendStoredPin,
  removeStoredPin,
  FAMOUS_THEME_STORAGE_KEY,
  LOCALE_STORAGE_KEY,
  migrateStorage,
  loadFamousThemeId,
  loadLocale,
  loadPins,
  loadPreviousDraft,
  loadPreviewState,
  loadTheme,
  PINS_STORAGE_KEY,
  PREVIOUS_DRAFT_KEY,
  PREVIEW_STORAGE_KEY,
  saveFamousThemeId,
  saveLocale,
  savePreviousDraft,
  savePreviewState,
  STORAGE_KEY_PREFIX,
  STORAGE_MIGRATION_BACKUP_KEY,
  STORAGE_VERSION,
  saveTheme,
  THEME_STORAGE_KEY,
} from "../../../src/shared/infra/storage";

type StorageMap = Map<string, string>;

type MockWindow = {
  localStorage: {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
  };
  navigator: {
    language?: string;
  };
};

const setupWindow = (
  language = "en-US",
  localStorageOverrides?: Partial<MockWindow["localStorage"]>,
  navigatorOverrides?: Partial<MockWindow["navigator"]>,
) => {
  const store: StorageMap = new Map();
  const mockWindow: MockWindow = {
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
      ...localStorageOverrides,
    },
    navigator: {
      language,
      ...navigatorOverrides,
    },
  };

  const target = globalThis as typeof globalThis & { window?: MockWindow };
  target.window = mockWindow;

  return { store, target };
};

afterEach(() => {
  const target = globalThis as typeof globalThis & { window?: MockWindow };
  delete target.window;
});

describe("storage infra", () => {
  it("keeps storage keys in one versioned namespace", () => {
    expect(STORAGE_KEY_PREFIX).toBe("huefy");
    expect(STORAGE_VERSION).toBe("v1");
    expect(new Set(ALL_STORAGE_KEYS).size).toBe(ALL_STORAGE_KEYS.length);
    expect(ALL_STORAGE_KEYS).toEqual([
      THEME_STORAGE_KEY,
      PINS_STORAGE_KEY,
      LOCALE_STORAGE_KEY,
      PREVIEW_STORAGE_KEY,
      FAMOUS_THEME_STORAGE_KEY,
      STORAGE_MIGRATION_BACKUP_KEY,
    ]);
    expect(ALL_STORAGE_KEYS.every((key) => key.startsWith(`${STORAGE_KEY_PREFIX}:`))).toBe(true);
    expect(ALL_STORAGE_KEYS.every((key) => key.endsWith(`:${STORAGE_VERSION}`))).toBe(true);
  });

  it("uses safe fallbacks when window is unavailable", () => {
    const loadedTheme = loadTheme(defaultTheme);
    expect(loadedTheme.name).toBe(defaultTheme.name);
    expect(loadedTheme.ui).toEqual(defaultTheme.ui);
    for (const key of Object.keys(defaultTheme.tokens) as Array<keyof typeof defaultTheme.tokens>) {
      expect(loadedTheme.tokens[key]).toEqual({ color: defaultTheme.tokens[key].color });
    }
    expect(lockedRolesOf(loadedTheme)).toEqual([]);
    expect(loadedTheme).not.toBe(defaultTheme);

    expect(loadPins()).toEqual([]);
    expect(loadPreviousDraft()).toBeNull();
    expect(loadLocale()).toBe("en");
    expect(loadFamousThemeId()).toBe(defaultFamousThemeId);
    expect(loadPreviewState()).toEqual({
      presetId: defaultPreviewPresetId,
      fileName: findPreviewPreset(defaultPreviewPresetId).fileName,
      text: findPreviewPreset(defaultPreviewPresetId).code,
      activeTokenKey: "keyword",
    });

    expect(saveTheme(defaultTheme)).toBe(false);
    expect(savePreviousDraft(defaultTheme)).toBe(false);
    expect(appendStoredPin(defaultTheme).ok).toBe(false);
    expect(saveLocale("en")).toBe(false);
    expect(saveFamousThemeId(defaultFamousThemeId)).toBe(false);
    expect(
      savePreviewState({
        presetId: "ts",
        fileName: "types.ts",
        text: "const status = 'preview';",
        activeTokenKey: "string",
      }),
    ).toBe(false);
  });

  it("loads locale from browser preference and saved value", () => {
    const { store } = setupWindow("ko-KR");

    expect(loadLocale()).toBe("ko");

    store.set(LOCALE_STORAGE_KEY, "en");
    expect(loadLocale()).toBe("en");
  });

  it("defaults developer-heavy browser regions to their supported locales", () => {
    const { store } = setupWindow("ja-JP");

    expect(loadLocale()).toBe("ja");
    store.set(LOCALE_STORAGE_KEY, "ja-JP");
    expect(loadLocale()).toBe("ja");

    delete (globalThis as typeof globalThis & { window?: MockWindow }).window;
    setupWindow("zh-CN");
    expect(loadLocale()).toBe("zh-CN");

    delete (globalThis as typeof globalThis & { window?: MockWindow }).window;
    setupWindow("es-MX");
    expect(loadLocale()).toBe("es");

    delete (globalThis as typeof globalThis & { window?: MockWindow }).window;
    setupWindow("pt-BR");
    expect(loadLocale()).toBe("pt-BR");

    delete (globalThis as typeof globalThis & { window?: MockWindow }).window;
    setupWindow("it-IT");
    expect(loadLocale()).toBe("en");
  });

  it("saves and loads sanitized theme", () => {
    setupWindow();

    const theme = cloneTheme(defaultTheme);
    theme.ui.background = "#123456";
    theme.typography.editorFontFamily = "Fira Code";
    theme.typography.editorFontSize = 18;
    expect(saveTheme(theme)).toBe(true);

    const loaded = loadTheme(defaultTheme);
    expect(loaded.ui.background).toBe("#123456");
    expect(loaded.typography.editorFontFamily).toBe("Fira Code");
    expect(loaded.typography.editorFontSize).toBe(18);
  });

  it("saves and loads pins array", () => {
    setupWindow();

    const pin = cloneTheme(defaultTheme);
    pin.name = "Pinned";
    expect(appendStoredPin(pin).ok).toBe(true);

    const loaded = loadPins();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].name).toBe("Pinned");
  });

  it("persists locale explicitly", () => {
    const { store } = setupWindow("en-US");

    expect(saveLocale("ko")).toBe(true);
    expect(store.get(LOCALE_STORAGE_KEY)).toBe("ko");
  });

  it("saves and loads selected famous theme id", () => {
    const { store } = setupWindow();

    expect(saveFamousThemeId("nord")).toBe(true);
    expect(store.get(FAMOUS_THEME_STORAGE_KEY)).toBe("nord");
    expect(loadFamousThemeId()).toBe("nord");
  });

  it("saves and loads preview state", () => {
    setupWindow();

    expect(
      savePreviewState({
        presetId: "python",
        fileName: "theme_preview.py",
        text: "print('preview')",
        activeTokenKey: "function",
      }),
    ).toBe(true);

    expect(loadPreviewState()).toEqual({
      presetId: "python",
      fileName: "theme_preview.py",
      text: "print('preview')",
      activeTokenKey: "function",
    });
  });

  it("sanitizes malformed preview state", () => {
    const { store } = setupWindow();
    store.set(
      PREVIEW_STORAGE_KEY,
      JSON.stringify({
        presetId: "unknown",
        text: "   ",
        activeTokenKey: "not-token",
      }),
    );

    expect(loadPreviewState()).toEqual({
      presetId: defaultPreviewPresetId,
      fileName: findPreviewPreset(defaultPreviewPresetId).fileName,
      text: findPreviewPreset(defaultPreviewPresetId).code,
      activeTokenKey: "keyword",
    });
  });

  it("falls back to defaults for malformed famous theme id", () => {
    const { store } = setupWindow();
    store.set(FAMOUS_THEME_STORAGE_KEY, "unknown-theme");

    expect(loadFamousThemeId()).toBe(defaultFamousThemeId);
  });

  it("falls back safely when stored theme JSON is malformed", () => {
    const { store } = setupWindow();
    store.set(THEME_STORAGE_KEY, "{bad-json");

    const loaded = loadTheme(defaultTheme);
    expect(loaded.name).toBe(defaultTheme.name);
    expect(loaded.ui).toEqual(defaultTheme.ui);
    expect(loaded.typography).toEqual(defaultTheme.typography);
  });

  it("returns empty pins for malformed or non-array data", () => {
    const { store } = setupWindow();
    store.set(PINS_STORAGE_KEY, "{bad-json");
    expect(loadPins()).toEqual([]);

    store.set(PINS_STORAGE_KEY, JSON.stringify({ not: "array" }));
    expect(loadPins()).toEqual([]);
  });

  it("skips invalid entries inside stored pins array", () => {
    const { store } = setupWindow();
    store.set(
      PINS_STORAGE_KEY,
      JSON.stringify([
        null,
        123,
        "bad",
        [],
        {},
        { random: "object" },
        { name: "Valid Pin", ui: defaultTheme.ui, tokens: defaultTheme.tokens },
      ]),
    );

    const loaded = loadPins();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].name).toBe("Valid Pin");
  });

  it("loads only the latest max pin entries", () => {
    const { store } = setupWindow();
    const entries = Array.from({ length: MAX_PIN_COUNT + 2 }, (_value, index) => {
      const pin = cloneTheme(defaultTheme);
      pin.name = `Pin ${index}`;
      return pin;
    });

    store.set(PINS_STORAGE_KEY, JSON.stringify(entries));
    const loaded = loadPins();

    expect(loaded).toHaveLength(MAX_PIN_COUNT);
    expect(loaded[0].name).toBe("Pin 2");
    expect(loaded[MAX_PIN_COUNT - 1].name).toBe(`Pin ${MAX_PIN_COUNT + 1}`);
  });

  it("keeps latest valid pins even when trailing entries are invalid", () => {
    const { store } = setupWindow();
    const validEntries = Array.from({ length: MAX_PIN_COUNT }, (_value, index) => {
      const pin = cloneTheme(defaultTheme);
      pin.name = `Valid ${index}`;
      return pin;
    });

    const trailingInvalid = [{ random: "no-theme-shape" }, null, "bad"];
    store.set(PINS_STORAGE_KEY, JSON.stringify([...validEntries, ...trailingInvalid]));

    const loaded = loadPins();
    expect(loaded).toHaveLength(MAX_PIN_COUNT);
    expect(loaded[0].name).toBe("Valid 0");
    expect(loaded[MAX_PIN_COUNT - 1].name).toBe(`Valid ${MAX_PIN_COUNT - 1}`);
  });

  it("caps stored pins at the max pin count", () => {
    const { store } = setupWindow();
    for (let index = 0; index < MAX_PIN_COUNT; index += 1) {
      const pin = cloneTheme(defaultTheme);
      pin.name = `Saved Pin ${index}`;
      expect(appendStoredPin(pin).kind).toBe("append");
    }

    const overflow = cloneTheme(defaultTheme);
    overflow.name = `Saved Pin ${MAX_PIN_COUNT}`;
    expect(appendStoredPin(overflow).kind).toBe("limit");

    const raw = store.get(PINS_STORAGE_KEY);
    const saved = JSON.parse(raw ?? "[]") as Array<{ name?: string }>;

    expect(saved).toHaveLength(MAX_PIN_COUNT);
    expect(saved[0].name).toBe("Saved Pin 0");
    expect(saved[MAX_PIN_COUNT - 1].name).toBe(`Saved Pin ${MAX_PIN_COUNT - 1}`);
  });

  it("falls back safely when localStorage read throws", () => {
    setupWindow("ko-KR", {
      getItem: () => {
        throw new Error("blocked");
      },
    });

    const loadedTheme = loadTheme(defaultTheme);
    expect(loadedTheme.ui).toEqual(defaultTheme.ui);
    expect(loadPins()).toEqual([]);
    expect(loadLocale()).toBe("ko");
  });

  it("does not throw when localStorage write throws", () => {
    setupWindow("en-US", {
      setItem: () => {
        throw new Error("quota exceeded");
      },
    });

    expect(saveTheme(defaultTheme)).toBe(false);
    expect(savePreviousDraft(defaultTheme)).toBe(false);
    expect(appendStoredPin(defaultTheme).ok).toBe(false);
    expect(saveLocale("ko")).toBe(false);
  });

  it("falls back to english when navigator language is unavailable", () => {
    setupWindow("en-US", undefined, { language: undefined });
    expect(loadLocale()).toBe("en");
  });

  it("falls back to english when navigator language is blank", () => {
    setupWindow("en-US", undefined, { language: "   " });
    expect(loadLocale()).toBe("en");
  });

  it("migrates malformed persisted values into canonical storage and backs up originals", () => {
    const { store } = setupWindow("ko-KR");
    store.set(THEME_STORAGE_KEY, "{bad-json");
    store.set(PINS_STORAGE_KEY, JSON.stringify({ not: "array" }));
    store.set(LOCALE_STORAGE_KEY, "xx-YY");
    store.set(FAMOUS_THEME_STORAGE_KEY, "unknown-famous");
    store.set(
      PREVIEW_STORAGE_KEY,
      JSON.stringify({
        presetId: "unknown",
        fileName: "",
        text: "   ",
        activeTokenKey: "nope",
      }),
    );

    expect(migrateStorage()).toBe(true);

    const migratedTheme = loadTheme(defaultTheme);
    expect(migratedTheme.name).toBe(defaultTheme.name);
    expect(migratedTheme.ui).toEqual(defaultTheme.ui);
    expect(migratedTheme.typography).toEqual(defaultTheme.typography);
    expect(loadPins()).toEqual([]);
    expect(loadLocale()).toBe("ko");
    expect(loadFamousThemeId()).toBe(defaultFamousThemeId);
    expect(loadPreviewState()).toEqual({
      presetId: defaultPreviewPresetId,
      fileName: findPreviewPreset(defaultPreviewPresetId).fileName,
      text: findPreviewPreset(defaultPreviewPresetId).code,
      activeTokenKey: "keyword",
    });

    const backup = JSON.parse(store.get(STORAGE_MIGRATION_BACKUP_KEY) ?? "{}") as {
      entries?: Record<string, string>;
    };
    expect(backup.entries).toMatchObject({
      [THEME_STORAGE_KEY]: "{bad-json",
      [PINS_STORAGE_KEY]: JSON.stringify({ not: "array" }),
      [LOCALE_STORAGE_KEY]: "xx-YY",
      [FAMOUS_THEME_STORAGE_KEY]: "unknown-famous",
    });

    expect(migrateStorage()).toBe(false);
  });
  it("defers migration and protects originals from autosave until the backup fits", () => {
    let blocked = true;
    const { store } = setupWindow("en-US", {
      setItem: (key, value) => {
        if (blocked && key === STORAGE_MIGRATION_BACKUP_KEY) throw new Error("quota");
        store.set(key, value);
      },
    });
    const rawTheme = JSON.stringify({ name: "Sunrise", legacy: "original" });
    const rawPins = JSON.stringify([{ name: "First", legacy: "original" }]);
    store.set(THEME_STORAGE_KEY, rawTheme);
    store.set(PINS_STORAGE_KEY, rawPins);

    expect(migrateStorage()).toBe(false);
    expect(loadTheme(defaultTheme).name).toBe("Sunrise");
    expect(loadPins()[0].name).toBe("First");
    expect(saveTheme(defaultTheme)).toBe(false);
    expect(appendStoredPin(defaultTheme).kind).toBe("error");
    expect(removeStoredPin(loadPins()[0], 0).ok).toBe(false);
    expect(store.size).toBe(2);
    expect(store.get(THEME_STORAGE_KEY)).toBe(rawTheme);
    expect(store.get(PINS_STORAGE_KEY)).toBe(rawPins);
    expect(saveLocale("ko")).toBe(true);

    blocked = false;
    expect(migrateStorage()).toBe(true);
    expect(JSON.parse(store.get(STORAGE_MIGRATION_BACKUP_KEY)!)).toMatchObject({
      entries: { [THEME_STORAGE_KEY]: rawTheme, [PINS_STORAGE_KEY]: rawPins },
    });
    expect(saveTheme(defaultTheme)).toBe(true);
    expect(appendStoredPin(defaultTheme).ok).toBe(true);
    expect(migrateStorage()).toBe(false);
  });

  it("retains the complete backup if one canonical rewrite has to be retried", () => {
    let blocked = true;
    const { store } = setupWindow("en-US", {
      setItem: (key, value) => {
        if (blocked && key === THEME_STORAGE_KEY) throw new Error("quota");
        store.set(key, value);
      },
    });
    store.set(THEME_STORAGE_KEY, "{old");
    store.set(PINS_STORAGE_KEY, "[old");
    migrateStorage();
    const original = store.get(STORAGE_MIGRATION_BACKUP_KEY);
    expect(JSON.parse(original!)).toMatchObject({
      entries: { [THEME_STORAGE_KEY]: "{old", [PINS_STORAGE_KEY]: "[old" },
    });
    expect(store.get(PINS_STORAGE_KEY)).toBe("[]");
    expect(store.get(THEME_STORAGE_KEY)).toBe("{old");
    blocked = false;
    expect(migrateStorage()).toBe(true);
    expect(store.get(THEME_STORAGE_KEY)).not.toBe("{old");
    expect(store.get(STORAGE_MIGRATION_BACKUP_KEY)).toBe(original);
  });

  it.each(["removed", "replaced"])(
    "does not migrate if a successful-looking backup is %s",
    (outcome) => {
      const { store } = setupWindow("en-US", {
        setItem: (key, value) => {
          if (key === STORAGE_MIGRATION_BACKUP_KEY) {
            if (outcome === "removed") store.delete(key);
            else store.set(key, JSON.stringify({ entries: { [THEME_STORAGE_KEY]: "old" } }));
          } else store.set(key, value);
        },
      });
      store.set(THEME_STORAGE_KEY, "{original");
      store.set(PINS_STORAGE_KEY, "[original");
      expect(migrateStorage()).toBe(false);
      expect(saveTheme(defaultTheme)).toBe(false);
      expect(store.get(THEME_STORAGE_KEY)).toBe("{original");
      expect(store.get(PINS_STORAGE_KEY)).toBe("[original");
    },
  );

  it("does not normalize further entries if the backup disappears mid-migration", () => {
    const { store } = setupWindow("en-US", {
      setItem: (key, value) => {
        store.set(key, value);
        if (key === THEME_STORAGE_KEY) store.delete(STORAGE_MIGRATION_BACKUP_KEY);
      },
    });
    store.set(THEME_STORAGE_KEY, "{original");
    store.set(PINS_STORAGE_KEY, "[original");
    migrateStorage();
    expect(store.get(PINS_STORAGE_KEY)).toBe("[original");
    expect(appendStoredPin(defaultTheme).ok).toBe(false);
  });

  it("leaves current-format data and its earlier backup untouched", () => {
    const { store } = setupWindow();
    expect(saveTheme(defaultTheme)).toBe(true);
    expect(appendStoredPin(defaultTheme).ok).toBe(true);
    expect(saveLocale("ko")).toBe(true);
    store.set(STORAGE_MIGRATION_BACKUP_KEY, "keep previous backup");
    const before = new Map(store);
    expect(migrateStorage()).toBe(false);
    expect(store).toEqual(before);
  });

  it("saves and loads previous draft under its dedicated versioned key", () => {
    const { store } = setupWindow();
    expect(PREVIOUS_DRAFT_KEY).toBe("huefy:previous-draft:v1");
    expect(loadPreviousDraft()).toBeNull();

    const draft = withLockedRoles(withPaletteBase(cloneTheme(defaultTheme)), ["keyword"]);
    draft.tokens.keyword.color = "#e05297";
    draft.tokens.string.color = "#59d185";

    expect(savePreviousDraft(draft)).toBe(true);
    expect(store.has(PREVIOUS_DRAFT_KEY)).toBe(true);

    const loaded = loadPreviousDraft();
    expect(loaded).not.toBeNull();
    expect(loaded?.tokens.keyword).toEqual({ color: "#e05297" });
    expect(loaded ? lockedRolesOf(loaded) : []).toEqual(["keyword"]);
    expect(loaded?.tokens.string.color).toBe("#59d185");
    expect(loaded?.meta.paletteBase?.tokens.keyword.color).toBe(defaultTheme.tokens.keyword.color);
  });

  it("defers saving previous draft while a storage migration is pending", () => {
    const { store } = setupWindow("en-US", {
      setItem: (key, value) => {
        if (key === STORAGE_MIGRATION_BACKUP_KEY) throw new Error("quota");
        store.set(key, value);
      },
    });
    store.set(THEME_STORAGE_KEY, JSON.stringify({ name: "Legacy" }));

    expect(migrateStorage()).toBe(false);
    expect(savePreviousDraft(defaultTheme)).toBe(false);
    expect(store.has(PREVIOUS_DRAFT_KEY)).toBe(false);
  });
});
