import { isDarkColor } from "@/shared/domain/colorMath";
import { normalizeHexStrict } from "@/shared/model/hexUtils";

export const inferColorScheme = (background: string): "dark" | "light" =>
  isDarkColor(normalizeHexStrict(background) ?? "#000000") ? "dark" : "light";

export const hostColorScheme = (uiTheme: unknown) => {
  if (uiTheme === "vs" || uiTheme === "hc-light") return "light";
  if (uiTheme === "vs-dark" || uiTheme === "hc-black") return "dark";
  return undefined;
};
