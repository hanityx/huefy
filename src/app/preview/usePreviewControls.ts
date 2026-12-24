import { useCallback, useEffect, useMemo, useState } from "react";
import type { ComposerPalette } from "@/shared/domain/composerPalette";
import {
  findPreviewPreset,
  resolvePreviewLanguageForFileName,
  type PreviewPresetId,
  type PreviewPreset,
} from "@/shared/model/preview";
import {
  appearanceHint,
  defaultTheme,
  withPaletteBase,
  withoutPortableSource,
  type Theme,
  type TokenKey,
} from "@/shared/model/models";
import { recipeToPalette, type ThemeRecipe } from "@/shared/domain/themeRecipe";
import {
  loadPersistedPreviewState,
  persistPreviewState,
  resolvePreviewPresetDraft,
} from "@/app/preview/previewState";
import {
  buildPreviewPaletteThemePatch,
  buildPreviewTokenThemePatch,
  buildPreviewUiThemePatch,
} from "@/app/preview/previewThemePatch";

type UsePreviewControlsParams = {
  setThemePreview: (buildNextTheme: (current: Theme) => Theme) => void;
};

export const usePreviewControls = ({ setThemePreview }: UsePreviewControlsParams) => {
  const [initialPreviewState] = useState(loadPersistedPreviewState);
  const [previewPresetId, setPreviewPresetId] = useState<PreviewPresetId>(
    initialPreviewState.presetId,
  );
  const [previewFileName, setPreviewFileName] = useState(initialPreviewState.fileName);
  const [previewText, setPreviewText] = useState(initialPreviewState.text);
  const [activeTokenKey, setActiveTokenKey] = useState<TokenKey>(
    initialPreviewState.activeTokenKey,
  );

  const selectedPreviewPreset = useMemo<PreviewPreset>(
    () => findPreviewPreset(previewPresetId),
    [previewPresetId],
  );

  const selectedPreviewLanguage = useMemo(
    () => resolvePreviewLanguageForFileName(previewFileName, selectedPreviewPreset.language),
    [previewFileName, selectedPreviewPreset.language],
  );

  const switchPreviewPreset = useCallback((nextPresetId: PreviewPresetId) => {
    const nextDraft = resolvePreviewPresetDraft(nextPresetId);
    setPreviewPresetId(nextDraft.presetId);
    setPreviewFileName(nextDraft.fileName);
    setPreviewText(nextDraft.text);
  }, []);

  const resetPreviewText = useCallback(() => {
    setPreviewText(selectedPreviewPreset.code);
  }, [selectedPreviewPreset.code]);

  const previewUiColor = useCallback(
    (key: keyof Theme["ui"], color: string) => {
      setThemePreview((current) => buildPreviewUiThemePatch(current, key, color));
    },
    [setThemePreview],
  );

  const previewTokenColor = useCallback(
    (key: TokenKey, color: string) => {
      setThemePreview((current) => buildPreviewTokenThemePatch(current, key, color));
    },
    [setThemePreview],
  );

  const previewPalette = useCallback(
    (palette: ComposerPalette, source?: ThemeRecipe) => {
      setThemePreview((draft) => {
        if (!source) return buildPreviewPaletteThemePatch(draft, palette);
        // The link replaces the source, not the user's typography. Keep the previous
        // draft (including legacy locks) untouched in the existing Undo transaction.
        const clean = withoutPortableSource(draft);
        delete clean.meta.pinId;
        for (const token of Object.values(clean.tokens)) delete token.locked;
        clean.name = source.name?.trim() || defaultTheme.name;
        const sourcePalette = recipeToPalette(source);
        clean.appearanceHint = appearanceHint(source.appearance, sourcePalette.background);
        const original = buildPreviewPaletteThemePatch(clean, sourcePalette);
        return withPaletteBase(buildPreviewPaletteThemePatch(clean, palette), original);
      });
    },
    [setThemePreview],
  );

  const [previewSaveError, setPreviewSaveError] = useState(false);
  const savePreview = useCallback(() => {
    const saved = persistPreviewState(
      previewPresetId,
      previewFileName,
      previewText,
      activeTokenKey,
    );
    // Persist synchronously even on a final keystroke; deliver feedback after commit.
    queueMicrotask(() => setPreviewSaveError(!saved));
  }, [previewPresetId, previewFileName, previewText, activeTokenKey]);

  useEffect(savePreview, [savePreview]);

  return {
    previewSaveError,
    savePreview,
    previewPresetId,
    previewFileName,
    previewText,
    activeTokenKey,
    selectedPreviewPreset,
    selectedPreviewLanguage,
    setPreviewText,
    setActiveTokenKey,
    switchPreviewPreset,
    resetPreviewText,
    previewUiColor,
    previewTokenColor,
    previewPalette,
  };
};
