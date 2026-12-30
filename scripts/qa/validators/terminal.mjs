import {
  HEX6_RE,
  assertExpectedPalette,
  getWcagContrastRatio,
  hexColorsMatch,
  isValidSingleLineLabel,
  normalizeHexLower,
  rgbFloatsToHex,
} from "./colors.mjs";
import { runPythonJson } from "./python.mjs";

const GHOSTTY_ALLOWED_KEYS = new Set([
  "background",
  "foreground",
  "cursor-color",
  "cursor-text",
  "selection-background",
  "selection-foreground",
  "palette",
  "bold-is-bright",
]);

const KITTY_ALLOWED_DIRECTIVES = new Set([
  "foreground",
  "background",
  "cursor",
  "cursor_text_color",
  "selection_foreground",
  "selection_background",
  "url_color",
  "active_border_color",
  "inactive_border_color",
  "bell_border_color",
  "active_tab_foreground",
  "active_tab_background",
  "inactive_tab_foreground",
  "inactive_tab_background",
  "tab_bar_background",
  "tab_bar_margin_color",
  "mark1_foreground",
  "mark1_background",
  "mark2_foreground",
  "mark2_background",
  "mark3_foreground",
  "mark3_background",
  ...Array.from({ length: 16 }, (_, i) => `color${i}`),
]);

const ALACRITTY_COLOR_KEYS = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
];

const WINDOWS_TERMINAL_ANSI_KEYS = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "purple",
  "cyan",
  "white",
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightPurple",
  "brightCyan",
  "brightWhite",
];

const WINDOWS_TERMINAL_ALLOWED_KEYS = new Set([
  "name",
  "background",
  "foreground",
  "cursorColor",
  "selectionBackground",
  ...WINDOWS_TERMINAL_ANSI_KEYS,
]);

export const validateGhosttyConfig = (content, expectedPalette = null, label = "ghostty") => {
  const issues = [];
  if (typeof content !== "string" || content.trim().length === 0) {
    return { ok: false, target: label, issues: [`${label}: empty config content`], parsed: null };
  }

  const fields = new Map();
  const ansi = new Array(16).fill(null);
  const seenPaletteIndices = new Set();
  const lines = content.split(/\r?\n/);

  lines.forEach((rawLine, idx) => {
    const lineNo = idx + 1;
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) return;

    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) {
      issues.push(`${label}:${lineNo}: expected 'key = value', got "${trimmed}"`);
      return;
    }

    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();

    if (!GHOSTTY_ALLOWED_KEYS.has(key)) {
      issues.push(`${label}:${lineNo}: unknown Ghostty config key "${key}"`);
      return;
    }

    if (key === "palette") {
      const m = /^(\d{1,2})=(#[0-9a-f]{6})$/i.exec(value);
      if (!m) {
        issues.push(
          `${label}:${lineNo}: invalid palette entry "${value}" (expected "<0-15>=#rrggbb")`,
        );
        return;
      }
      const colorIdx = Number(m[1]);
      if (colorIdx < 0 || colorIdx > 15) {
        issues.push(`${label}:${lineNo}: palette index out of range (${colorIdx})`);
        return;
      }
      if (seenPaletteIndices.has(colorIdx)) {
        issues.push(`${label}:${lineNo}: duplicate palette index ${colorIdx}`);
        return;
      }
      seenPaletteIndices.add(colorIdx);
      ansi[colorIdx] = m[2].toLowerCase();
      return;
    }

    if (key === "bold-is-bright") {
      if (value !== "true" && value !== "false") {
        issues.push(`${label}:${lineNo}: bold-is-bright must be true|false, got "${value}"`);
      }
      fields.set(key, value);
      return;
    }

    if (!HEX6_RE.test(value)) {
      issues.push(`${label}:${lineNo}: key "${key}" must be #rrggbb hex, got "${value}"`);
      return;
    }
    if (fields.has(key)) {
      issues.push(`${label}:${lineNo}: duplicate key "${key}"`);
      return;
    }
    fields.set(key, value.toLowerCase());
  });

  const requiredKeys = [
    "background",
    "foreground",
    "cursor-color",
    "cursor-text",
    "selection-background",
    "selection-foreground",
  ];
  for (const reqKey of requiredKeys) {
    if (!fields.has(reqKey)) {
      issues.push(`${label}: missing required key "${reqKey}"`);
    }
  }
  for (let i = 0; i < 16; i += 1) {
    if (!ansi[i]) {
      issues.push(`${label}: missing palette index ${i}`);
    }
  }

  const parsed = {
    background: fields.get("background") ?? null,
    foreground: fields.get("foreground") ?? null,
    cursor: fields.get("cursor-color") ?? null,
    cursorText: fields.get("cursor-text") ?? null,
    selectionBackground: fields.get("selection-background") ?? null,
    selectionForeground: fields.get("selection-foreground") ?? null,
    ansi,
  };

  if (
    parsed.cursor &&
    parsed.cursorText &&
    parsed.background &&
    parsed.foreground &&
    parsed.background !== parsed.foreground &&
    parsed.cursor === parsed.cursorText
  ) {
    issues.push(
      `${label}: cursor-text (${parsed.cursorText}) equals cursor-color (${parsed.cursor})`,
    );
  }

  assertExpectedPalette(issues, label, parsed, expectedPalette, 0);
  return { ok: issues.length === 0, target: label, issues, parsed };
};

