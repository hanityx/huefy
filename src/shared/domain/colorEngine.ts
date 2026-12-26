// Keep the legacy import surface stable while the domain logic stays split by concern.
export type { OklchColor } from "@/shared/domain/colorMath";
export {
  adjustOklch,
  clampHue,
  enforceContrast,
  getContrastRatio,
  hexToOklch,
  hexToRgb01,
  isDarkColor,
  mutedForeground,
  normalizeHex,
  oklchDistance,
  oklchToHex,
  rgb01ToHex,
} from "@/shared/domain/colorMath";
export { applyGlobalAdjust } from "@/shared/domain/colorRandom";
export { autoFixThemeContrast, findMinimalContrastHex } from "@/shared/domain/wcagAutoFix";
export type { WcagTargetLevel } from "@/shared/domain/wcagAutoFix";
export {
  CRITICAL_SYNTAX_PAIRS,
  checkSyntaxColorConflicts,
} from "@/shared/domain/syntaxConflictCheck";
export { detectThemeAppearance, generatePairedTheme } from "@/shared/domain/themePairGenerator";
export {
  analyzeColorBlindConflicts,
  simulateColorBlindHex,
  simulateColorBlindTheme,
} from "@/shared/domain/colorBlindSim";
export type { ColorBlindMode } from "@/shared/domain/colorBlindSim";
