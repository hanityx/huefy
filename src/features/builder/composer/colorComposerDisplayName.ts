import type { ThemeAppearance } from "@/shared/model/models";
import type { ColorComposerProps } from "@/features/builder/composer/ColorComposer.types";

const DARK_NAME_PATTERN = /\b(dark|night|dracula|dusk|carbon)\b|dark\+/i;
const LIGHT_NAME_PATTERN = /\b(light|day|daylight|morning|paper)\b/i;

export const getComposerDisplayName = (
  label: string | undefined,
  appearance: ThemeAppearance,
  t: ColorComposerProps["t"],
) => {
  if (!label) return t("composer.customColor");
  const impliesDark = DARK_NAME_PATTERN.test(label);
  const impliesLight = LIGHT_NAME_PATTERN.test(label);
  if (appearance === "light" && impliesDark && !impliesLight) {
    return t("composer.generatedLight");
  }
  if (appearance === "dark" && impliesLight && !impliesDark) {
    return t("composer.generatedDark");
  }
  return label;
};
