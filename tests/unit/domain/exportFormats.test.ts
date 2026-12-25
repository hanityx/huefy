import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CATEGORY_KEYS,
  EXPORT_FORMAT_STORAGE_KEY,
  EXPORT_FORMATS,
  FORMAT_ACTION_HELPER_KEYS,
  FORMAT_CATEGORY,
  FORMAT_HELPER_KEYS,
  FORMAT_KEYS,
  FORMAT_PRIMARY_ACTION,
  FORMAT_PRIMARY_LABEL_KEYS,
  PRODUCT_EXPORT_FORMATS,
  loadExportFormatPreference,
  loadProductExportFormatPreference,
  resolveExportFormat,
  resolveProductExportFormat,
  saveExportFormatPreference,
  saveProductExportFormatPreference,
  triggerExportByFormat,
  type ExportCategory,
  type ExportHandlers,
  type ExportFormat,
} from "../../../src/features/export/exportFormats";

const createHandlers = () => ({
  onExportThemeJson: vi.fn(),
  onCopySettings: vi.fn(),
  onExportIterm2: vi.fn(),
  onExportWindowsTerminalJson: vi.fn(),
  onExportAlacrittyToml: vi.fn(),
  onExportKittyConf: vi.fn(),
  onExportGhostty: vi.fn(),
  onExportCmux: vi.fn(),
  onExportJetBrains: vi.fn(),
  onExportNvim: vi.fn(),
  onExportNvimInstaller: vi.fn(),
  onExportTerminalBundle: vi.fn(),
});

const HANDLER_BY_FORMAT: Record<ExportFormat, keyof ExportHandlers> = {
  vscodejson: "onExportThemeJson",
  settings: "onCopySettings",
  iterm2: "onExportIterm2",
  windowsterminal: "onExportWindowsTerminalJson",
  alacritty: "onExportAlacrittyToml",
  kitty: "onExportKittyConf",
  jetbrains: "onExportJetBrains",
  nvim: "onExportNvim",
  nvimInstaller: "onExportNvimInstaller",
  ghostty: "onExportGhostty",
  cmux: "onExportCmux",
  terminalbundle: "onExportTerminalBundle",
};

type MockWindow = {
  localStorage: {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
  };
};

const setupWindow = (overrides?: Partial<MockWindow["localStorage"]>) => {
  const store = new Map<string, string>();
  const target = globalThis as typeof globalThis & { window?: MockWindow };
  target.window = {
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
      ...overrides,
    },
  };
  return { store, target };
};

afterEach(() => {
  const target = globalThis as typeof globalThis & { window?: MockWindow };
  delete target.window;
});

