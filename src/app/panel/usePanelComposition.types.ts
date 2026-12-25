import type { PortableSourceEditor } from "@/shared/ui/panelContracts";
import type { ComposerPalette } from "@/shared/domain/composerPalette";
import type { FamousThemeId } from "@/shared/model/famousThemes";
import type { Locale, MessageKey } from "@/shared/model/i18n";
import type { Theme, TokenKey } from "@/shared/model/models";
import type { PreviewLanguage, PreviewPresetId } from "@/shared/model/preview";

export type Translator = (key: MessageKey, params?: Record<string, string | number>) => string;

export type PreviewInput = {
  theme: Theme;
  previewText: string;
  previewLanguage: PreviewLanguage;
  previewFileName: string;
};

type PanelSharedContext = {
  locale: Locale;
  tokenLabel: (key: TokenKey) => string;
  t: Translator;
};

type PanelBuilderData = {
  portableSource?: PortableSourceEditor;
  theme: Theme;
  referenceTheme: Theme;
  historyCount: number;
  futureCount: number;
  pins: Theme[];
  activeTokenKey: TokenKey;
  previewText: string;
  previewFileName: string;
  previewPresetId: PreviewPresetId;
  selectedPreviewLanguage: PreviewLanguage;
};

type PanelShellActions = {
  onSetLocale: (locale: Locale) => void;
};

type PanelBuilderActions = {
  onSetActiveTokenKey: (key: TokenKey) => void;
  onSetPreviewText: (text: string) => void;
  onSwitchPreviewPreset: (nextPresetId: PreviewPresetId) => void;
  onResetPreviewText: () => void;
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
  onLoadReferenceJson: (raw: string) => void;
  onDiscardPalette: () => void;
};

type PanelExportActions = {
  onCopyConfig: () => void;
  onExportThemeJson: () => void;
  onExportIterm2: () => void;
  onExportWindowsTerminal: () => void;
  onExportAlacritty: () => void;
  onExportKitty: () => void;
  onExportTerminalBundle: () => void;
  onExportGhostty?: () => void;
  onExportCmux?: () => void;
  onExportJetBrains?: () => void;
  onExportNvim?: () => void;
  onExportNvimInstaller?: () => void;
};

export type UsePanelCompositionParams = PanelSharedContext &
  PanelBuilderData &
  PanelShellActions &
  PanelBuilderActions &
  PanelExportActions;
