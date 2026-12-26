import { useCallback, useEffect, useMemo, useState } from "react";
import {
  findPreviewPreset,
  resolvePreviewLanguageForFileName,
  type PreviewPresetId,
  type PreviewPreset,
} from "@/shared/model/preview";
import type { TokenKey } from "@/shared/model/models";
import {
  loadPersistedPreviewState,
  persistPreviewState,
  resolvePreviewPresetDraft,
} from "@/app/preview/previewState";

export const usePreviewControls = () => {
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
    selectedPreviewPreset,
    selectedPreviewLanguage,
    setPreviewText,
    setActiveTokenKey,
    switchPreviewPreset,
    resetPreviewText,
  };
};
