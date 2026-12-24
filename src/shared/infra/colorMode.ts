import { getRelativeLuminance as luminance, isDarkColor } from "@/shared/domain/colorMath";
import { normalizeHexStrict } from "@/shared/model/hexUtils";

// Preserve the export contract: accept RGB and RRGGBB, not CSS names or alpha.
export const getRelativeLuminance = (input: string) =>
  luminance(normalizeHexStrict(input) ?? "#000000");

export const inferColorScheme = (background: string): "dark" | "light" =>
  isDarkColor(normalizeHexStrict(background) ?? "#000000") ? "dark" : "light";

export const hostColorScheme = (uiTheme: unknown) => {
  if (uiTheme === "vs" || uiTheme === "hc-light") return "light";
  if (uiTheme === "vs-dark" || uiTheme === "hc-black") return "dark";
  return undefined;
};
