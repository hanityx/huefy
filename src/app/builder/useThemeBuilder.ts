import { usePortableThemeSource } from "@/app/builder/usePortableThemeSource";
import { useCallback, useMemo, useState } from "react";
import { useThemeExports } from "@/app/exports/useThemeExports";
import {
  resumeHistory,
  useThemeHistory,
  type ThemeMutationInput,
} from "@/app/history/useThemeHistory";
import { useThemeMutations } from "@/app/mutations/useThemeMutations";
import { useThemePersistence } from "@/app/persistence/useThemePersistence";
import { usePins } from "@/app/pins/usePins";
import {
  buildPreviewPaletteThemePatch,
  buildPreviewRemixThemePatch,
} from "@/app/preview/previewThemePatch";
import { useReferenceTheme } from "@/app/reference/useReferenceTheme";
import { useUndoRedoHotkeys } from "@/shared/ui/useUndoRedoHotkeys";
import { useToast } from "@/shared/ui/useToast";
import { clearActiveRemixFromLocation } from "@/features/builder/composer/colorComposerRecipe";
import type { ComposerPalette } from "@/shared/domain/composerPalette";
import { parseEncodedRecipe, type ThemeRecipe } from "@/shared/domain/themeRecipe";
import {
  loadPins,
  loadPortableSourceBaseline,
  loadPreviousDraft,
  loadTheme,
} from "@/shared/infra/storage";
import {
  defaultTheme,
  tokenKeys,
  withPaletteBase,
  type Theme,
  type ThemeRole,
} from "@/shared/model/models";
import { type MessageKey } from "@/shared/model/i18n";

type Translator = (key: MessageKey, params?: Record<string, string | number>) => string;

export const useThemeBuilder = (t: Translator) => {
  const [invalidRecipeVisible, setInvalidRecipeVisible] = useState(() => {
    if (typeof window === "undefined") return false;
    const raw = new URLSearchParams(window.location.search).get("recipe");
    return raw !== null && !parseEncodedRecipe(raw.trim());
  });
  const [saved] = useState(() => loadTheme(defaultTheme));
  const dismissInvalidRecipe = useCallback(() => {
    setInvalidRecipeVisible(false);
    clearActiveRemixFromLocation();
  }, []);
  const [pins, setPins] = useState<Theme[]>(() => loadPins());
  const { toast, showToast } = useToast();
  const history = useThemeHistory({
    initial: () => {
      const id = saved.meta.portableSource?.id;
      const draft = saved.meta.paletteBase
        ? saved
        : withPaletteBase(saved, (id && loadPortableSourceBaseline(id)) || saved);
      const prev = loadPreviousDraft();
      return resumeHistory(draft, prev && (prev.meta.paletteBase ? prev : withPaletteBase(prev)));
    },
    showToast,
    t,
  });
  const { theme, pushHistory, replaceTheme } = history;
  const referenceTheme = useMemo(() => ({ ...theme, ...theme.meta.paletteBase }), [theme]);
  const exports = useThemeExports({ theme, t, showToast });
  const pushSource = useCallback(
    (next: ThemeMutationInput) => {
      dismissInvalidRecipe();
      pushHistory(next);
    },
    [dismissInvalidRecipe, pushHistory],
  );
  const showOriginal = useCallback(
    (original: Theme) => replaceTheme((current) => withPaletteBase(current, original)),
    [replaceTheme],
  );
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
    getReferenceTheme: history.getLatestTheme,
    setReferenceTheme: showOriginal,
    showToast,
    t,
  });
  const { pinApplication, pinCurrent, applyPin, removePin } = usePins({
    theme,
    pins,
    setPins,
    pushHistory: pushSource,
    showToast,
    t,
  });
  const { getLatestTheme, setThemePreview } = history;
  const [linkApplication, setLinkApplication] = useState(0);
  const previewPalette = useCallback(
    (palette: ComposerPalette, source?: ThemeRecipe, lockedRoles?: readonly ThemeRole[]) => {
      const before = getLatestTheme();
      setThemePreview((draft) =>
        source
          ? buildPreviewRemixThemePatch(draft, palette, source, lockedRoles)
          : buildPreviewPaletteThemePatch(draft, palette),
      );
      // Opening a link again replaces the edits made on top of it.
      if (source && getLatestTheme() !== before) setLinkApplication((count) => count + 1);
    },
    [getLatestTheme, setThemePreview],
  );
  const mutations = useThemeMutations({
    pushHistory,
    pushSource,
    showToast,
    t,
  });

  const persistence = useThemePersistence({
    initial: saved,
    theme,
    setPins,
    replacements: pinApplication + linkApplication,
    pauseThemePersistence: history.isPreviewActive,
  });

  useUndoRedoHotkeys({ onUndo: history.undo, onRedo: history.redo });

  return {
    themeState: {
      theme,
      toast,
    },
    invalidRecipeNotice: {
      visible: invalidRecipeVisible,
      dismiss: dismissInvalidRecipe,
    },
    portableSource,
    reference: {
      theme: referenceTheme,
      discardPalette,
      loadReferenceJson,
    },
    history: {
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      undo: history.undo,
      redo: history.redo,
    },
    previewSession: {
      isPreviewActive: history.isPreviewActive,
      previewPalette,
      commitThemePreview: history.commitThemePreview,
    },
    pins: {
      items: pins,
      pinCurrent,
      applyPin,
      removePin,
    },
    mutations,
    exports,
    persistence,
  };
};
