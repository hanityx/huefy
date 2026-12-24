import { normalizeHex } from "@/shared/domain/colorMath";
import { detectThemeAppearance } from "@/shared/domain/themePairGenerator";
import { toFileBaseName } from "@/shared/infra/fileName";
import { mutedForeground, type Theme } from "@/shared/model/models";

const stripIllegalXml10Chars = (input: string, collapseWhitespace = false): string => {
  let cleaned = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      cleaned += collapseWhitespace ? " " : input[i];
      continue;
    }
    if (code < 0x20 || code === 0x7f || code === 0xfffe || code === 0xffff) {
      continue;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        cleaned += input[i] + input[i + 1];
        i += 1;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      continue;
    }
    cleaned += input[i];
  }
  return cleaned;
};

const escapeXml = (input: string): string =>
  stripIllegalXml10Chars(input, false)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const toIclsHex = (value: string, fallback: string): string =>
  normalizeHex(value, fallback).replace(/^#/, "");

const sanitizeThemeName = (name: string): string =>
  stripIllegalXml10Chars(name, true).replace(/\s+/g, " ").trim() || "Huefy";

export const getJetBrainsFilename = (theme: Theme): string => `${toFileBaseName(theme.name)}.icls`;

const renderForegroundAttribute = (name: string, colorHex: string): string =>
  [
    `    <option name="${name}">`,
    "      <value>",
    `        <option name="FOREGROUND" value="${colorHex}" />`,
    "      </value>",
    "    </option>",
  ].join("\n");

/**
 * Generates a valid JetBrains / IntelliJ XML (.icls) editor color scheme
 * mapping Huefy UI surfaces and all 10 syntax token roles.
 */
export const buildJetBrainsIcls = (theme: Theme): string => {
  const safeName = escapeXml(sanitizeThemeName(theme.name));
  const bgHex = normalizeHex(theme.ui.background, "#0b1221");
  const parentScheme = detectThemeAppearance(theme) === "dark" ? "Darcula" : "Default";

  const bg = toIclsHex(bgHex, "#0b1221");
  const fg = toIclsHex(theme.ui.foreground, "#dfe8f5");
  const selection = toIclsHex(theme.ui.selection, "#264f78");
  const activeLine = toIclsHex(theme.ui.activeLine, "#1f2a3d");

  const keyword = toIclsHex(theme.tokens.keyword.color, `#${fg}`);
  const stringColor = toIclsHex(theme.tokens.string.color, `#${fg}`);
  const numberColor = toIclsHex(theme.tokens.number.color, `#${fg}`);
  const comment = toIclsHex(theme.tokens.comment.color, `#${fg}`);
  const typeColor = toIclsHex(theme.tokens.type.color, `#${fg}`);
  const fnColor = toIclsHex(theme.tokens.function.color, `#${fg}`);
  const variable = toIclsHex(theme.tokens.variable.color, `#${fg}`);
  const operator = toIclsHex(theme.tokens.operator.color, `#${fg}`);
  const property = toIclsHex(theme.tokens.property.color, `#${fg}`);
  const error = toIclsHex(theme.tokens.error.color, "#ff6b6b");

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<scheme name="${safeName}" version="142" parent_scheme="${parentScheme}">`,
    "  <metaInfo>",
    '    <property name="ide">idea</property>',
    `    <property name="originalScheme">${safeName}</property>`,
    "  </metaInfo>",
    "  <colors>",
    `    <option name="CARET_COLOR" value="${fg}" />`,
    `    <option name="CARET_ROW_COLOR" value="${activeLine}" />`,
    `    <option name="CONSOLE_BACKGROUND_KEY" value="${bg}" />`,
    `    <option name="GUTTER_BACKGROUND" value="${bg}" />`,
    `    <option name="LINE_NUMBERS_COLOR" value="${toIclsHex(mutedForeground(theme), fg)}" />`,
    `    <option name="SELECTION_BACKGROUND" value="${selection}" />`,
    `    <option name="SELECTION_FOREGROUND" value="${fg}" />`,
    "  </colors>",
    "  <attributes>",
    '    <option name="TEXT">',
    "      <value>",
    `        <option name="FOREGROUND" value="${fg}" />`,
    `        <option name="BACKGROUND" value="${bg}" />`,
    "      </value>",
    "    </option>",
    renderForegroundAttribute("DEFAULT_KEYWORD", keyword),
    renderForegroundAttribute("DEFAULT_STRING", stringColor),
    renderForegroundAttribute("DEFAULT_NUMBER", numberColor),
    renderForegroundAttribute("DEFAULT_LINE_COMMENT", comment),
    renderForegroundAttribute("DEFAULT_BLOCK_COMMENT", comment),
    renderForegroundAttribute("DEFAULT_CLASS_NAME", typeColor),
    renderForegroundAttribute("DEFAULT_INTERFACE_NAME", typeColor),
    renderForegroundAttribute("DEFAULT_FUNCTION_DECLARATION", fnColor),
    renderForegroundAttribute("DEFAULT_FUNCTION_CALL", fnColor),
    renderForegroundAttribute("DEFAULT_LOCAL_VARIABLE", variable),
    renderForegroundAttribute("DEFAULT_OPERATION_SIGN", operator),
    renderForegroundAttribute("DEFAULT_INSTANCE_FIELD", property),
    '    <option name="ERRORS_ATTRIBUTES">',
    "      <value>",
    `        <option name="FOREGROUND" value="${error}" />`,
    `        <option name="EFFECT_COLOR" value="${error}" />`,
    '        <option name="EFFECT_TYPE" value="2" />',
    "      </value>",
    "    </option>",
    "  </attributes>",
    "</scheme>",
  ];

  return `${lines.join("\n")}\n`;
};
