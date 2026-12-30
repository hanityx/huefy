import { useCallback } from "react";
import { withLockedRoles, type Theme, type ThemeRole } from "@/shared/model/models";
import type { ThemeMutationInput } from "@/app/history/useThemeHistory";
import {
  buildPopularThemePatch,
  buildTokenColorThemePatch,
  buildTypographyThemePatch,
  buildUiColorThemePatch,
} from "@/app/mutations/themeMutationHelpers";
import {
  getPopularThemeAppliedStatus,
  type ThemeMutationTranslator,
} from "@/app/mutations/themeMutationStatus";

type UseThemeMutationsParams = {
  pushHistory: (next: ThemeMutationInput) => void;
  pushSource: (next: ThemeMutationInput) => void;
  showToast: (message: string) => void;
  t: ThemeMutationTranslator;
};

export const useThemeMutations = ({
  pushHistory,
  pushSource,
  showToast,
  t,
}: UseThemeMutationsParams) => {
  // Keep this hook focused on history wiring; patch building and status copy stay pure.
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

  const setLockedRoles = useCallback(
    (roles: readonly ThemeRole[]) => {
      pushHistory((current) => withLockedRoles(current, roles));
    },
    [pushHistory],
  );

  const applyPopularTheme = useCallback(
    (raw: string, label: string) => {
      pushSource((current) => buildPopularThemePatch(current, raw, label));
      showToast(getPopularThemeAppliedStatus(t, label));
    },
    [pushSource, showToast, t],
  );

  return {
    setUiColor,
    setTokenColor,
    setTypographyValue,
    setLockedRoles,
    applyPopularTheme,
  };
};
