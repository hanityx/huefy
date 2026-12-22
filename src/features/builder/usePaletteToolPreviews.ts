import { useMemo } from "react";
import { detectThemeAppearance, generatePairedTheme } from "@/shared/domain/themePairGenerator";
import {
  autoFixThemeContrast,
  formatContrastRatio,
  type WcagTargetLevel,
} from "@/shared/domain/wcagAutoFix";
import type { RecipeRole } from "@/shared/domain/themeRecipe";
import type { MessageKey } from "@/shared/model/i18n";
import { areThemesColorEqual } from "@/shared/infra/vscodePayload";
import type { Theme } from "@/shared/model/models";

export const buildPaletteToolPreviews = (
  theme: Theme,
  wcagTarget: WcagTargetLevel,
  lockedRoles?: readonly RecipeRole[],
) => {
  const preview = autoFixThemeContrast(theme, {
    level: wcagTarget,
    respectLocks: true,
    lockedRoles,
  });
  const fixes = preview.fixes.filter((fix) => fix.changed);
  const appearance = detectThemeAppearance(theme) === "dark" ? "light" : "dark";
  const pairedTheme = lockedRoles?.includes("background")
    ? theme
    : generatePairedTheme(theme, appearance, { respectLocks: true, lockedRoles });
  return {
    contrast: { ...preview, fixes },
    pair: { appearance, theme: pairedTheme, hasChanges: !areThemesColorEqual(theme, pairedTheme) },
  } as const;
};

export type PaletteToolPreviews = ReturnType<typeof buildPaletteToolPreviews>;

export function describeContrastToolsState(
  contrast: PaletteToolPreviews["contrast"],
  t: (key: MessageKey, params?: Record<string, string | number>) => string,
) {
  const { targetLevel: level, targetRatio, lockedFailingCount } = contrast;
  const target = targetRatio.toFixed(1);
  const count = contrast.fixes.length;
  const canApply = count > 0;
  let buttonLabel = canApply
    ? t(count === 1 ? "studio.toolsFixRole" : "studio.toolsFixRoles", { count })
    : t("studio.toolsAllPassBtn");
  let statusMessage: string | null = null;

  if (!contrast.targetAchievable) {
    const max = formatContrastRatio(contrast.maxAchievableRatio, targetRatio);
    statusMessage = t("studio.toolsContrastUnreachable", { level, target, max });
    buttonLabel = canApply
      ? t("studio.toolsContrastMaxRolesBtn", { max, count })
      : t("studio.toolsContrastUnreachableBtn", { max, level });
  } else if (lockedFailingCount > 0) {
    statusMessage = t("studio.toolsContrastLockedBlocked", {
      count: lockedFailingCount,
      level,
      target,
    });
    if (!canApply)
      buttonLabel = t("studio.toolsContrastLockedBtn", { count: lockedFailingCount, level });
  } else if (!canApply) {
    statusMessage = t("studio.toolsContrastAllPass", { level: `${level} (${target}:1)` });
  }
  return {
    canApply,
    statusMessage,
    statusTone: contrast.allPass ? "pass" : "fail",
    buttonLabel,
  };
}

export function usePaletteToolPreviews(
  theme: Theme,
  wcagTarget: WcagTargetLevel,
  lockedRoles?: readonly RecipeRole[],
) {
  return useMemo(
    () => buildPaletteToolPreviews(theme, wcagTarget, lockedRoles),
    [theme, wcagTarget, lockedRoles],
  );
}
