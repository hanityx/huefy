import {
  isThemeSnapshotEqual,
  isThemeVisualEqual,
  PORTABLE_SOURCE_ROLES,
  samePaletteBase,
  samePaletteColor,
} from "@/app/history/history";
import type { StoredTheme } from "@/shared/infra/storage";
import {
  cloneTheme,
  lockedRolesOf,
  tokenKeys,
  withLockedRoles,
  type Theme,
} from "@/shared/model/models";
import { mergeLockedRoles } from "../../../extensions/vscode/src/protocol/studioDraft";

const sameSource = (a: Theme, b: Theme) =>
  a.meta.portableSource?.id === b.meta.portableSource?.id &&
  a.meta.pinId === b.meta.pinId &&
  samePaletteBase(a.meta.paletteBase, b.meta.paletteBase);

// Merge only fields changed by this tab. A divergent edit to the very same
// field keeps two complete snapshots rather than silently picking a value.
const mergeFields = <T extends object, K extends keyof T = keyof T>(
  base: T,
  local: T,
  result: T,
  keys: readonly K[] = Object.keys(base) as K[],
  same: (left: T[K], right: T[K]) => boolean = Object.is,
) => {
  for (const key of keys) {
    if (same(base[key], local[key])) continue;
    if (!same(result[key], base[key]) && !same(result[key], local[key])) return false;
    if (local[key] === undefined) delete result[key];
    else result[key] = local[key];
  }
  return true;
};

const mergeEdits = (base: Theme, local: Theme, stored: Theme): Theme | null => {
  const merged = cloneTheme(stored);
  if (
    !mergeFields(base, local, merged, ["name"]) ||
    !mergeFields(base.ui, local.ui, merged.ui, undefined, samePaletteColor) ||
    !mergeFields(base.typography, local.typography, merged.typography)
  )
    return null;
  for (const key of tokenKeys) {
    if (
      !mergeFields(
        base.tokens[key],
        local.tokens[key],
        merged.tokens[key],
        ["color"],
        samePaletteColor,
      )
    )
      return null;
  }

  const source = stored.meta.portableSource;
  if (source && base.meta.portableSource && local.meta.portableSource) {
    const edits = { ...source.edits };
    if (
      !mergeFields(
        base.meta.portableSource.edits,
        local.meta.portableSource.edits,
        edits,
        PORTABLE_SOURCE_ROLES,
        samePaletteColor,
      )
    )
      return null;
    merged.meta.portableSource = { id: source.id, edits };
  }

  merged.meta.updatedAt = Math.max(local.meta.updatedAt, stored.meta.updatedAt);
  return withLockedRoles(
    merged,
    mergeLockedRoles(lockedRolesOf(base), lockedRolesOf(local), lockedRolesOf(stored)),
  );
};

type SavePlan =
  | { kind: "recover" }
  | { kind: "replace"; theme: Theme; backup?: Theme }
  | { kind: "merge"; theme: Theme };

export const planThemeSave = (
  base: StoredTheme,
  local: Theme,
  stored: StoredTheme | null,
  replaced = false,
): SavePlan => {
  if (replaced || !sameSource(base, local)) {
    // An explicit import, Remix or pin wins. Protect any intervening edits
    // made in another tab while this replacement was waiting to be saved.
    const intervening =
      stored && stored.revision !== base.revision && !isThemeSnapshotEqual(local, stored);
    return { kind: "replace", theme: local, backup: intervening ? stored : undefined };
  }
  if (!stored) return { kind: "merge", theme: local };

  // Legacy v1 drafts acquire a comparison palette on load, before it is on disk.
  const latest =
    !stored.meta.paletteBase && base.meta.paletteBase && isThemeVisualEqual(base, stored)
      ? { ...stored, meta: { ...stored.meta, paletteBase: base.meta.paletteBase } }
      : stored;
  if ((base.sourceRevision ?? 0) !== (stored.sourceRevision ?? 0) || !sameSource(base, latest)) {
    return { kind: "recover" };
  }
  const merged = mergeEdits(base, local, latest);
  return merged ? { kind: "merge", theme: merged } : { kind: "recover" };
};