describe("exportFormats", () => {
  it("maps each format to category, helper copy, and primary action", () => {
    const categoryCount = EXPORT_FORMATS.reduce<Record<ExportCategory, number>>(
      (acc, format) => {
        const category = FORMAT_CATEGORY[format];
        acc[category] += 1;

        expect(FORMAT_HELPER_KEYS[format]).toMatch(/^export\.helper\./);
        expect(FORMAT_PRIMARY_LABEL_KEYS[format]).toMatch(/^export\.primary\./);
        expect(FORMAT_ACTION_HELPER_KEYS[format]).toMatch(/^export\.actionHelper\./);
        expect(FORMAT_PRIMARY_ACTION[format]).toMatch(/^(copy|download)$/);
        return acc;
      },
      { editor: 0, terminal: 0 },
    );

    expect(categoryCount.editor).toBeGreaterThan(0);
    expect(categoryCount.terminal).toBeGreaterThan(0);
    expect(FORMAT_PRIMARY_ACTION.settings).toBe("copy");
    expect(FORMAT_PRIMARY_ACTION.terminalbundle).toBe("download");
    expect(CATEGORY_KEYS.editor).toBe("export.category.editor");
    expect(CATEGORY_KEYS.terminal).toBe("export.category.terminal");
  });

  it("keeps exported format registry immutable", () => {
    expect(Object.isFrozen(EXPORT_FORMATS)).toBe(true);
    expect(Object.isFrozen(PRODUCT_EXPORT_FORMATS)).toBe(true);
    expect(Object.isFrozen(FORMAT_KEYS)).toBe(true);
    expect(Object.isFrozen(FORMAT_CATEGORY)).toBe(true);
    expect(Object.isFrozen(FORMAT_HELPER_KEYS)).toBe(true);
    expect(Object.isFrozen(FORMAT_PRIMARY_LABEL_KEYS)).toBe(true);
    expect(Object.isFrozen(FORMAT_ACTION_HELPER_KEYS)).toBe(true);
    expect(Object.isFrozen(FORMAT_PRIMARY_ACTION)).toBe(true);
    expect(Object.isFrozen(CATEGORY_KEYS)).toBe(true);
    expect(() => {
      (EXPORT_FORMATS as ExportFormat[]).push("vscodejson");
    }).toThrow();
    expect(() => {
      (FORMAT_KEYS as Record<ExportFormat, string>).vscodejson = "mutated";
    }).toThrow();
    expect(() => {
      (FORMAT_PRIMARY_LABEL_KEYS as Record<ExportFormat, string>).vscodejson = "mutated";
    }).toThrow();
    expect(() => {
      (FORMAT_ACTION_HELPER_KEYS as Record<ExportFormat, string>).vscodejson = "mutated";
    }).toThrow();
    expect(EXPORT_FORMATS).toHaveLength(12);
    expect(PRODUCT_EXPORT_FORMATS).toEqual(["vscodejson", "settings"]);
    expect(FORMAT_KEYS.vscodejson).toBe("export.format.vscodejson");
    expect(FORMAT_PRIMARY_LABEL_KEYS.iterm2).toBe("export.primary.iterm2");
    expect(FORMAT_ACTION_HELPER_KEYS.terminalbundle).toBe("export.actionHelper.terminalbundle");
  });

  it("resolves invalid format input to vscodejson", () => {
    expect(resolveExportFormat("unknown")).toBe("vscodejson");
  });

  it("keeps valid format input", () => {
    EXPORT_FORMATS.forEach((format) => {
      expect(resolveExportFormat(format)).toBe(format);
    });
  });

  it("limits product export format resolution to VS Code formats", () => {
    expect(resolveProductExportFormat("settings")).toBe("settings");
    expect(resolveProductExportFormat("kitty")).toBe("vscodejson");
    expect(resolveProductExportFormat("legacy-editor-css")).toBe("vscodejson");
    expect(resolveProductExportFormat("unknown")).toBe("vscodejson");
  });

  it("dispatches each format to matching handler only", () => {
    EXPORT_FORMATS.forEach((format) => {
      const handlers = createHandlers();
      triggerExportByFormat(format, handlers);

      const expectedKey = HANDLER_BY_FORMAT[format];
      expect(handlers[expectedKey]).toHaveBeenCalledTimes(1);

      Object.keys(handlers).forEach((key) => {
        if (key === expectedKey) return;
        expect(handlers[key as keyof ExportHandlers]).not.toHaveBeenCalled();
      });
    });
  });

  it("uses vscodejson as fallback when preference storage is unavailable", () => {
    expect(loadExportFormatPreference()).toBe("vscodejson");
    expect(saveExportFormatPreference("iterm2")).toBe(false);
  });

  it("saves and loads export format preference", () => {
    const { store } = setupWindow();

    expect(saveExportFormatPreference("alacritty")).toBe(true);
    expect(store.get(EXPORT_FORMAT_STORAGE_KEY)).toBe("alacritty");
    expect(loadExportFormatPreference()).toBe("alacritty");
  });

  it("loads legacy product preferences through the public VS Code surface only", () => {
    const { store } = setupWindow();

    store.set(EXPORT_FORMAT_STORAGE_KEY, "kitty");
    expect(loadProductExportFormatPreference()).toBe("vscodejson");
    expect(saveProductExportFormatPreference("settings")).toBe(true);
    expect(store.get(EXPORT_FORMAT_STORAGE_KEY)).toBe("settings");
    expect(loadProductExportFormatPreference()).toBe("settings");
  });

  it("falls back to vscodejson when stored preference is invalid", () => {
    const { store } = setupWindow();
    store.set(EXPORT_FORMAT_STORAGE_KEY, "unknown");

    expect(loadExportFormatPreference()).toBe("vscodejson");
  });

  it("handles storage exceptions safely", () => {
    setupWindow({
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
    });

    expect(loadExportFormatPreference()).toBe("vscodejson");
    expect(saveExportFormatPreference("kitty")).toBe(false);
  });
});
