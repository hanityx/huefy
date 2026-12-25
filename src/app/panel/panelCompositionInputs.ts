import type { PortableSourceEditor } from "@/shared/ui/panelContracts";
import type { usePreviewControls } from "@/app/preview/usePreviewControls";
import type {
  UseThemeBuilderExportState,
  UseThemeBuilderHistoryState,
  UseThemeBuilderMutationState,
  UseThemeBuilderPinState,
  UseThemeBuilderPreviewSession,
  UseThemeBuilderReferenceState,
  UseThemeBuilderThemeState,
} from "@/app/builder/useThemeBuilder.types";
import type { useThemeSelections } from "@/app/selections/useThemeSelections";
import type { Locale } from "@/shared/model/i18n";
import type { TokenKey } from "@/shared/model/models";
import type { Translator, UsePanelCompositionParams } from "@/app/panel/usePanelComposition.types";

type PanelCompositionBuilderState = {
  portableSource?: PortableSourceEditor;
  themeState: UseThemeBuilderThemeState;
  reference: UseThemeBuilderReferenceState;
  history: UseThemeBuilderHistoryState;
  previewSession: UseThemeBuilderPreviewSession;
  pins: UseThemeBuilderPinState;
  mutations: UseThemeBuilderMutationState;
  exports: UseThemeBuilderExportState;
};

type PanelCompositionPreviewState = Pick<
  ReturnType<typeof usePreviewControls>,
  | "previewText"
  | "previewFileName"
  | "previewPresetId"
  | "selectedPreviewLanguage"
  | "activeTokenKey"
  | "setActiveTokenKey"
  | "setPreviewText"
  | "switchPreviewPreset"
  | "resetPreviewText"
  | "previewUiColor"
  | "previewTokenColor"
  | "previewPalette"
>;

type PanelCompositionSelectionState = Pick<
  ReturnType<typeof useThemeSelections>,
  "setFamousThemeId"
>;

type CreatePanelCompositionParamsArgs = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  builder: PanelCompositionBuilderState;
  preview: PanelCompositionPreviewState;
  selections: PanelCompositionSelectionState;
  tokenLabel: (key: TokenKey) => string;
  t: Translator;
};

// Keep hook-return flattening in one place so controller code can stay focused on orchestration.
export const createPanelCompositionParams = ({
  locale,
  setLocale,
  builder,
  preview,
  selections,
  tokenLabel,
  t,
}: CreatePanelCompositionParamsArgs): UsePanelCompositionParams => ({
  locale,
  theme: builder.themeState.theme,
  referenceTheme: builder.reference.theme,
  historyCount: builder.history.history.length,
  futureCount: builder.history.future.length,
  pins: builder.pins.items,
  previewText: preview.previewText,
  previewFileName: preview.previewFileName,
  previewPresetId: preview.previewPresetId,
  selectedPreviewLanguage: preview.selectedPreviewLanguage,
  activeTokenKey: preview.activeTokenKey,
  tokenLabel,
  t,
  onSetLocale: setLocale,
  onSetActiveTokenKey: preview.setActiveTokenKey,
  onSetFamousThemeId: selections.setFamousThemeId,
  onSetPreviewText: preview.setPreviewText,
  onSwitchPreviewPreset: preview.switchPreviewPreset,
  onResetPreviewText: preview.resetPreviewText,
  onPreviewUiColor: preview.previewUiColor,
  onPreviewTokenColor: preview.previewTokenColor,
  onCommitUiColor: builder.mutations.setUiColor,
  onCommitTokenColor: builder.mutations.setTokenColor,
  onPreviewPalette: preview.previewPalette,
  onSetTypographyValue: builder.mutations.setTypographyValue,
  onCommitThemePreview: builder.previewSession.commitThemePreview,
  onRunGlobalAdjust: builder.mutations.runGlobalAdjust,
  onApplyPopularTheme: builder.mutations.applyPopularTheme,
  portableSource: builder.portableSource,
  onUndo: builder.history.undo,
  onRedo: builder.history.redo,
  onPinCurrent: builder.pins.pinCurrent,
  onApplyPin: builder.pins.applyPin,
  onRemovePin: builder.pins.removePin,
  onCopyConfig: builder.exports.copyConfig,
  onExportThemeJson: builder.exports.exportThemeJson,
  onExportIterm2: builder.exports.exportIterm2,
  onExportWindowsTerminal: builder.exports.exportWindowsTerminal,
  onExportAlacritty: builder.exports.exportAlacritty,
  onExportKitty: builder.exports.exportKitty,
  onExportTerminalBundle: builder.exports.exportTerminalBundle,
  onExportGhostty: builder.exports.exportGhostty,
  onExportCmux: builder.exports.exportCmux,
  onExportJetBrains: builder.exports.exportJetBrains,
  onExportNvim: builder.exports.exportNvim,
  onExportNvimInstaller: builder.exports.exportNvimInstaller,
  onLoadReferenceJson: builder.reference.loadReferenceJson,
  onDiscardPalette: builder.reference.discardPalette,
});
