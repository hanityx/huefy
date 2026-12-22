import type { ComposerPalette } from "@/shared/domain/composerPalette";
import type { Theme, TokenKey } from "@/shared/model/models";
import type { PreviewPresetId } from "@/shared/model/preview";
import type { FamousThemeId } from "@/shared/model/famousThemes";
import type { BuilderPanelProps } from "@/shared/ui";

type BuilderActions = Omit<
  BuilderPanelProps,
  | "portableSource"
  | "preview"
  | "exportSlot"
  | "theme"
  | "referenceTheme"
  | "colorBlindMode"
  | "activeTokenKey"
  | "previewText"
  | "previewFileName"
  | "previewPresetId"
  | "previewPresets"
  | "famousThemes"
  | "historyCount"
  | "futureCount"
  | "pins"
  | "shortcutsEnabled"
  | "tokenLabel"
  | "t"
  | "onSetColorBlindMode"
  | "onAppearanceChange"
  | "onPreviewActiveChange"
>;

export type CreateBuilderActionsParams = {
  onSetActiveTokenKey: (key: TokenKey) => void;
  onPreviewUiColor: (key: keyof Theme["ui"], color: string) => void;
  onPreviewTokenColor: (key: TokenKey, color: string) => void;
  onCommitUiColor?: (key: keyof Theme["ui"], color: string) => void;
  onCommitTokenColor?: (key: TokenKey, color: string) => void;
  onPreviewPalette: (palette: ComposerPalette) => void;
  onSetTypographyValue: BuilderActions["onSetTypographyValue"];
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
  onSwitchPreviewPreset: (nextPresetId: PreviewPresetId) => void;
  onResetPreviewText: () => void;
  onSetPreviewText: (text: string) => void;
};

export const createBuilderActions = ({
  onSetActiveTokenKey,
  onPreviewUiColor,
  onPreviewTokenColor,
  onCommitUiColor,
  onCommitTokenColor,
  onPreviewPalette,
  onSetTypographyValue,
  onCommitThemePreview,
  onRunGlobalAdjust,
  onUndo,
  onRedo,
  onPinCurrent,
  onApplyPin,
  onRemovePin,
  onSetFamousThemeId,
  onApplyPopularTheme,
  onCopyConfig,
  onExportThemeJson,
  onLoadReferenceJson,
  onDiscardPalette,
  onSwitchPreviewPreset,
  onResetPreviewText,
  onSetPreviewText,
}: CreateBuilderActionsParams): BuilderActions => ({
  onSetActiveTokenKey,
  onPreviewUiColor,
  onPreviewTokenColor,
  onCommitUiColor,
  onCommitTokenColor,
  onPreviewPalette,
  onSetTypographyValue,
  onCommitThemePreview,
  onRunGlobalAdjust,
  onUndo,
  onRedo,
  onPinCurrent,
  onApplyPin,
  onRemovePin,
  onSetFamousThemeId,
  onApplyPopularTheme,
  onCopyConfig,
  onExportThemeJson,
  onLoadReferenceJson,
  onDiscardPalette,
  onSwitchPreviewPreset,
  onResetPreviewText,
  onSetPreviewText,
});
