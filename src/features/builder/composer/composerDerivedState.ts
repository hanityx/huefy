import type { CSSProperties } from "react";
import { formatContrastRatio } from "@/shared/domain/wcagAutoFix";
import type { ComposerPalette } from "@/shared/domain/composerPalette";
import type { RecipeRole } from "@/shared/domain/themeRecipe";
import type { MessageKey } from "@/shared/model/i18n";
import { tokenKeys, type ThemeAppearance } from "@/shared/model/models";
import {
  getCandidateDisplayName,
  getColorChips,
  getWcagMilestone,
  wcagContrast,
} from "@/features/builder/composer/colorComposerLogic";
import type { useComposerPalette } from "@/features/builder/composer/useComposerPalette";

type DeckItem = ReturnType<typeof useComposerPalette>["deck"][number];
type Translator = (key: MessageKey, params?: Record<string, string | number>) => string;

type DeriveComposerRoleStateArgs = {
  activePalette: ComposerPalette;
  originalPalette?: ComposerPalette;
  selectedRole: RecipeRole | null;
  lockedColors: Partial<Record<RecipeRole, string>>;
  deck: readonly DeckItem[];
  seed: number;
  appearance: ThemeAppearance;
  t: Translator;
};

export function deriveComposerRoleState({
  activePalette,
  originalPalette,
  selectedRole,
  lockedColors,
  deck,
  seed,
  appearance,
  t,
}: DeriveComposerRoleStateArgs) {
  const colorChips = getColorChips(activePalette, t);
  // All uses a real, unlocked color as its reference, never a fifteenth swatch.
  const unlockedCount = colorChips.length - Object.keys(lockedColors).length;
  const allLocked = unlockedCount === 0;
  const allRoles = selectedRole === null && !allLocked;
  const activeRoleKey =
    selectedRole ??
    tokenKeys.find((key) => !lockedColors[key]) ??
    colorChips.find(({ key }) => !lockedColors[key])?.key ??
    "keyword";
  const activeRoleIndex = colorChips.findIndex(({ key }) => key === activeRoleKey);
  const activeRoleLabel = colorChips[activeRoleIndex].label;
  const activeRoleHex = activePalette[activeRoleKey].toUpperCase();
  const originalHex = originalPalette?.[activeRoleKey];
  const activeRoleLocked = Boolean(lockedColors[activeRoleKey]);
  const scopeLabel = allRoles ? t("composer.allRoles") : activeRoleLabel;
  const rolesCaption = allRoles
    ? `${scopeLabel} · ${unlockedCount} / ${colorChips.length}`
    : `${activeRoleLabel} · ${activeRoleIndex + 1} / ${colorChips.length}${
        activeRoleLocked ? t("composer.lockedSuffix") : ""
      }`;

  const contrastTarget =
    activeRoleKey === "background" ||
    activeRoleKey === "selection" ||
    activeRoleKey === "activeLine"
      ? activePalette.foreground
      : activePalette.background;
  const contrastRatio = wcagContrast(activeRoleHex, contrastTarget);
  const wcagLevel = getWcagMilestone(contrastRatio);
  const contrastLabel = formatContrastRatio(contrastRatio);

  const activeDeckIndex = deck.findIndex((item) => item.seed === seed);
  const displayDeckIndex = activeDeckIndex >= 0 ? activeDeckIndex : 0;
  const activeCandidate = deck[displayDeckIndex];
  const candidateCaption = activeCandidate
    ? t("composer.candidateProgress", {
        name: getCandidateDisplayName(activeCandidate.hue, appearance),
        index: displayDeckIndex + 1,
        total: deck.length,
      })
    : null;

  return {
    colorChips,
    allLocked,
    allRoles,
    activeRoleKey,
    activeRoleLabel,
    activeRoleHex,
    originalHex,
    activeRoleLocked,
    scopeLabel,
    rolesCaption,
    wcagLevel,
    contrastLabel,
    displayDeckIndex,
    candidateCaption,
  };
}

export type ComposerRoleState = ReturnType<typeof deriveComposerRoleState>;

export function buildComposerCssVars(
  orb: { x: number; y: number },
  hueLabel: number,
  activeRoleHex: string,
  palette: ComposerPalette,
): CSSProperties {
  return {
    "--composer-x": `${orb.x}%`,
    "--composer-y": `${orb.y}%`,
    "--composer-a": activeRoleHex,
    "--composer-a-h": `${hueLabel}`,
    "--composer-b": palette.function,
    "--composer-c": palette.string,
    "--composer-d": palette.type,
    "--composer-bg": palette.background,
    "--composer-selection": palette.selection,
  } as CSSProperties;
}
