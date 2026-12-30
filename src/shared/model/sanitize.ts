import {
  appearanceHint,
  cloneTheme,
  themeRoles,
  tokenKeys,
  type Theme,
  type ThemeRole,
} from "@/shared/model/models";
import { normalizeHexStrict } from "@/shared/model/hexUtils";

const toHex = (input: unknown, fallback: string) => {
  if (typeof input !== "string") return fallback;
  return normalizeHexStrict(input) ?? fallback;
};

const toBoolean = (input: unknown, fallback = false) => {
  if (typeof input === "boolean") return input;
  return fallback;
};

const toNumber = (input: unknown, fallback: number) => {
  if (typeof input === "number" && Number.isFinite(input)) return input;
  return fallback;
};

const clampNumber = (input: unknown, fallback: number, min: number, max: number) => {
  const value = toNumber(input, fallback);
  return Math.min(max, Math.max(min, value));
};

const toString = (input: unknown, fallback: string) => {
  if (typeof input !== "string") return fallback;
  const trimmed = input.trim();
  return trimmed.length ? trimmed : fallback;
};

const normalizeThemeName = (input: unknown, fallback: string) => {
  const name = toString(input, fallback);
  const legacyDraftName = ["Huefy", "Draft"].join(" ");
  return name === legacyDraftName ? fallback : name;
};

const readLockedRoles = (candidate: Partial<Theme>): ThemeRole[] => {
  const raw = candidate.meta?.lockedRoles;
  if (Array.isArray(raw)) return themeRoles.filter((role) => raw.includes(role));
  const tokens = candidate.tokens as Record<string, { locked?: unknown } | undefined> | undefined;
  return tokenKeys.filter((key) => tokens?.[key]?.locked === true);
};

const sanitizePalette = (candidate: Partial<Theme>, base: Theme) => ({
  name: normalizeThemeName(candidate.name, base.name),
  appearanceHint: appearanceHint(
    candidate.appearanceHint?.mode,
    candidate.appearanceHint?.background,
  ),
  ui: {
    background: toHex(candidate.ui?.background, base.ui.background),
    foreground: toHex(candidate.ui?.foreground, base.ui.foreground),
    selection: toHex(candidate.ui?.selection, base.ui.selection),
    activeLine: toHex(candidate.ui?.activeLine, base.ui.activeLine),
  },
  tokens: tokenKeys.reduce(
    (acc, key) => {
      const source = candidate.tokens?.[key];
      acc[key] = {
        color: toHex(source?.color, base.tokens[key].color),
      };
      return acc;
    },
    {} as Theme["tokens"],
  ),
});

export const sanitizeTheme = (input: unknown, fallback: Theme): Theme => {
  const base = cloneTheme(fallback);
  if (!input || typeof input !== "object") return base;

  const candidate = input as Partial<Theme>;
  const lockedRoles = readLockedRoles(candidate);
  const source = candidate.meta?.portableSource;
  const portableSource =
    typeof source?.id === "string" && /^[0-9a-f]{64}$/.test(source.id)
      ? {
          id: source.id,
          edits: Object.fromEntries(
            (["background", "selection", "comment"] as const)
              .map((role) => [role, source.edits?.[role]] as const)
              .filter(([, hex]) => typeof hex === "string" && /^#[0-9a-f]{6}$/.test(hex)),
          ),
        }
      : null;

  return {
    ...sanitizePalette(candidate, base),
    typography: {
      editorFontFamily: toString(
        candidate.typography?.editorFontFamily,
        base.typography.editorFontFamily,
      ),
      editorFontSize: clampNumber(
        candidate.typography?.editorFontSize,
        base.typography.editorFontSize,
        11,
        24,
      ),
      editorLineHeight: clampNumber(
        candidate.typography?.editorLineHeight,
        base.typography.editorLineHeight,
        1.2,
        2.2,
      ),
      editorLigatures: toBoolean(
        candidate.typography?.editorLigatures,
        base.typography.editorLigatures,
      ),
      terminalFontFamily: toString(
        candidate.typography?.terminalFontFamily,
        base.typography.terminalFontFamily,
      ),
      terminalFontSize: clampNumber(
        candidate.typography?.terminalFontSize,
        base.typography.terminalFontSize,
        11,
        22,
      ),
      terminalLineHeight: clampNumber(
        candidate.typography?.terminalLineHeight,
        base.typography.terminalLineHeight,
        1,
        2,
      ),
    },
    meta: {
      createdAt: toNumber(candidate.meta?.createdAt, base.meta.createdAt),
      updatedAt: toNumber(candidate.meta?.updatedAt, base.meta.updatedAt),
      ...(lockedRoles.length > 0 ? { lockedRoles } : {}),
      ...(candidate.meta?.paletteBase?.ui && candidate.meta.paletteBase.tokens
        ? { paletteBase: sanitizePalette(candidate.meta.paletteBase, base) }
        : {}),
      ...(portableSource ? { portableSource } : {}),
      ...(typeof candidate.meta?.pinId === "string" && candidate.meta.pinId.trim()
        ? { pinId: candidate.meta.pinId.trim().slice(0, 64) }
        : {}),
    },
  };
};
