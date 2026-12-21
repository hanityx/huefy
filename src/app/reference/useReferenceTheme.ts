import { useCallback } from "react";
import type { MessageKey } from "@/shared/model/i18n";
import type { Theme } from "@/shared/model/models";
import { decideReferenceDraftApply } from "@/app/reference/referenceDraft";

type Translator = (key: MessageKey, params?: Record<string, string | number>) => string;

type UseReferenceThemeParams = {
  getReferenceTheme: () => Theme;
  setReferenceTheme: (original: Theme) => void;
  showToast: (message: string) => void;
  t: Translator;
};

type TextReadableFile = Pick<File, "text">;

export const readReferenceTextFromFile = async (file: TextReadableFile | null) => {
  if (!file) return undefined;
  try {
    return await file.text();
  } catch {
    return null;
  }
};

export const useReferenceTheme = ({
  getReferenceTheme,
  setReferenceTheme,
  showToast,
  t,
}: UseReferenceThemeParams) => {
  const loadReferenceJson = useCallback(
    (raw: string) => {
      const decision = decideReferenceDraftApply(raw, getReferenceTheme());
      if (decision.error === "invalid_json" || !decision.shouldApply || !decision.parsed) {
        return;
      }

      setReferenceTheme(decision.parsed);
      showToast(t("toast.referenceImported"));
    },
    [getReferenceTheme, setReferenceTheme, showToast, t],
  );

  return {
    loadReferenceJson,
  };
};
