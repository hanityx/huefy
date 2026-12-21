import { scopeMap, type PortableSourceEdits, type PortableSourceRole } from "@/shared/model/models";

type Doc = Record<string, unknown>;
type CommentSlot =
  { list: "textmate"; index: number; hex: string } | { list: "semantic"; key: string; hex: string };
export type PortableSourceRoleState =
  { reason: "missing" | "compound" } | { rgb: string; alpha: string; multiple: boolean };

const isRecord = (value: unknown): value is Doc =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const isHex = (value: unknown): value is string =>
  typeof value === "string" &&
  /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value.trim());
const colorKeys = {
  background: "editor.background",
  selection: "editor.selectionBackground",
} as const;

export function normalizePortableRgb(value: string): string | null {
  const trimmed = value.trim().replace(/^#/, "");
  return /^[0-9a-f]{6}$/i.test(trimmed) ? "#" + trimmed.toLowerCase() : null;
}

const separateRgb = (hex: string) => {
  const raw = hex.trim().slice(1).toLowerCase();
  const expanded = raw.length <= 4 ? [...raw].map((ch) => ch + ch).join("") : raw;
  return { rgb: "#" + expanded.slice(0, 6), alpha: expanded.slice(6) };
};

const rawScopes = (scope: unknown) =>
  (typeof scope === "string" ? [scope] : Array.isArray(scope) ? scope : [])
    .filter((value): value is string => typeof value === "string")
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter(Boolean);

// Reject mixed scopes/parents rather than rewriting related syntax colors.
function inspectComments(doc: Doc): { slots: CommentSlot[]; compound: boolean } {
  const slots: CommentSlot[] = [];
  let compound = false;
  if (Array.isArray(doc.tokenColors)) {
    doc.tokenColors.forEach((rule: unknown, index) => {
      if (!isRecord(rule) || !isRecord(rule.settings) || !isHex(rule.settings.foreground)) return;
      const scopes = rawScopes(rule.scope);
      if (!scopes.some((scope) => /\bcomment\b/i.test(scope))) return;
      if (
        !scopes.every(
          (scope) =>
            scopeMap.comment.includes(scope.toLowerCase()) || /^comment(?:\.[\w-]+)*$/i.test(scope),
        )
      ) {
        compound = true;
        return;
      }
      slots.push({ list: "textmate", index, hex: rule.settings.foreground });
    });
  }
  if (isRecord(doc.semanticTokenColors)) {
    Object.entries(doc.semanticTokenColors).forEach(([key, rule]) => {
      const foreground = isRecord(rule) ? rule.foreground : rule;
      if (!isHex(foreground) || !/\bcomment\b/i.test(key)) return;
      if (!/^comment(?:\.[\w-]+)*(?::[\w-]+)?$/i.test(key)) {
        compound = true;
        return;
      }
      slots.push({ list: "semantic", key, hex: foreground });
    });
  }
  return { slots, compound };
}

const roleFrom = (value: unknown): PortableSourceRoleState =>
  isHex(value) ? { ...separateRgb(value), multiple: false } : { reason: "missing" };

export function inspectPortableSource(
  doc: Doc,
): Record<PortableSourceRole, PortableSourceRoleState> {
  const colors = isRecord(doc.colors) ? doc.colors : {};
  const comments = inspectComments(doc);
  const colorsInRules = comments.slots.map((slot) => separateRgb(slot.hex));
  const first = colorsInRules[0];
  return {
    background: roleFrom(colors[colorKeys.background]),
    selection: roleFrom(colors[colorKeys.selection]),
    comment: comments.compound
      ? { reason: "compound" }
      : first
        ? {
            ...first,
            multiple: colorsInRules.some(
              (other) => other.rgb !== first.rgb || other.alpha !== first.alpha,
            ),
          }
        : { reason: "missing" },
  };
}

export function buildPreservedVsCodeDocument(doc: Doc, edits: PortableSourceEdits): Doc | null {
  const roles = inspectPortableSource(doc);
  if (
    Object.entries(edits).some(
      ([role, rgb]) =>
        !Object.prototype.hasOwnProperty.call(roles, role) ||
        "reason" in roles[role as PortableSourceRole] ||
        !normalizePortableRgb(rgb),
    )
  )
    return null;
  const changed: Doc = { ...doc };
  if (edits.background || edits.selection) {
    const colors = isRecord(doc.colors) ? { ...doc.colors } : {};
    for (const role of ["background", "selection"] as const) {
      const rgb = edits[role];
      if (!rgb) continue;
      const key = colorKeys[role];
      const original = colors[key];
      if (!isHex(original)) return null;
      colors[key] = rgb + separateRgb(original).alpha;
    }
    changed.colors = colors;
  }
  if (edits.comment) {
    const comments = inspectComments(doc);
    if (comments.compound || !comments.slots.length) return null;
    const textMate = Array.isArray(doc.tokenColors) ? [...doc.tokenColors] : [];
    const semantic = isRecord(doc.semanticTokenColors) ? { ...doc.semanticTokenColors } : {};
    let textMateEdited = false;
    let semanticEdited = false;
    for (const slot of comments.slots) {
      const foreground = edits.comment + separateRgb(slot.hex).alpha;
      if (slot.list === "textmate") {
        const rule = textMate[slot.index];
        if (!isRecord(rule) || !isRecord(rule.settings)) return null;
        textMate[slot.index] = { ...rule, settings: { ...rule.settings, foreground } };
        textMateEdited = true;
      } else {
        const rule = semantic[slot.key];
        semantic[slot.key] = isRecord(rule) ? { ...rule, foreground } : foreground;
        semanticEdited = true;
      }
    }
    if (textMateEdited) changed.tokenColors = textMate;
    if (semanticEdited) changed.semanticTokenColors = semantic;
  }
  return changed;
}