export const validateCmuxConfig = (content, expectedPalette = null) =>
  validateGhosttyConfig(content, expectedPalette, "cmux");

export const validateIterm2Plist = (content, expectedPalette = null) => {
  const issues = [];
  if (typeof content !== "string" || content.trim().length === 0) {
    return { ok: false, target: "iterm2", issues: ["iterm2: empty content"], parsed: null };
  }
  if (!content.includes('<?xml version="1.0"')) {
    issues.push("iterm2: missing XML 1.0 declaration");
  }
  if (!content.includes('<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"')) {
    issues.push("iterm2: missing Apple PropertyList 1.0 DOCTYPE");
  }

  const pyRes = runPythonJson(
    [
      "import json, plistlib, sys, xml.etree.ElementTree as ET",
      "raw = sys.stdin.read()",
      "root = ET.fromstring(raw)",
      "assert root.tag == 'plist', f'root tag is {root.tag}'",
      "data = plistlib.loads(raw.encode('utf-8'))",
      "assert isinstance(data, dict), 'plist root must be dict'",
      "print(json.dumps({'version': root.attrib.get('version'), 'data': data}))",
    ].join("\n"),
    content,
  );

  if (!pyRes.ok || !pyRes.data) {
    issues.push(`iterm2: plistlib/XML parse failed: ${pyRes.error}`);
    return { ok: false, target: "iterm2", issues, parsed: null };
  }

  if (pyRes.data.version !== "1.0") {
    issues.push(`iterm2: plist version expected 1.0, got ${pyRes.data.version}`);
  }

  const dict = pyRes.data.data;
  const requiredEntries = [
    ...Array.from({ length: 16 }, (_, i) => `Ansi ${i} Color`),
    "Background Color",
    "Foreground Color",
    "Cursor Color",
    "Cursor Text Color",
    "Selection Color",
    "Selected Text Color",
    "Bold Color",
  ];

  const extractColorHex = (entryKey) => {
    const entry = dict[entryKey];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      issues.push(`iterm2: missing or invalid color dict "${entryKey}"`);
      return null;
    }
    const cs = entry["Color Space"];
    if (cs !== "sRGB") {
      issues.push(`iterm2: "${entryKey}" Color Space must be "sRGB", got ${JSON.stringify(cs)}`);
    }
    for (const comp of ["Red Component", "Green Component", "Blue Component", "Alpha Component"]) {
      const val = entry[comp];
      if (typeof val !== "number" || !Number.isFinite(val) || val < 0 || val > 1) {
        issues.push(`iterm2: "${entryKey}" ${comp} invalid (${JSON.stringify(val)})`);
        return null;
      }
    }
    return rgbFloatsToHex(
      entry["Red Component"],
      entry["Green Component"],
      entry["Blue Component"],
    );
  };

  const resolved = {};
  for (const key of requiredEntries) {
    resolved[key] = extractColorHex(key);
  }

  const parsed = {
    background: resolved["Background Color"],
    foreground: resolved["Foreground Color"],
    cursor: resolved["Cursor Color"],
    cursorText: resolved["Cursor Text Color"],
    selectionBackground: resolved["Selection Color"],
    selectedText: resolved["Selected Text Color"],
    bold: resolved["Bold Color"],
    ansi: Array.from({ length: 16 }, (_, i) => resolved[`Ansi ${i} Color`]),
  };

  if (parsed.cursor && parsed.cursorText) {
    const cursorContrast = getWcagContrastRatio(parsed.cursor, parsed.cursorText);
    if (hexColorsMatch(parsed.cursor, parsed.cursorText, 0)) {
      issues.push(
        `iterm2: Cursor Text Color (${parsed.cursorText}) equals Cursor Color (${parsed.cursor})`,
      );
    } else if (cursorContrast < 3.0) {
      issues.push(
        `iterm2: Cursor Text Color (${parsed.cursorText}) on Cursor Color (${parsed.cursor}) has low contrast (${cursorContrast.toFixed(2)}:1 < 3.0:1)`,
      );
    }
  }

  assertExpectedPalette(issues, "iterm2", parsed, expectedPalette, 1);
  return { ok: issues.length === 0, target: "iterm2", issues, parsed };
};

