import { isDeepStrictEqual as same } from "node:util";
import { mergeLockedRoles } from "../protocol/studioDraft";
import type {
  StoredStudioDraftPayload as Draft,
  StoredStudioDraftVariant as Variant,
  StoredTheme,
} from "./studioDraftStorage";

// Compare editor state, not timestamps. A single drag can produce several timestamps.
const palette = ({ name, ui, tokens, typography, meta }: StoredTheme) => ({
  name,
  ui,
  tokens,
  typography,
  lockedRoles: meta.lockedRoles ?? [],
});
const source = (d: Draft) => [d.sourceId, d.sourceLabel, d.sourceKind, palette(d.sourceTheme)];
const byId = (items: Variant[] = []) => new Map(items.map((v) => [v.id, v]));

export type PendingEdits = {
  base: Draft | null;
  draft: Draft;
  deleted: string[];
  replacedSource?: boolean;
};

// The snapshots are validated at the host boundary. Replay only the edit delta:
// untouched colors, locks, fonts and variants always come from the current host.
export function planDraftRecovery(pending: PendingEdits, current: Draft | null, limit: number) {
  const { draft, deleted } = pending;
  const conflicts: string[] = [];
  if (!current) return { merged: draft, conflicts, overflow: false, changed: true };
  const base: Draft = pending.base ?? {
    ...draft,
    editingTheme: draft.sourceTheme,
    savedVariants: [],
  };
  const merged = structuredClone(current);
  const replaced = pending.replacedSource || !same(source(base), source(draft));
  const paletteChanged = !same(palette(base.editingTheme), palette(draft.editingTheme));
  const sourceChangedElsewhere = !same(source(base), source(current));

  if (replaced || (sourceChangedElsewhere && (!pending.base || paletteChanged))) {
    const matchesDraft =
      same(source(current), source(draft)) &&
      same(palette(current.editingTheme), palette(draft.editingTheme));
    if (
      !matchesDraft &&
      (sourceChangedElsewhere || !same(palette(base.editingTheme), palette(current.editingTheme)))
    ) {
      conflicts.push("source theme");
    }
    merged.sourceTheme = draft.sourceTheme;
    merged.sourceId = draft.sourceId;
    merged.sourceLabel = draft.sourceLabel;
    if (draft.sourceKind) merged.sourceKind = draft.sourceKind;
    else delete merged.sourceKind;
    merged.editingTheme = structuredClone(draft.editingTheme);
  } else {
    for (const key of Object.keys(base.editingTheme.ui) as (keyof StoredTheme["ui"])[]) {
      const before = base.editingTheme.ui[key];
      const after = draft.editingTheme.ui[key];
      const latest = current.editingTheme.ui[key];
      if (before === after) continue;
      if (latest !== before && latest !== after) conflicts.push(`ui.${key}: ${latest} → ${after}`);
      merged.editingTheme.ui[key] = after;
    }
    for (const key of Object.keys(base.editingTheme.tokens) as (keyof StoredTheme["tokens"])[]) {
      const before = base.editingTheme.tokens[key].color;
      const after = draft.editingTheme.tokens[key].color;
      const latest = current.editingTheme.tokens[key].color;
      if (before === after) continue;
      if (latest !== before && latest !== after)
        conflicts.push(`token.${key}: ${latest} → ${after}`);
      merged.editingTheme.tokens[key].color = after;
    }
    merged.editingTheme.meta.lockedRoles = mergeLockedRoles(
      base.editingTheme.meta.lockedRoles,
      draft.editingTheme.meta.lockedRoles,
      current.editingTheme.meta.lockedRoles,
    );
  }

  const original = byId(base.savedVariants);
  const host = byId(current.savedVariants);
  const additions: Variant[] = [];
  for (const id of deleted) {
    // A missing item after slicing to the pin limit is not a user deletion.
    if (!original.has(id) || !host.has(id)) continue;
    if (!same(host.get(id), original.get(id))) conflicts.push(`variant: ${host.get(id)?.name}`);
    host.delete(id);
  }
  for (const [id, variant] of byId(draft.savedVariants)) {
    if (same(variant, original.get(id)) || same(variant, host.get(id))) continue;
    if (!same(host.get(id), original.get(id))) conflicts.push(`variant: ${variant.name}`);
    if (host.has(id)) host.set(id, variant);
    else additions.push(variant);
  }
  const variants = [...additions, ...host.values()];
  const overflow = variants.length > limit;
  if (!overflow) merged.savedVariants = variants;
  const changed =
    !same(source(merged), source(current)) ||
    !same(palette(merged.editingTheme), palette(current.editingTheme)) ||
    !same(variants, current.savedVariants ?? []);
  if (changed) {
    merged.updatedAt = Math.max(current.updatedAt, draft.updatedAt);
    merged.editingTheme.meta.updatedAt = merged.updatedAt;
  }
  return { merged, conflicts, overflow, changed };
}
