/**
 * Shared utilities for terminal exporters.
 * Hex normalization, XML escaping, contrasting cursor text, and RGB float conversion.
 */
import { converter, parse } from "culori";
import { getContrastRatio, normalizeHex } from "@/shared/domain/colorMath";

const toRgb = converter("rgb");

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** Normalize any color input to lowercase 6-digit #rrggbb hex. */
export const normalizeTerminalHex = (value: string, fallback: string): string =>
  normalizeHex(value, fallback);

/**
 * Pick readable text color underneath a block cursor.
 * Uses background normally, falling back to high-contrast white/black when cursor == background.
 */
export const pickContrastingCursorText = (cursorHex: string, backgroundHex: string): string => {
  const safeCursor = normalizeHex(cursorHex, "#dfe8f5");
  const safeBg = normalizeHex(backgroundHex, "#0b1221");
  if (safeBg !== safeCursor && getContrastRatio(safeBg, safeCursor) >= 3) {
    return safeBg;
  }
  const whiteContrast = getContrastRatio("#ffffff", safeCursor);
  const blackContrast = getContrastRatio("#000000", safeCursor);
  return whiteContrast >= blackContrast ? "#ffffff" : "#000000";
};

/** Convert hex to clamped sRGB floats (0–1) for iTerm2 plist format. */
export const hexToRgbFloats = (
  hex: string,
  fallback = "#000000",
): { r: number; g: number; b: number } => {
  const safeHex = normalizeHex(hex, fallback);
  const rgb = toRgb(parse(safeHex));
  return {
    r: Math.round(clamp01(rgb?.r ?? 0) * 1e6) / 1e6,
    g: Math.round(clamp01(rgb?.g ?? 0) * 1e6) / 1e6,
    b: Math.round(clamp01(rgb?.b ?? 0) * 1e6) / 1e6,
  };
};

/** Escape XML special characters for plist keys/values. */
export const escapePlistXml = (input: string): string =>
  input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const replaceControlChars = (input: string, replacement: string): string => {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      out += replacement;
    } else if (code === 0xfffe || code === 0xffff) {
      continue;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += input[i] + input[i + 1];
        i += 1;
      } else {
        out += "\uFFFD";
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out += "\uFFFD";
    } else {
      out += input[i];
    }
  }
  return out;
};

/** Collapse user-facing labels into a single safe comment line for config headers. */
export const toSingleLineCommentLabel = (label: string | null | undefined): string =>
  replaceControlChars(label ?? "", " ")
    .replace(/\s+/g, " ")
    .trim();
