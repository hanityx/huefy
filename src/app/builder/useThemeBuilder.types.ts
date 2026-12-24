import type { PortableSourceEditor } from "@/shared/ui/panelContracts";
import type { Theme } from "@/shared/model/models";
import type { ToastState } from "@/shared/ui/useToast";

type ThemeExportsResult = ReturnType<
  (typeof import("../exports/useThemeExports"))["useThemeExports"]
>;
type ThemeHistoryResult = ReturnType<
  (typeof import("../history/useThemeHistory"))["useThemeHistory"]
>;
type ReferenceThemeResult = ReturnType<
  (typeof import("../reference/useReferenceTheme"))["useReferenceTheme"]
>;
type PinsResult = ReturnType<(typeof import("../pins/usePins"))["usePins"]>;
type ThemeMutationsResult = ReturnType<
  (typeof import("../mutations/useThemeMutations"))["useThemeMutations"]
>;
type ThemePerformanceResult = ReturnType<
  (typeof import("../metrics/useThemePerformance"))["useThemePerformance"]
>;
type ContrastMetricsResult = ReturnType<
  (typeof import("../metrics/useContrastMetrics"))["useContrastMetrics"]
>;
type ThemePersistenceResult = ReturnType<
  (typeof import("../persistence/useThemePersistence"))["useThemePersistence"]
>;

export type UseThemeBuilderThemeState = {
  theme: Theme;
  status: string;
  toast: ToastState;
};

export type UseThemeBuilderReferenceState = {
  theme: Theme;
  discardPalette: () => void;
  loadReferenceJson: ReferenceThemeResult["loadReferenceJson"];
};

export type UseThemeBuilderHistoryState = Pick<
  ThemeHistoryResult,
  "history" | "future" | "undo" | "redo"
>;

export type UseThemeBuilderPreviewSession = Pick<
  ThemeHistoryResult,
  "setThemePreview" | "commitThemePreview"
> & {
  isPreviewActive?: boolean;
};

export type UseThemeBuilderPinState = Pick<PinsResult, "pinCurrent" | "applyPin" | "removePin"> & {
  items: Theme[];
};

export type UseThemeBuilderMutationState = ThemeMutationsResult;

export type UseThemeBuilderExportState = ThemeExportsResult;

type UseThemeBuilderMetricsState = Pick<ContrastMetricsResult, "contrastRatio" | "wcagLevel"> &
  Pick<ThemePerformanceResult, "initialLoadMs" | "lastThemeApplyMs">;

type UseThemeBuilderPersistenceState = ThemePersistenceResult;

export type UseThemeBuilderState = {
  themeState: UseThemeBuilderThemeState;
  invalidRecipeNotice?: {
    visible: boolean;
    dismiss: () => void;
  };
  portableSource: PortableSourceEditor;
  reference: UseThemeBuilderReferenceState;
  history: UseThemeBuilderHistoryState;
  previewSession: UseThemeBuilderPreviewSession;
  pins: UseThemeBuilderPinState;
  mutations: UseThemeBuilderMutationState;
  exports: UseThemeBuilderExportState;
  metrics: UseThemeBuilderMetricsState;
  persistence: UseThemeBuilderPersistenceState;
};
