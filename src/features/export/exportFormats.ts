import { readStorageItem, writeStorageItem } from "@/shared/infra/storage";
import type { MessageKey } from "@/shared/model/i18n";
import type { ExportTargetId } from "@/shared/targets";

export type ExportFormat = "vscodejson" | "settings" | ExportTargetId | "terminalbundle";

export type ProductExportFormat = Extract<ExportFormat, "vscodejson" | "settings">;

export type ExportCategory = "editor" | "terminal";
export type ExportPrimaryAction = "copy" | "download";
export type ExportHandler = (format: ExportFormat) => void;

export const EXPORT_FORMAT_STORAGE_KEY = "huefy:export-format:v1";

export const FORMAT_KEYS = Object.freeze<Record<ExportFormat, MessageKey>>({
  vscodejson: "export.format.vscodejson",
  settings: "export.format.settings",
  jetbrains: "export.format.jetbrains",
  nvim: "export.format.nvim",
  zed: "export.format.zed",
  iterm2: "export.format.iterm2",
  windowsterminal: "export.format.windowsterminal",
  alacritty: "export.format.alacritty",
  kitty: "export.format.kitty",
  ghostty: "export.format.ghostty",
  cmux: "export.format.cmux",
  wezterm: "export.format.wezterm",
  warp: "export.format.warp",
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
  zed: "editor",
  iterm2: "terminal",
  windowsterminal: "terminal",
  alacritty: "terminal",
  kitty: "terminal",
  ghostty: "terminal",
  cmux: "terminal",
  wezterm: "terminal",
  warp: "terminal",
  terminalbundle: "terminal",
});

export const FORMAT_HELPER_KEYS = Object.freeze<Record<ExportFormat, MessageKey>>({
  vscodejson: "export.helper.vscodejson",
  settings: "export.helper.settings",
  jetbrains: "export.helper.jetbrains",
  nvim: "export.helper.nvim",
  zed: "export.helper.zed",
  iterm2: "export.helper.iterm2",
  windowsterminal: "export.helper.windowsterminal",
  alacritty: "export.helper.alacritty",
  kitty: "export.helper.kitty",
  ghostty: "export.helper.ghostty",
  cmux: "export.helper.cmux",
  wezterm: "export.helper.wezterm",
  warp: "export.helper.warp",
  terminalbundle: "export.helper.terminalbundle",
});

export const FORMAT_PRIMARY_LABEL_KEYS = Object.freeze<Record<ExportFormat, MessageKey>>({
  vscodejson: "export.primary.vscodejson",
  settings: "export.primary.settings",
  jetbrains: "export.primary.jetbrains",
  nvim: "export.primary.nvim",
  zed: "export.primary.zed",
  iterm2: "export.primary.iterm2",
  windowsterminal: "export.primary.windowsterminal",
  alacritty: "export.primary.alacritty",
  kitty: "export.primary.kitty",
  ghostty: "export.primary.ghostty",
  cmux: "export.primary.cmux",
  wezterm: "export.primary.wezterm",
  warp: "export.primary.warp",
  terminalbundle: "export.primary.terminalbundle",
});

export const FORMAT_PRIMARY_ACTION = Object.freeze<Record<ExportFormat, ExportPrimaryAction>>({
  vscodejson: "download",
  settings: "copy",
  jetbrains: "download",
  nvim: "download",
  zed: "download",
  iterm2: "download",
  windowsterminal: "download",
  alacritty: "download",
  kitty: "download",
  ghostty: "download",
  cmux: "download",
  wezterm: "download",
  warp: "download",
  terminalbundle: "download",
});

export const EXPORT_FORMATS = Object.freeze<ExportFormat[]>([
  "vscodejson",
  "settings",
  "jetbrains",
  "nvim",
  "zed",
  "iterm2",
  "windowsterminal",
  "alacritty",
  "kitty",
  "ghostty",
  "cmux",
  "wezterm",
  "warp",
  "terminalbundle",
]);

export const PRODUCT_EXPORT_FORMATS = Object.freeze<ProductExportFormat[]>([
  "vscodejson",
  "settings",
]);

export const resolveExportFormat = (input: string): ExportFormat =>
  EXPORT_FORMATS.find((format) => format === input) ?? "vscodejson";

export const resolveProductExportFormat = (input: string): ProductExportFormat =>
  PRODUCT_EXPORT_FORMATS.find((format) => format === input) ?? "vscodejson";

export const loadExportFormatPreference = (): ExportFormat =>
  resolveExportFormat(readStorageItem(EXPORT_FORMAT_STORAGE_KEY) ?? "");

export const loadProductExportFormatPreference = (): ProductExportFormat =>
  resolveProductExportFormat(readStorageItem(EXPORT_FORMAT_STORAGE_KEY) ?? "");

export const saveExportFormatPreference = (format: ExportFormat): boolean =>
  writeStorageItem(EXPORT_FORMAT_STORAGE_KEY, format);

export const saveProductExportFormatPreference = (format: ProductExportFormat): boolean =>
  writeStorageItem(EXPORT_FORMAT_STORAGE_KEY, format);
