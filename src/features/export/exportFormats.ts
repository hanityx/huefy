import type { MessageKey } from "@/shared/model/i18n";

export type ExportFormat =
  | "vscodejson"
  | "settings"
  | "jetbrains"
  | "nvim"
  | "nvimInstaller"
  | "iterm2"
  | "windowsterminal"
  | "alacritty"
  | "kitty"
  | "ghostty"
  | "cmux"
  | "terminalbundle";

export type ProductExportFormat = Extract<ExportFormat, "vscodejson" | "settings">;

export type ExportCategory = "editor" | "terminal";
export type ExportPrimaryAction = "copy" | "download";

export type ExportHandlers = {
  onExportThemeJson: () => void;
  onCopySettings: () => void;
  onExportIterm2: () => void;
  onExportWindowsTerminalJson: () => void;
  onExportAlacrittyToml: () => void;
  onExportKittyConf: () => void;
  onExportTerminalBundle: () => void;
  onExportGhostty?: () => void;
  onExportCmux?: () => void;
  onExportJetBrains?: () => void;
  onExportNvim?: () => void;
  onExportNvimInstaller?: () => void;
};

export const EXPORT_FORMAT_STORAGE_KEY = "huefy:export-format:v1";

export const FORMAT_KEYS = Object.freeze<Record<ExportFormat, MessageKey>>({
  vscodejson: "export.format.vscodejson",
  settings: "export.format.settings",
  jetbrains: "export.format.jetbrains",
  nvim: "export.format.nvim",
  nvimInstaller: "export.format.nvimInstaller",
  iterm2: "export.format.iterm2",
  windowsterminal: "export.format.windowsterminal",
  alacritty: "export.format.alacritty",
  kitty: "export.format.kitty",
  ghostty: "export.format.ghostty",
  cmux: "export.format.cmux",
  terminalbundle: "export.format.terminalbundle",
});

export const CATEGORY_KEYS = Object.freeze<Record<ExportCategory, MessageKey>>({
  editor: "export.category.editor",
  terminal: "export.category.terminal",
});

export const FORMAT_CATEGORY = Object.freeze<Record<ExportFormat, ExportCategory>>({
  vscodejson: "editor",
  settings: "editor",
  jetbrains: "editor",
  nvim: "editor",
  nvimInstaller: "editor",
  iterm2: "terminal",
  windowsterminal: "terminal",
  alacritty: "terminal",
  kitty: "terminal",
  ghostty: "terminal",
  cmux: "terminal",
  terminalbundle: "terminal",
});

export const FORMAT_HELPER_KEYS = Object.freeze<Record<ExportFormat, MessageKey>>({
  vscodejson: "export.helper.vscodejson",
  settings: "export.helper.settings",
  jetbrains: "export.helper.jetbrains",
  nvim: "export.helper.nvim",
  nvimInstaller: "export.helper.nvimInstaller",
  iterm2: "export.helper.iterm2",
  windowsterminal: "export.helper.windowsterminal",
  alacritty: "export.helper.alacritty",
  kitty: "export.helper.kitty",
  ghostty: "export.helper.ghostty",
  cmux: "export.helper.cmux",
  terminalbundle: "export.helper.terminalbundle",
});

export const FORMAT_PRIMARY_LABEL_KEYS = Object.freeze<Record<ExportFormat, MessageKey>>({
  vscodejson: "export.primary.vscodejson",
  settings: "export.primary.settings",
  jetbrains: "export.primary.jetbrains",
  nvim: "export.primary.nvim",
  nvimInstaller: "export.primary.nvimInstaller",
  iterm2: "export.primary.iterm2",
  windowsterminal: "export.primary.windowsterminal",
  alacritty: "export.primary.alacritty",
  kitty: "export.primary.kitty",
  ghostty: "export.primary.ghostty",
  cmux: "export.primary.cmux",
  terminalbundle: "export.primary.terminalbundle",
});