export const validateAlacrittyToml = (content, expectedPalette = null) => {
  const issues = [];
  if (typeof content !== "string" || content.trim().length === 0) {
    return { ok: false, target: "alacritty", issues: ["alacritty: empty content"], parsed: null };
  }

  const pyRes = runPythonJson(
    [
      "import json, sys, tomllib",
      "data = tomllib.loads(sys.stdin.read())",
      "print(json.dumps(data))",
    ].join("\n"),
    content,
  );

  if (!pyRes.ok || !pyRes.data) {
    issues.push(`alacritty: tomllib.loads failed: ${pyRes.error}`);
    return { ok: false, target: "alacritty", issues, parsed: null };
  }

  const colors = pyRes.data.colors;
  if (!colors || typeof colors !== "object") {
    issues.push("alacritty: missing [colors] table");
    return { ok: false, target: "alacritty", issues, parsed: null };
  }

  const readHexField = (sectionName, sectionObj, key, allowSpecial = []) => {
    const val = sectionObj?.[key];
    if (typeof val !== "string") {
      issues.push(`alacritty: missing colors.${sectionName}.${key}`);
      return null;
    }
    if (allowSpecial.includes(val)) return val;
    if (!HEX6_RE.test(val)) {
      issues.push(`alacritty: invalid hex in colors.${sectionName}.${key}: "${val}"`);
      return null;
    }
    return normalizeHexLower(val);
  };

  const bg = readHexField("primary", colors.primary, "background");
  const fg = readHexField("primary", colors.primary, "foreground");
  const cursorText = readHexField("cursor", colors.cursor, "text", [
    "CellBackground",
    "CellForeground",
  ]);
  const cursor = readHexField("cursor", colors.cursor, "cursor", [
    "CellForeground",
    "CellBackground",
  ]);
  const selText = readHexField("selection", colors.selection, "text", [
    "CellForeground",
    "CellBackground",
  ]);
  const selBg = readHexField("selection", colors.selection, "background", [
    "CellBackground",
    "CellForeground",
  ]);

  const normalAnsi = ALACRITTY_COLOR_KEYS.map((k) => readHexField("normal", colors.normal, k));
  const brightAnsi = ALACRITTY_COLOR_KEYS.map((k) => readHexField("bright", colors.bright, k));

  const parsed = {
    background: bg,
    foreground: fg,
    cursor,
    cursorText,
    selectionBackground: selBg,
    selectionText: selText,
    ansi: [...normalAnsi, ...brightAnsi],
  };

  assertExpectedPalette(issues, "alacritty", parsed, expectedPalette, 0);
  return { ok: issues.length === 0, target: "alacritty", issues, parsed };
};

