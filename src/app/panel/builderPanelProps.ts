import { createElement } from "react";
import { ExportPanel } from "@/features/export/ExportPanel";
import { famousThemes } from "@/shared/model/famousThemes";
import { previewPresets } from "@/shared/model/preview";
import type { BuilderPanelProps } from "@/shared/ui";
import type { UsePanelCompositionParams } from "@/app/panel/usePanelComposition.types";
import { createBuilderActions } from "@/app/panel/builderPanelActions";

// Builder props carry the densest action surface, so keep their mapping isolated from toolbar wiring.
export const createBuilderPanelPropsBase = (
  inputs: UsePanelCompositionParams,
): Omit<BuilderPanelProps, "preview"> => {
  const builderActions = createBuilderActions({
    onSetActiveTokenKey: inputs.onSetActiveTokenKey,
    onPreviewUiColor: inputs.onPreviewUiColor,
    onPreviewTokenColor: inputs.onPreviewTokenColor,
    onCommitUiColor: inputs.onCommitUiColor,
    onCommitTokenColor: inputs.onCommitTokenColor,
    onPreviewPalette: inputs.onPreviewPalette,
    onSetTypographyValue: inputs.onSetTypographyValue,
    onCommitThemePreview: inputs.onCommitThemePreview,
    onRunGlobalAdjust: inputs.onRunGlobalAdjust,
    onUndo: inputs.onUndo,
    onRedo: inputs.onRedo,
    onPinCurrent: inputs.onPinCurrent,
    onApplyPin: inputs.onApplyPin,
    onRemovePin: inputs.onRemovePin,
    onSetFamousThemeId: inputs.onSetFamousThemeId,
    onApplyPopularTheme: inputs.onApplyPopularTheme,
    onCopyConfig: inputs.onCopyConfig,
    onExportThemeJson: inputs.onExportThemeJson,
    onLoadReferenceJson: inputs.onLoadReferenceJson,
    onDiscardPalette: inputs.onDiscardPalette,
    onSwitchPreviewPreset: inputs.onSwitchPreviewPreset,
    onResetPreviewText: inputs.onResetPreviewText,
    onSetPreviewText: inputs.onSetPreviewText,
  });

  return {
    theme: inputs.theme,
    portableSource: inputs.portableSource,
    referenceTheme: inputs.referenceTheme,
    activeTokenKey: inputs.activeTokenKey,
    previewText: inputs.previewText,
    previewFileName: inputs.previewFileName,
    previewPresetId: inputs.previewPresetId,
    previewPresets,
    famousThemes,
    historyCount: inputs.historyCount,
    futureCount: inputs.futureCount,
    pins: inputs.pins,
    exportSlot: createElement(ExportPanel, {
      tone: "default",
      includeMultiTarget: true,
      t: inputs.t,
      onExportThemeJson: inputs.onExportThemeJson,
      onCopySettings: inputs.onCopyConfig,
      onExportIterm2: inputs.onExportIterm2,
      onExportWindowsTerminalJson: inputs.onExportWindowsTerminal,
      onExportAlacrittyToml: inputs.onExportAlacritty,
      onExportKittyConf: inputs.onExportKitty,
      onExportTerminalBundle: inputs.onExportTerminalBundle,
      onExportGhostty: inputs.onExportGhostty,
      onExportCmux: inputs.onExportCmux,
      onExportJetBrains: inputs.onExportJetBrains,
      onExportNvim: inputs.onExportNvim,
      onExportNvimInstaller: inputs.onExportNvimInstaller,
    }),
    tokenLabel: inputs.tokenLabel,
    t: inputs.t,
    ...builderActions,
  };
};
