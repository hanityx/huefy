import type { Theme } from "@/shared/model/models";
import { cloneTheme, tokenKeys } from "@/shared/model/models";
import { oklchDistance } from "@/shared/domain/colorMath";
import {
  checkSyntaxColorConflicts,
  resolveRoleHex,
  type SyntaxConflictCheckOptions,
  type SyntaxConflictRole,
  type SyntaxConflictSeverity,
} from "@/shared/domain/syntaxConflictCheck";

export type ColorBlindMode = "none" | "protanopia" | "deuteranopia" | "tritanopia";
export type ActiveColorBlindMode = Exclude<ColorBlindMode, "none">;

type ColorBlindConflict = {
  roleA: SyntaxConflictRole;
  roleB: SyntaxConflictRole;
  originalHexA: string;
  originalHexB: string;
  simulatedHexA: string;
  simulatedHexB: string;
  originalDistance: number;
  simulatedDistance: number;
  severity: SyntaxConflictSeverity;
  collapsedByCvd: boolean;
  reason: string;
};

export type ColorBlindConflictReport = {
  mode: ActiveColorBlindMode;
  conflicts: ColorBlindConflict[];
  hasHighSeverity: boolean;
  pairCountChecked: number;
};

type Matrix3x3 = readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
];

/**
 * Machado, Oliveira & Fernandes (2009) full dichromacy (severity 1.0)
 * linearized sRGB simulation matrices derived from LMS cone fundamentals.
 * Each row sums to 1.0 so neutral grays (#000000..#ffffff) remain invariant.
 */
const CVD_LINEAR_MATRICES: Readonly<Record<ActiveColorBlindMode, Matrix3x3>> = Object.freeze({
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
});

const clamp01 = (value: number) => Math.min(Math.max(value, 0), 1);

const srgbToLinear = (channel: number): number =>
  channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);

const linearToSrgb = (channel: number): number => {
  const clamped = clamp01(channel);
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
};

const parseHexRgb01 = (input: string): [number, number, number] | null => {
  const trimmed = input.trim();
  const raw = trimmed.startsWith("#") ? trimmed.slice(1) : trimmed;

  let hex6: string;
  if (/^[\da-fA-F]{6}$/.test(raw)) {
    hex6 = raw.toLowerCase();
  } else if (/^[\da-fA-F]{3}$/.test(raw)) {
    hex6 = raw
      .split("")
      .map((ch) => ch + ch)
      .join("")
      .toLowerCase();
  } else {
    return null;
  }

  const r = parseInt(hex6.slice(0, 2), 16) / 255;
  const g = parseInt(hex6.slice(2, 4), 16) / 255;
  const b = parseInt(hex6.slice(4, 6), 16) / 255;
  return [r, g, b];
};

const formatRgb01Hex = (r: number, g: number, b: number): string => {
  const toByte = (channel: number) =>
    Math.round(clamp01(channel) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
};

/**
 * Simulates how a hex color appears under the given color vision deficiency mode
 * using linearized sRGB -> LMS-derived Machado (2009) matrices.
 */
export const simulateColorBlindHex = (hex: string, mode: ColorBlindMode): string => {
  const parsed = parseHexRgb01(hex);
  if (!parsed) return hex;

  const [r, g, b] = parsed;
  if (mode === "none") {
    return formatRgb01Hex(r, g, b);
  }

  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const [row0, row1, row2] = CVD_LINEAR_MATRICES[mode];

  const simR = linearToSrgb(row0[0] * lr + row0[1] * lg + row0[2] * lb);
  const simG = linearToSrgb(row1[0] * lr + row1[1] * lg + row1[2] * lb);
  const simB = linearToSrgb(row2[0] * lr + row2[1] * lg + row2[2] * lb);

  return formatRgb01Hex(simR, simG, simB);
};

/**
 * Returns an immutable copy of `theme` with all UI and syntax colors simulated
 * under the requested color vision deficiency mode.
 */
export const simulateColorBlindTheme = (theme: Theme, mode: ColorBlindMode): Theme => {
  const next = cloneTheme(theme);
  if (mode === "none") {
    return next;
  }

  next.ui = {
    background: simulateColorBlindHex(theme.ui.background, mode),
    foreground: simulateColorBlindHex(theme.ui.foreground, mode),
    selection: simulateColorBlindHex(theme.ui.selection, mode),
    activeLine: simulateColorBlindHex(theme.ui.activeLine, mode),
  };

  for (const key of tokenKeys) {
    next.tokens[key] = {
      ...theme.tokens[key],
      color: simulateColorBlindHex(theme.tokens[key].color, mode),
    };
  }

  return next;
};

const CVD_COLLAPSE_DELTA = 0.025;

/**
 * Analyzes syntax color pairs that become indistinguishable under the given CVD mode.
 */
export const analyzeColorBlindConflicts = (
  theme: Theme,
  mode: ActiveColorBlindMode,
  options: SyntaxConflictCheckOptions = {},
): ColorBlindConflictReport => {
  const simulatedTheme = simulateColorBlindTheme(theme, mode);
  const report = checkSyntaxColorConflicts(simulatedTheme, options);

  const conflicts: ColorBlindConflict[] = report.conflicts.map((item) => {
    const originalHexA = resolveRoleHex(theme, item.roleA);
    const originalHexB = resolveRoleHex(theme, item.roleB);
    const rawOriginalDistance = oklchDistance(originalHexA, originalHexB);
    const collapsedByCvd = rawOriginalDistance - item.distance > CVD_COLLAPSE_DELTA;

    return {
      roleA: item.roleA,
      roleB: item.roleB,
      originalHexA,
      originalHexB,
      simulatedHexA: item.hexA,
      simulatedHexB: item.hexB,
      originalDistance: Number(rawOriginalDistance.toFixed(4)),
      simulatedDistance: item.distance,
      severity: item.severity,
      collapsedByCvd,
      reason: collapsedByCvd
        ? `Under ${mode}, ${item.roleA} and ${item.roleB} collapse into near-identical tones.`
        : item.reason,
    };
  });

  return {
    mode,
    conflicts,
    hasHighSeverity: report.hasHighSeverity,
    pairCountChecked: report.pairCountChecked,
  };
};
