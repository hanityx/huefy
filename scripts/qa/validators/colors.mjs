export const HEX6_RE = /^#[0-9a-f]{6}$/i;
export const HEX6_OR_8_RE = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
export const RAW_HEX6_RE = /^[0-9a-f]{6}$/i;

export const normalizeHexLower = (value) => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (HEX6_RE.test(trimmed)) return trimmed.toLowerCase();
  if (/^0x[0-9a-f]{6}$/i.test(trimmed)) return `#${trimmed.slice(2).toLowerCase()}`;
  if (RAW_HEX6_RE.test(trimmed)) return `#${trimmed.toLowerCase()}`;
  return null;
};

const hexToRgb = (hex) => {
  const norm = normalizeHexLower(hex);
  if (!norm) return null;
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16),
  };
};

export const rgbFloatsToHex = (r, g, b) => {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n * 255)));
  const toHex = (n) => clamp(n).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
};

const srgbToLinear = (channel8) => {
  const c = channel8 / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

export const getWcagContrastRatio = (hexA, hexB) => {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return 0;
  const lum = (rgb) =>
    0.2126 * srgbToLinear(rgb.r) + 0.7152 * srgbToLinear(rgb.g) + 0.0722 * srgbToLinear(rgb.b);
  const l1 = lum(a);
  const l2 = lum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};

export const hexColorsMatch = (actual, expected, maxChannelDelta = 0) => {
  const a = hexToRgb(actual);
  const b = hexToRgb(expected);
  if (!a || !b) return false;
  return (
    Math.abs(a.r - b.r) <= maxChannelDelta &&
    Math.abs(a.g - b.g) <= maxChannelDelta &&
    Math.abs(a.b - b.b) <= maxChannelDelta
  );
};

export const buildExpectedTerminalPalette = (ansiPalette, selectionHex) => ({
  background: normalizeHexLower(ansiPalette.background),
  foreground: normalizeHexLower(ansiPalette.foreground),
  cursor: normalizeHexLower(ansiPalette.cursor),
  selectionBackground: normalizeHexLower(selectionHex),
  ansi: [
    normalizeHexLower(ansiPalette.black),
    normalizeHexLower(ansiPalette.red),
    normalizeHexLower(ansiPalette.green),
    normalizeHexLower(ansiPalette.yellow),
    normalizeHexLower(ansiPalette.blue),
    normalizeHexLower(ansiPalette.magenta),
    normalizeHexLower(ansiPalette.cyan),
    normalizeHexLower(ansiPalette.white),
    normalizeHexLower(ansiPalette.brightBlack),
    normalizeHexLower(ansiPalette.brightRed),
    normalizeHexLower(ansiPalette.brightGreen),
    normalizeHexLower(ansiPalette.brightYellow),
    normalizeHexLower(ansiPalette.brightBlue),
    normalizeHexLower(ansiPalette.brightMagenta),
    normalizeHexLower(ansiPalette.brightCyan),
    normalizeHexLower(ansiPalette.brightWhite),
  ],
});

export const assertExpectedPalette = (
  issues,
  label,
  parsed,
  expectedPalette,
  maxChannelDelta = 0,
) => {
  if (!expectedPalette) return;
  const check = (field, actual, expected) => {
    if (!expected) return;
    if (!actual || !hexColorsMatch(actual, expected, maxChannelDelta)) {
      issues.push(`${label}.${field} mismatch: actual=${actual ?? "missing"} expected=${expected}`);
    }
  };
  check("background", parsed.background, expectedPalette.background);
  check("foreground", parsed.foreground, expectedPalette.foreground);
  check("cursor", parsed.cursor, expectedPalette.cursor);
  check("selectionBackground", parsed.selectionBackground, expectedPalette.selectionBackground);
  if (Array.isArray(expectedPalette.ansi)) {
    for (let i = 0; i < 16; i += 1) {
      check(`ansi[${i}]`, parsed.ansi?.[i], expectedPalette.ansi[i]);
    }
  }
};

export const isValidSingleLineLabel = (value) => {
  if (typeof value !== "string" || value.trim().length === 0 || !value.isWellFormed()) return false;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0xfffe || code === 0xffff) {
      return false;
    }
  }
  return true;
};

export const assertExpectedThemeColors = (issues, label, parsed, expectedTheme) => {
  if (!expectedTheme) return;
  const check = (field, actual, expected) => {
    const exp = normalizeHexLower(expected);
    if (exp && actual !== exp) {
      issues.push(`${label}: ${field} mismatch: actual=${actual} expected=${exp}`);
    }
  };
  check("background", parsed.background, expectedTheme.ui?.background);
  check("foreground", parsed.foreground, expectedTheme.ui?.foreground);
  check("selection", parsed.selectionBackground, expectedTheme.ui?.selection);
  check("activeLine", parsed.activeLine, expectedTheme.ui?.activeLine);
  for (const [tokKey, actual] of Object.entries(parsed.tokens ?? {})) {
    check(`token.${tokKey}`, actual, expectedTheme.tokens?.[tokKey]?.color);
  }
};
