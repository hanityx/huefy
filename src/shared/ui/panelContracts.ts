import type { PortableSourceRoleState } from "@/shared/infra/portableVsCodeTheme";
import type { ReactNode } from "react";
import type { ComposerPalette } from "@/shared/domain/composerPalette";
import type { ColorBlindMode } from "@/shared/domain/colorEngine";
import type { FamousTheme, FamousThemeId } from "@/shared/model/famousThemes";
import type { MessageKey } from "@/shared/model/i18n";
import type {
  PortableSourceEdits,
  PortableSourceRole,
  Theme,
  ThemeAppearance,
  TokenKey,
} from "@/shared/model/models";
import type { PreviewPreset, PreviewPresetId } from "@/shared/model/preview";

export type DiffSummaryItem = {
  key: TokenKey;
  left: string;
  right: string;
  changed: boolean;
};

export type ReferenceDraftSummary = {
  isValid: boolean;
  isActionable: boolean;
  themeName: string | null;
  changedTokenCount: number;
};

export type PortableSourceEditor = {
  active: boolean;
  sourceName: string | null;
  editable: Record<PortableSourceRole, PortableSourceRoleState> | null;
  diverged: boolean;
  resumeUnavailable: boolean;
  baselineUnavailable: boolean;
  storageIssue: boolean;
  edits: PortableSourceEdits;
  importOriginal: (document: Record<string, unknown>, label: string, id: string) => boolean;
  editOriginal: (role: PortableSourceRole, raw: string) => boolean;
  downloadOriginal: () => boolean;
};

export type BuilderPanelProps = {
  portableSource?: PortableSourceEditor;
  theme: Theme;
  referenceTheme?: Theme;
  comparingOriginal?: boolean;
  colorBlindMode?: ColorBlindMode;
  activeTokenKey: TokenKey;
  previewText: string;
  previewFileName: string;
  previewPresetId: PreviewPresetId;
  previewPresets: readonly PreviewPreset[];
  famousThemes: readonly FamousTheme[];
  historyCount: number;
  futureCount: number;
  pins: Theme[];
  shortcutsEnabled?: boolean;
  preview: ReactNode;
  exportSlot?: ReactNode;
  tokenLabel: (key: TokenKey) => string;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
  onSetActiveTokenKey: (key: TokenKey) => void;
  onPreviewUiColor: (key: keyof Theme["ui"], color: string) => void;
  onPreviewTokenColor: (key: TokenKey, color: string) => void;
  onCommitUiColor?: (key: keyof Theme["ui"], color: string) => void;
  onCommitTokenColor?: (key: TokenKey, color: string) => void;
  onPreviewPalette: (palette: ComposerPalette) => void;
  onSetTypographyValue: <Key extends keyof Theme["typography"]>(
    key: Key,
    value: Theme["typography"][Key],
  ) => void;
  onCommitThemePreview: () => void;
  onRunGlobalAdjust: (mode: "vivid" | "soft") => void;
  onUndo: () => void;
  onRedo: () => void;
  onPinCurrent: () => void;
  onApplyPin: (index: number) => void;
  onRemovePin: (index: number) => void;
  onSetFamousThemeId: (id: FamousThemeId) => void;
  onApplyPopularTheme: (raw: string, label: string) => void;
  onCopyConfig: () => void;
  onExportThemeJson: () => void;
  onLoadReferenceJson?: (raw: string) => void;
  onDiscardPalette: () => void;
  onSetColorBlindMode?: (mode: ColorBlindMode) => void;
  onAppearanceChange?: (appearance: ThemeAppearance) => void;
  onPreviewActiveChange?: (active: boolean) => void;
  onSwitchPreviewPreset: (nextPresetId: PreviewPresetId) => void;
  onResetPreviewText: () => void;
  onSetPreviewText: (text: string) => void;
};