export const FORMAT_ACTION_HELPER_KEYS = Object.freeze<Record<ExportFormat, MessageKey>>({
  vscodejson: "export.actionHelper.vscodejson",
  settings: "export.actionHelper.settings",
  jetbrains: "export.actionHelper.jetbrains",
  nvim: "export.actionHelper.nvim",
  nvimInstaller: "export.actionHelper.nvimInstaller",
  iterm2: "export.actionHelper.iterm2",
  windowsterminal: "export.actionHelper.windowsterminal",
  alacritty: "export.actionHelper.alacritty",
  kitty: "export.actionHelper.kitty",
  ghostty: "export.actionHelper.ghostty",
  cmux: "export.actionHelper.cmux",
  terminalbundle: "export.actionHelper.terminalbundle",
});

export const FORMAT_PRIMARY_ACTION = Object.freeze<Record<ExportFormat, ExportPrimaryAction>>({
  vscodejson: "download",
  settings: "copy",
  jetbrains: "download",
  nvim: "download",
  nvimInstaller: "download",
  iterm2: "download",
  windowsterminal: "download",
  alacritty: "download",
  kitty: "download",
  ghostty: "download",
  cmux: "download",
  terminalbundle: "download",
});

export const EXPORT_FORMATS = Object.freeze<ExportFormat[]>([
  "vscodejson",
  "settings",
  "jetbrains",
  "nvim",
  "nvimInstaller",
  "iterm2",
  "windowsterminal",
  "alacritty",
  "kitty",
  "ghostty",
  "cmux",
  "terminalbundle",
]);

export const PRODUCT_EXPORT_FORMATS = Object.freeze<ProductExportFormat[]>([
  "vscodejson",
  "settings",
]);

export const MULTI_TARGET_EXPORT_FORMATS = Object.freeze<ExportFormat[]>([
  "jetbrains",
  "nvim",
  "nvimInstaller",
  "iterm2",
  "windowsterminal",
  "alacritty",
  "kitty",
  "ghostty",
  "cmux",
  "terminalbundle",
]);

export const resolveExportFormat = (input: string): ExportFormat =>
  EXPORT_FORMATS.find((format) => format === input) ?? "vscodejson";

export const resolveProductExportFormat = (input: string): ProductExportFormat =>
  PRODUCT_EXPORT_FORMATS.find((format) => format === input) ?? "vscodejson";

const isBrowser = () => typeof window !== "undefined";

const safeStorageGetItem = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

const safeStorageSetItem = (key: string, value: string): boolean => {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};

export const loadExportFormatPreference = (): ExportFormat => {
  if (!isBrowser()) return "vscodejson";
  const saved = safeStorageGetItem(EXPORT_FORMAT_STORAGE_KEY);
  if (!saved) return "vscodejson";
  return resolveExportFormat(saved);
};

export const loadProductExportFormatPreference = (): ProductExportFormat => {
  if (!isBrowser()) return "vscodejson";
  const saved = safeStorageGetItem(EXPORT_FORMAT_STORAGE_KEY);
  if (!saved) return "vscodejson";
  return resolveProductExportFormat(saved);
};

export const saveExportFormatPreference = (format: ExportFormat): boolean => {
  if (!isBrowser()) return false;
  return safeStorageSetItem(EXPORT_FORMAT_STORAGE_KEY, format);
};

export const saveProductExportFormatPreference = (format: ProductExportFormat): boolean => {
  if (!isBrowser()) return false;
  return safeStorageSetItem(EXPORT_FORMAT_STORAGE_KEY, format);
};

export const triggerExportByFormat = (format: ExportFormat, handlers: ExportHandlers) => {
  switch (format) {
    case "vscodejson":
      handlers.onExportThemeJson();
      return;
    case "settings":
      handlers.onCopySettings();
      return;
    case "jetbrains":
      handlers.onExportJetBrains?.();
      return;
    case "nvim":
      handlers.onExportNvim?.();
      return;
    case "nvimInstaller":
      handlers.onExportNvimInstaller?.();
      return;
    case "iterm2":
      handlers.onExportIterm2();
      return;
    case "windowsterminal":
      handlers.onExportWindowsTerminalJson();
      return;
    case "alacritty":
      handlers.onExportAlacrittyToml();
      return;
    case "kitty":
      handlers.onExportKittyConf();
      return;
    case "ghostty":
      handlers.onExportGhostty?.();
      return;
    case "cmux":
      handlers.onExportCmux?.();
      return;
    case "terminalbundle":
      handlers.onExportTerminalBundle();
      return;
  }
};