export const validateKittyConf = (content, expectedPalette = null) => {
  const issues = [];
  if (typeof content !== "string" || content.trim().length === 0) {
    return { ok: false, target: "kitty", issues: ["kitty: empty content"], parsed: null };
  }

  const directives = new Map();
  const lines = content.split(/\r?\n/);

  lines.forEach((rawLine, idx) => {
    const lineNo = idx + 1;
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) return;

    const match = /^([a-z0-9_]+)\s+(\S+)$/i.exec(trimmed);
    if (!match) {
      issues.push(
        `kitty:${lineNo}: invalid directive syntax "${trimmed}" (expected "<directive> <value>")`,
      );
      return;
    }
    const key = match[1];
    const value = match[2];

    if (!KITTY_ALLOWED_DIRECTIVES.has(key)) {
      issues.push(`kitty:${lineNo}: unknown or unsupported kitty color directive "${key}"`);
      return;
    }
    if (directives.has(key)) {
      issues.push(`kitty:${lineNo}: duplicate kitty directive "${key}"`);
      return;
    }

    const validSpecial =
      (key === "selection_foreground" && value === "none") ||
      (key === "cursor_text_color" && value === "background");

    if (!validSpecial && !HEX6_RE.test(value)) {
      issues.push(`kitty:${lineNo}: invalid color value for "${key}": "${value}"`);
      return;
    }
    directives.set(key, HEX6_RE.test(value) ? value.toLowerCase() : value);
  });

  const required = [
    "foreground",
    "background",
    "cursor",
    "selection_foreground",
    "selection_background",
    ...Array.from({ length: 16 }, (_, i) => `color${i}`),
  ];
  for (const key of required) {
    if (!directives.has(key)) {
      issues.push(`kitty: missing required directive "${key}"`);
    }
  }

  const parsed = {
    background: directives.get("background") ?? null,
    foreground: directives.get("foreground") ?? null,
    cursor: directives.get("cursor") ?? null,
    cursorText: directives.get("cursor_text_color") ?? null,
    selectionBackground: directives.get("selection_background") ?? null,
    selectionForeground: directives.get("selection_foreground") ?? null,
    ansi: Array.from({ length: 16 }, (_, i) => directives.get(`color${i}`) ?? null),
  };

  assertExpectedPalette(issues, "kitty", parsed, expectedPalette, 0);
  return { ok: issues.length === 0, target: "kitty", issues, parsed };
};

export const validateWindowsTerminalJson = (content, expectedPalette = null) => {
  const issues = [];
  let data;
  try {
    data = JSON.parse(content);
  } catch (err) {
    return {
      ok: false,
      target: "windowsterminal",
      issues: [
        `windowsterminal: JSON.parse failed: ${err instanceof Error ? err.message : String(err)}`,
      ],
      parsed: null,
    };
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return {
      ok: false,
      target: "windowsterminal",
      issues: ["windowsterminal: root JSON value must be an object"],
      parsed: null,
    };
  }

  if (typeof data.name !== "string" || data.name.trim().length === 0) {
    issues.push("windowsterminal: missing non-empty name");
  }

  for (const key of Object.keys(data)) {
    if (!WINDOWS_TERMINAL_ALLOWED_KEYS.has(key)) {
      issues.push(`windowsterminal: unexpected scheme key "${key}"`);
    }
  }

  const readHex = (key) => {
    const val = data[key];
    if (typeof val !== "string" || !HEX6_RE.test(val)) {
      issues.push(`windowsterminal: "${key}" must be #rrggbb hex, got ${JSON.stringify(val)}`);
      return null;
    }
    return val.toLowerCase();
  };

  const parsed = {
    name: data.name ?? null,
    background: readHex("background"),
    foreground: readHex("foreground"),
    cursor: readHex("cursorColor"),
    selectionBackground: readHex("selectionBackground"),
    ansi: WINDOWS_TERMINAL_ANSI_KEYS.map((k) => readHex(k)),
  };

  assertExpectedPalette(issues, "windowsterminal", parsed, expectedPalette, 0);
  return { ok: issues.length === 0, target: "windowsterminal", issues, parsed };
};

