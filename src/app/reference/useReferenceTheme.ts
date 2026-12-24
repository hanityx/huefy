import { useCallback } from "react";
import type { MessageKey } from "@/shared/model/i18n";
import type { Theme } from "@/shared/model/models";
import { parseChangedReferenceTheme } from "@/app/reference/referenceDraft";

type Translator = (key: MessageKey, params?: Record<string, string | number>) => string;

type UseReferenceThemeParams = {
  getReferenceTheme: () => Theme;
  setReferenceTheme: (original: Theme) => void;
  showToast: (message: string) => void;
  t: Translator;
};

export const useReferenceTheme = ({
  getReferenceTheme,
  setReferenceTheme,
  showToast,
  t,
}: UseReferenceThemeParams) => {
  const loadReferenceJson = useCallback(
    (raw: string) => {
      const theme = parseChangedReferenceTheme(raw, getReferenceTheme());
      if (!theme) return;
      setReferenceTheme(theme);
      showToast(t("toast.referenceImported"));
    },
    [getReferenceTheme, setReferenceTheme, showToast, t],
  );

  return {
    loadReferenceJson,
  };
};
