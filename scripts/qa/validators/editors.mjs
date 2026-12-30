import {
  HEX6_RE,
  assertExpectedPalette,
  assertExpectedThemeColors,
  isValidSingleLineLabel,
} from "./colors.mjs";

const ZED_ANSI_KEYS = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "bright_black",
  "bright_red",
  "bright_green",
  "bright_yellow",
  "bright_blue",
  "bright_magenta",
  "bright_cyan",
  "bright_white",
].map((k) => `terminal.ansi.${k}`);

const NVIM_TOKEN_GROUPS = {
  keyword: "@keyword",
  string: "@string",
  number: "@number",
  comment: "@comment",
  type: "@type",
  function: "@function",
  variable: "@variable",
  operator: "@operator",
  property: "@property",
  error: "DiagnosticError",
};

const HL_RE =
  /^hl\(0, "([@A-Za-z0-9._]+)", \{ (?:fg = "(#[0-9a-f]{6})"(?:, bg = "(#[0-9a-f]{6})")?|bg = "(#[0-9a-f]{6})") \}\)$/;

export const validateNvimLua = (content, expectedTheme = null, expectedPalette = null) => {
  const issues = [];
  if (typeof content !== "string" || !content.trim()) {
    return { ok: false, target: "nvim", issues: ["nvim: empty content"], parsed: null };
  }

  let appearance = null;
  let name = null;
  let hasClear = false;
  let hasHl = false;
  const hl = new Map();
  const ansi = new Array(16).fill(null);

  content.split(/\r?\n/).forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("--")) return;
    let m;
    if ((m = /^vim\.o\.background = "(dark|light)"$/.exec(trimmed))) appearance = m[1];
    else if (trimmed === 'vim.cmd("highlight clear")') hasClear = true;
    else if ((m = /^vim\.g\.colors_name = "([a-z0-9][a-z0-9_-]*)"$/.exec(trimmed))) name = m[1];
    else if (trimmed === "local hl = vim.api.nvim_set_hl") hasHl = true;
    else if ((m = HL_RE.exec(trimmed))) {
      if (hl.has(m[1])) issues.push(`nvim:${idx + 1}: duplicate highlight "${m[1]}"`);
      else
        hl.set(m[1], {
          fg: m[2]?.toLowerCase() ?? null,
          bg: (m[3] ?? m[4])?.toLowerCase() ?? null,
        });
    } else if ((m = /^vim\.g\.terminal_color_(\d{1,2}) = "(#[0-9a-f]{6})"$/.exec(trimmed))) {
      const slot = Number(m[1]);
      if (slot > 15 || ansi[slot])
        issues.push(`nvim:${idx + 1}: invalid/duplicate terminal_color_${slot}`);
      else ansi[slot] = m[2].toLowerCase();
    } else {
      issues.push(`nvim:${idx + 1}: unexpected Lua statement "${trimmed}"`);
    }
  });

  if (!appearance || !hasClear || !name || !hasHl) issues.push("nvim: missing header setup");
  for (const g of [
    "Normal",
    "Visual",
    "CursorLine",
    "CursorLineNr",
    ...Object.values(NVIM_TOKEN_GROUPS),
  ]) {
    if (!hl.has(g)) issues.push(`nvim: missing highlight "${g}"`);
  }
  if (ansi.some((c) => !c)) issues.push("nvim: missing terminal_color slots");

  const parsed = {
    name,
    appearance,
    background: hl.get("Normal")?.bg ?? null,
    foreground: hl.get("Normal")?.fg ?? null,
    cursor: hl.get("CursorLineNr")?.fg ?? null,
    selectionBackground: hl.get("Visual")?.bg ?? null,
    activeLine: hl.get("CursorLine")?.bg ?? null,
    tokens: Object.fromEntries(
      Object.entries(NVIM_TOKEN_GROUPS).map(([k, g]) => [k, hl.get(g)?.fg ?? null]),
    ),
    ansi,
  };
  assertExpectedThemeColors(issues, "nvim", parsed, expectedTheme);
  assertExpectedPalette(issues, "nvim", parsed, expectedPalette, 0);
  return { ok: issues.length === 0, target: "nvim", issues, parsed };
};

export const validateZedThemeJson = (content, expectedTheme = null, expectedPalette = null) => {
  const issues = [];
  let data;
  try {
    data = JSON.parse(content);
  } catch (err) {
    return { ok: false, target: "zed", issues: [`zed: JSON.parse failed: ${err}`], parsed: null };
  }

  const variant = Array.isArray(data?.themes) && data.themes.length === 1 ? data.themes[0] : null;
  const style = variant?.style;
  if (!style || typeof style !== "object" || Array.isArray(style)) {
    return {
      ok: false,
      target: "zed",
      issues: ["zed: expected 1 theme variant with style"],
      parsed: null,
    };
  }
  if (data.$schema !== "https://zed.dev/schema/themes/v0.2.0.json") issues.push("zed: bad $schema");
  if (!isValidSingleLineLabel(data.name) || variant.name !== data.name)
    issues.push("zed: invalid name");
  if (data.author !== "Huefy") issues.push("zed: unexpected author");
  if (variant.appearance !== "dark" && variant.appearance !== "light")
    issues.push("zed: bad appearance");

  const readHex = (obj, key, label = key) => {
    const val = obj?.[key];
    if (typeof val !== "string" || !HEX6_RE.test(val)) {
      issues.push(`zed: "${label}" must be #rrggbb`);
      return null;
    }
    return val.toLowerCase();
  };

  for (const k of [
    "background",
    "text",
    "text.muted",
    "text.accent",
    "terminal.background",
    "terminal.foreground",
  ]) {
    readHex(style, k);
  }
  const player = Array.isArray(style.players) ? style.players[0] : null;
  readHex(player, "selection", "players[0].selection");
  readHex(player, "background", "players[0].background");

  const syntax = style.syntax && typeof style.syntax === "object" ? style.syntax : {};
  const tokens = Object.fromEntries(
    Object.keys(NVIM_TOKEN_GROUPS).map((k) => [k, readHex(syntax[k], "color", `syntax.${k}`)]),
  );

  const parsed = {
    name: variant.name,
    appearance: variant.appearance,
    background: readHex(style, "editor.background"),
    foreground: readHex(style, "editor.foreground"),
    cursor: readHex(player, "cursor", "players[0].cursor"),
    selectionBackground: readHex(style, "element.selected"),
    activeLine: readHex(style, "editor.active_line.background"),
    tokens,
    ansi: ZED_ANSI_KEYS.map((k) => readHex(style, k)),
  };
  assertExpectedThemeColors(issues, "zed", parsed, expectedTheme);
  assertExpectedPalette(issues, "zed", parsed, expectedPalette, 0);
  return { ok: issues.length === 0, target: "zed", issues, parsed };
};
