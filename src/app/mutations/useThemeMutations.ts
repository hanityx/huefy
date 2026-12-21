import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { Theme } from "@/shared/model/models";
import type { ThemeMutationInput } from "@/app/history/history";
import {
  buildGlobalAdjustThemePatch,
  buildPopularThemePatch,
  buildTokenColorThemePatch,
  buildTypographyThemePatch,
  buildUiColorThemePatch,
} from "@/app/mutations/themeMutationHelpers";
import {
  getGlobalAdjustStatus,
  getPopularThemeAppliedStatus,
  type ThemeMutationTranslator,
} from "@/app/mutations/themeMutationStatus";

type UseThemeMutationsParams = {
  pushHistory: (next: ThemeMutationInput) => void;
  pushSource: (next: ThemeMutationInput) => void;
  setStatus: Dispatch<SetStateAction<string>>;
  showToast: (message: string) => void;
  t: ThemeMutationTranslator;
};

export const useThemeMutations = ({
  pushHistory,
  pushSource,
  setStatus,
  showToast,
  t,
}: UseThemeMutationsParams) => {
  // Keep this hook focused on history wiring; patch building and status copy stay pure.
  const publishStatus = useCallback(
    (message: string) => {
      setStatus(message);
      showToast(message);
    },
    [setStatus, showToast],
  );

  const setUiColor = useCallback(
    (key: keyof Theme["ui"], color: string) => {
      pushHistory((current) => buildUiColorThemePatch(current, key, color));
    },
    [pushHistory],
  );

  const setTokenColor = useCallback(
    (key: keyof Theme["tokens"], color: string) => {
      pushHistory((current) => buildTokenColorThemePatch(current, key, color));
    },
    [pushHistory],
  );

  const setTypographyValue = useCallback(
    <Key extends keyof Theme["typography"]>(key: Key, value: Theme["typography"][Key]) => {
      pushHistory((current) => buildTypographyThemePatch(current, key, value));
    },
    [pushHistory],
  );

  const runGlobalAdjust = useCallback(
    (mode: "vivid" | "soft") => {
      pushHistory((current) => buildGlobalAdjustThemePatch(current, mode));
      publishStatus(getGlobalAdjustStatus(t, mode));
    },
    [publishStatus, pushHistory, t],
  );

  const applyPopularTheme = useCallback(
    (raw: string, label: string) => {
      pushSource((current) => buildPopularThemePatch(current, raw, label));
      publishStatus(getPopularThemeAppliedStatus(t, label));
    },
    [publishStatus, pushSource, t],
  );

  return {
    setUiColor,
    setTokenColor,
    setTypographyValue,
    runGlobalAdjust,
    applyPopularTheme,
  };
};
