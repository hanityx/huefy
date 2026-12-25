import { usePortableThemeSource } from "@/app/builder/usePortableThemeSource";
import { useCallback, useMemo, useState } from "react";
import { useContrastMetrics } from "@/app/metrics/useContrastMetrics";
import { useThemeExports } from "@/app/exports/useThemeExports";
import { useThemeHistory } from "@/app/history/useThemeHistory";
import { useThemeMutations } from "@/app/mutations/useThemeMutations";
import { useThemePersistence } from "@/app/persistence/useThemePersistence";
import { usePins } from "@/app/pins/usePins";
import { useThemePerformance } from "@/app/metrics/useThemePerformance";
import { useReferenceTheme } from "@/app/reference/useReferenceTheme";
import { useUndoRedoHotkeys } from "@/shared/ui/useUndoRedoHotkeys";
import type { Translator } from "@/app/panel/usePanelComposition.types";
import { useToast } from "@/shared/ui/useToast";
import type { UseThemeBuilderState } from "@/app/builder/useThemeBuilder.types";
import { clearActiveRemixFromLocation } from "@/features/builder/colorComposerRecipe";
import type { ThemeMutationInput } from "@/app/history/history";
import { parseEncodedRecipe } from "@/shared/domain/themeRecipe";
import { loadPins, loadPortableSourceBaseline, loadTheme } from "@/shared/infra/storage";
import { defaultTheme, tokenKeys, withPaletteBase, type Theme } from "@/shared/model/models";
import { type MessageKey } from "@/shared/model/i18n";

const translateReadyStatus = (t: Translator) => t("status.ready" satisfies MessageKey);

export const useThemeBuilder = (t: Translator): UseThemeBuilderState => {
  const [invalidRecipeVisible, setInvalidRecipeVisible] = useState(() => {
    if (typeof window === "undefined") return false;
    const raw = new URLSearchParams(window.location.search).get("recipe");
    return raw !== null && !parseEncodedRecipe(raw.trim());
  });
  const [saved] = useState(() => loadTheme(defaultTheme));
  const [theme, setTheme] = useState<Theme>(() => {
    if (saved.meta.paletteBase) return saved;
    const id = saved.meta.portableSource?.id;
    return withPaletteBase(saved, (id && loadPortableSourceBaseline(id)) || saved);
  });
  const dismissInvalidRecipe = useCallback(() => {
    setInvalidRecipeVisible(false);
    clearActiveRemixFromLocation();
  }, []);
  const referenceTheme = useMemo(() => ({ ...theme, ...theme.meta.paletteBase }), [theme]);
  const [pins, setPins] = useState<Theme[]>(() => loadPins());
  const ready = translateReadyStatus(t);
  const [previousReady, setPreviousReady] = useState(ready);
  const [status, setStatus] = useState(ready);
  if (previousReady !== ready) {
    setPreviousReady(ready);
    setStatus(ready);
  }
  const { toast, showToast } = useToast();
  const {
    copyConfig,
    exportThemeJson,
    exportIterm2,
    exportWindowsTerminal,
    exportAlacritty,
    exportKitty,
    exportTerminalBundle,
    exportGhostty,
    exportCmux,
    exportJetBrains,
    exportNvim,
    exportNvimInstaller,
    exportTarget,
  } = useThemeExports({
    theme,
    t,
    showToast,
    setStatus,
  });
  const { initialLoadMs, lastThemeApplyMs, markThemeMutationStart } = useThemePerformance(theme);
  const {
    history,
    future,
    isPreviewActive,
    getLatestTheme,
    pushHistory,
    setThemePreview,
    commitThemePreview,
    undo,
    redo,
  } = useThemeHistory({
    theme,
    setTheme,
    onThemeMutationStart: markThemeMutationStart,
    setStatus,
    showToast,
    t,
  });
  const pushSource = useCallback(
    (next: ThemeMutationInput) => {
      dismissInvalidRecipe();
      pushHistory(next);
    },
    [dismissInvalidRecipe, pushHistory],
  );
  const showOriginal = useCallback((original: Theme) => {
    setTheme((current) => withPaletteBase(current, original));
  }, []);
  // Reset the same colors shown in Original, as one undoable edit. A reset
  // neither replaces the source document nor changes typography or locks.
  const discardPalette = useCallback(() => {
    pushHistory((draft) => {
      draft.ui = { ...referenceTheme.ui };
      for (const key of tokenKeys) {
        draft.tokens[key].color = referenceTheme.tokens[key].color;
      }
      const source = draft.meta.portableSource;
      if (source) draft.meta.portableSource = { id: source.id, edits: {} };
      return draft;
    });
  }, [pushHistory, referenceTheme]);
  const portableSource = usePortableThemeSource({ theme, pushTheme: pushSource, showOriginal });
  const { loadReferenceJson } = useReferenceTheme({
    getReferenceTheme: getLatestTheme,
    setReferenceTheme: showOriginal,
    showToast,
    t,
  });
  const { pinApplication, pinCurrent, applyPin, removePin } = usePins({
    theme,
    pins,
    setPins,
    pushHistory: pushSource,
    setStatus,
    showToast,
    t,
  });
  const { setUiColor, setTokenColor, setTypographyValue, runGlobalAdjust, applyPopularTheme } =
    useThemeMutations({
      pushHistory,
      pushSource,
      setStatus,
      showToast,
      t,
    });

  const persistence = useThemePersistence({
    initial: saved,
    theme,
    setPins,
    pinApplication,
    pauseThemePersistence: isPreviewActive,
  });

  useUndoRedoHotkeys({ onUndo: undo, onRedo: redo });

  const { contrastRatio, wcagLevel } = useContrastMetrics(theme);

  const themeState = {
    theme,
    status,
    toast,
  };

  const reference = {
    theme: referenceTheme,
    discardPalette,
    loadReferenceJson,
  };

  const historyState = {
    history,
    future,
    undo,
    redo,
  };

  const previewSession = {
    isPreviewActive,
    setThemePreview,
    commitThemePreview,
  };

  const pinState = {
    items: pins,
    pinCurrent,
    applyPin,
    removePin,
  };

  const mutations = {
    setUiColor,
    setTokenColor,
    setTypographyValue,
    runGlobalAdjust,
    applyPopularTheme,
  };

  const exportActions = {
    copyConfig,
    exportThemeJson,
    exportIterm2,
    exportWindowsTerminal,
    exportAlacritty,
    exportKitty,
    exportTerminalBundle,
    exportGhostty,
    exportCmux,
    exportJetBrains,
    exportNvim,
    exportNvimInstaller,
    exportTarget,
  };

  const metrics = {
    contrastRatio,
    wcagLevel,
    initialLoadMs,
    lastThemeApplyMs,
  };

  return {
    themeState,
    invalidRecipeNotice: {
      visible: invalidRecipeVisible,
      dismiss: dismissInvalidRecipe,
    },
    portableSource,
    reference,
    history: historyState,
    previewSession,
    pins: pinState,
    mutations,
    exports: exportActions,
    metrics,
    persistence,
  };
};