export const validateWezTermToml = (content, expectedPalette = null) => {
  const issues = [];
  const pyRes = runPythonJson(
    "import json, sys, tomllib\nprint(json.dumps(tomllib.loads(sys.stdin.read())))",
    content,
  );
  if (!pyRes.ok || !pyRes.data?.colors) {
    return {
      ok: false,
      target: "wezterm",
      issues: [`wezterm: tomllib failed: ${pyRes.error ?? "missing [colors]"}`],
      parsed: null,
    };
  }
  const { colors, metadata } = pyRes.data;
  if (!isValidSingleLineLabel(metadata?.name)) issues.push("wezterm: invalid [metadata].name");

  const readHex = (k) =>
    typeof colors[k] === "string" && HEX6_RE.test(colors[k])
      ? colors[k].toLowerCase()
      : (issues.push(`wezterm: invalid colors.${k}`), null);
  const readArr = (k) =>
    Array.isArray(colors[k]) && colors[k].length === 8
      ? colors[k].map((v, i) =>
          typeof v === "string" && HEX6_RE.test(v)
            ? v.toLowerCase()
            : (issues.push(`wezterm: invalid colors.${k}[${i}]`), null),
        )
      : (issues.push(`wezterm: colors.${k} must have 8 hex items`), new Array(8).fill(null));

  const cursor = readHex("cursor_bg");
  const cursorText = readHex("cursor_fg");
  readHex("cursor_border");
  if (cursor && cursorText && getWcagContrastRatio(cursor, cursorText) < 3.0) {
    issues.push(`wezterm: low cursor contrast (${cursorText} on ${cursor})`);
  }

  const parsed = {
    name: metadata?.name ?? null,
    background: readHex("background"),
    foreground: readHex("foreground"),
    cursor,
    cursorText,
    selectionBackground: readHex("selection_bg"),
    selectionForeground: readHex("selection_fg"),
    ansi: [...readArr("ansi"), ...readArr("brights")],
  };
  assertExpectedPalette(issues, "wezterm", parsed, expectedPalette, 0);
  return { ok: issues.length === 0, target: "wezterm", issues, parsed };
};

const WARP_ANSI_KEYS = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];

export const validateWarpYaml = (content, expectedPalette = null) => {
  const issues = [];
  const top = new Map();
  const sections = { normal: new Map(), bright: new Map() };
  let sub = null;

  content.split(/\r?\n/).forEach((rawLine, idx) => {
    if (!rawLine.trim()) return;
    const indent = rawLine.length - rawLine.trimStart().length;
    const t = rawLine.trim();
    if (indent === 0) {
      sub = t === "terminal_colors:" ? "root" : null;
      if (sub) return;
      const m = /^([a-z_]+): (.+)$/.exec(t);
      if (!m || top.has(m[1])) return void issues.push(`warp:${idx + 1}: invalid/duplicate "${t}"`);
      const [, k, v] = m;
      if (k === "name") {
        try {
          const parsedName = JSON.parse(v);
          if (!isValidSingleLineLabel(parsedName)) issues.push(`warp:${idx + 1}: invalid name`);
          else top.set(k, parsedName);
        } catch {
          issues.push(`warp:${idx + 1}: name must be double-quoted`);
        }
      } else if (k === "details" && (v === "darker" || v === "lighter")) {
        top.set(k, v);
      } else if (
        ["accent", "cursor", "background", "foreground"].includes(k) &&
        /^"#[0-9a-f]{6}"$/i.test(v)
      ) {
        top.set(k, v.slice(1, -1).toLowerCase());
      } else {
        issues.push(`warp:${idx + 1}: unexpected key/value "${t}"`);
      }
    } else if (indent === 2 && sub && (t === "normal:" || t === "bright:")) {
      sub = t.slice(0, -1);
    } else if (indent === 4 && (sub === "normal" || sub === "bright")) {
      const m = /^([a-z]+): "(#[0-9a-f]{6})"$/i.exec(t);
      if (!m || !WARP_ANSI_KEYS.includes(m[1]) || sections[sub].has(m[1])) {
        issues.push(`warp:${idx + 1}: invalid ANSI entry "${t}"`);
      } else {
        sections[sub].set(m[1], m[2].toLowerCase());
      }
    } else {
      issues.push(`warp:${idx + 1}: unexpected YAML line "${rawLine}"`);
    }
  });

  for (const k of ["name", "accent", "cursor", "background", "foreground", "details"]) {
    if (!top.has(k)) issues.push(`warp: missing "${k}"`);
  }
  const ansi = ["normal", "bright"].flatMap((s) =>
    WARP_ANSI_KEYS.map((k) => sections[s].get(k) ?? (issues.push(`warp: missing ${s}.${k}`), null)),
  );
  const parsed = {
    name: top.get("name") ?? null,
    accent: top.get("accent") ?? null,
    details: top.get("details") ?? null,
    background: top.get("background") ?? null,
    foreground: top.get("foreground") ?? null,
    cursor: top.get("cursor") ?? null,
    ansi,
  };
  assertExpectedPalette(
    issues,
    "warp",
    parsed,
    expectedPalette ? { ...expectedPalette, selectionBackground: null } : null,
    0,
  );
  return { ok: issues.length === 0, target: "warp", issues, parsed };
};
