import { afterEach, describe, expect, it } from "vitest";
import {
  CATEGORY_KEYS,
  EXPORT_FORMAT_STORAGE_KEY,
  EXPORT_FORMATS,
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
  type ExportCategory,
  type ExportFormat,
} from "../../../src/features/export/exportFormats";
import { listExportTargets } from "../../../src/shared/targets";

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
        expect(FORMAT_PRIMARY_ACTION[format]).toMatch(/^(copy|download)$/);
        return acc;
      },
      { editor: 0, terminal: 0 },
    );

    expect(categoryCount.editor).toBe(5);
    expect(categoryCount.terminal).toBe(9);
    expect(FORMAT_PRIMARY_ACTION.settings).toBe("copy");
    expect(FORMAT_PRIMARY_ACTION.terminalbundle).toBe("download");
    expect(CATEGORY_KEYS.editor).toBe("export.category.editor");
    expect(CATEGORY_KEYS.terminal).toBe("export.category.terminal");
  });

  it("keeps exported format registry immutable and aligned with target registry", () => {
    expect(Object.isFrozen(EXPORT_FORMATS)).toBe(true);
    expect(Object.isFrozen(PRODUCT_EXPORT_FORMATS)).toBe(true);
    expect(Object.isFrozen(FORMAT_KEYS)).toBe(true);
    expect(Object.isFrozen(FORMAT_CATEGORY)).toBe(true);
    expect(Object.isFrozen(FORMAT_HELPER_KEYS)).toBe(true);
    expect(Object.isFrozen(FORMAT_PRIMARY_LABEL_KEYS)).toBe(true);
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
    expect(EXPORT_FORMATS).toHaveLength(14);
    expect(PRODUCT_EXPORT_FORMATS).toEqual(["vscodejson", "settings"]);
    expect(FORMAT_KEYS.vscodejson).toBe("export.format.vscodejson");
    expect(FORMAT_PRIMARY_LABEL_KEYS.iterm2).toBe("export.primary.iterm2");

    for (const target of listExportTargets()) {
      expect(EXPORT_FORMATS).toContain(target.id);
      expect(FORMAT_CATEGORY[target.id]).toBe(target.category);
    }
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
    expect(resolveProductExportFormat("nvim")).toBe("vscodejson");
    expect(resolveProductExportFormat("zed")).toBe("vscodejson");
    expect(resolveProductExportFormat("wezterm")).toBe("vscodejson");
    expect(resolveProductExportFormat("warp")).toBe("vscodejson");
    expect(resolveProductExportFormat("legacy-editor-css")).toBe("vscodejson");
    expect(resolveProductExportFormat("unknown")).toBe("vscodejson");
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

    expect(saveExportFormatPreference("wezterm")).toBe(true);
    expect(loadExportFormatPreference()).toBe("wezterm");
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
