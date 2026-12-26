import { normalizeHexStrict } from "@/shared/model/hexUtils";
import {
  cloneTheme,
  lockedRolesOf,
  themeRoles,
  withLockedRoles,
  type Theme,
  type ThemeRole,
  type TokenKey,
} from "@/shared/model/models";
import type { FineTuneRoleKey } from "@/shared/infra/vscode";
import {
  ALL_FINE_TUNE_ROLES,
  MAX_STUDIO_SAVED_VARIANTS,
  cloneVariant,
  cloneVariants,
  isPlainObject,
  validateSavedVariant,
} from "@/extension/drafts/studioDraftPayload";
import type { StudioDraftVariant } from "@/shared/infra/vscodeBridge";

type SerializedPendingDelta = {
  roles?: Record<string, string>;
  replacedSource?: boolean;
  addedVariants?: StudioDraftVariant[];
  deletedVariantIds?: string[];
};

// A lock is one more edited role: its value is "true" or "false" instead of a color.
type EditedRole = FineTuneRoleKey | `lock.${ThemeRole}`;
const COLOR_ROLES: ReadonlySet<string> = new Set(ALL_FINE_TUNE_ROLES);
const LOCK_ROLES: ReadonlySet<string> = new Set(themeRoles.map((role) => `lock.${role}`));

const readRole = (theme: Theme, role: EditedRole): string => {
  if (role.startsWith("lock.")) {
    return String(lockedRolesOf(theme).includes(role.slice(5) as ThemeRole));
  }
  if (role.startsWith("ui.")) return theme.ui[role.slice(3) as keyof Theme["ui"]];
  return theme.tokens[role.slice(6) as TokenKey].color;
};

const writeRole = (theme: Theme, role: EditedRole, value: string): Theme => {
  if (role.startsWith("lock.")) {
    const others = lockedRolesOf(theme).filter((locked) => locked !== role.slice(5));
    return withLockedRoles(
      theme,
      value === "true" ? [...others, role.slice(5) as ThemeRole] : others,
    );
  }
  if (role.startsWith("ui.")) theme.ui[role.slice(3) as keyof Theme["ui"]] = value;
  else theme.tokens[role.slice(6) as TokenKey] = { color: value };
  return theme;
};

const parseRoleValue = (role: string, raw: unknown): string | null => {
  if (typeof raw !== "string") return null;
  if (LOCK_ROLES.has(role)) return raw === "true" || raw === "false" ? raw : null;
  return COLOR_ROLES.has(role) ? normalizeHexStrict(raw) : null;
};

// One window's unacknowledged edits. A receipt acknowledges only generations
// included in its write, so subsequent edits can still be rebased on the host.
export const createStudioDraftJournal = () => {
  const pendingRoleEdits = new Map<EditedRole, { value: string; gen: number }>();
  let pendingReplacedSourceGen = 0;
  const pendingAddedVariants = new Map<string, { variant: StudioDraftVariant; gen: number }>();
  const pendingDeletedVariants = new Map<string, number>();

  const hasPendingLocalDelta = (): boolean =>
    pendingRoleEdits.size > 0 ||
    pendingReplacedSourceGen > 0 ||
    pendingAddedVariants.size > 0 ||
    pendingDeletedVariants.size > 0;

  const clearAllPendingLocalDelta = () => {
    pendingRoleEdits.clear();
    pendingReplacedSourceGen = 0;
    pendingAddedVariants.clear();
    pendingDeletedVariants.clear();
  };

  const acknowledgeLocalDeltaUpTo = (ackedGen: number) => {
    for (const [role, entry] of pendingRoleEdits.entries()) {
      if (entry.gen <= ackedGen) {
        pendingRoleEdits.delete(role);
      }
    }
    if (pendingReplacedSourceGen > 0 && pendingReplacedSourceGen <= ackedGen) {
      pendingReplacedSourceGen = 0;
    }
    for (const [id, entry] of pendingAddedVariants.entries()) {
      if (entry.gen <= ackedGen) {
        pendingAddedVariants.delete(id);
      }
    }
    for (const [id, delGen] of pendingDeletedVariants.entries()) {
      if (delGen <= ackedGen) {
        pendingDeletedVariants.delete(id);
      }
    }
  };

  const serializePendingDelta = (): SerializedPendingDelta | undefined => {
    if (!hasPendingLocalDelta()) return undefined;
    const out: SerializedPendingDelta = {};
    if (pendingRoleEdits.size > 0) {
      const roles: Record<string, string> = {};
      for (const [role, entry] of pendingRoleEdits.entries()) {
        roles[role] = entry.value;
      }
      out.roles = roles;
    }
    if (pendingReplacedSourceGen > 0) {
      out.replacedSource = true;
    }
    if (pendingAddedVariants.size > 0) {
      const ordered = Array.from(pendingAddedVariants.values())
        .sort((a, b) => b.gen - a.gen)
        .map((entry) => entry.variant);
      out.addedVariants = cloneVariants(ordered);
    }
    if (pendingDeletedVariants.size > 0) {
      out.deletedVariantIds = Array.from(pendingDeletedVariants.keys());
    }
    return out;
  };

  const rebaseVariantsOntoHost = (
    hostVariants: StudioDraftVariant[] | undefined,
  ): { variants: StudioDraftVariant[]; overflowedLocalVariants: StudioDraftVariant[] } => {
    const remainingHost: StudioDraftVariant[] = [];
    const hostIndexById = new Map<string, number>();
    if (hostVariants) {
      for (const variant of cloneVariants(hostVariants)) {
        if (pendingDeletedVariants.has(variant.id)) continue;
        hostIndexById.set(variant.id, remainingHost.length);
        remainingHost.push(variant);
      }
    }

    const newLocalVariants: StudioDraftVariant[] = [];
    const overflowedLocalVariants: StudioDraftVariant[] = [];
    const orderedAdded = Array.from(pendingAddedVariants.values()).sort((a, b) => b.gen - a.gen);
    for (const entry of orderedAdded) {
      if (pendingDeletedVariants.has(entry.variant.id)) continue;
      const cloned = cloneVariant(entry.variant);
      const existingIdx = hostIndexById.get(cloned.id);
      if (existingIdx !== undefined) {
        remainingHost[existingIdx] = cloned;
      } else if (newLocalVariants.length + remainingHost.length < MAX_STUDIO_SAVED_VARIANTS) {
        newLocalVariants.push(cloned);
      } else {
        // Never silently evict an existing persisted variant from another window when at capacity.
        overflowedLocalVariants.push(cloned);
        pendingAddedVariants.delete(entry.variant.id);
      }
    }

    return {
      variants: [...newLocalVariants, ...remainingHost].slice(0, MAX_STUDIO_SAVED_VARIANTS),
      overflowedLocalVariants,
    };
  };

  const replayPendingRoleEditsOntoTheme = (baseTheme: Theme): Theme => {
    let next = cloneTheme(baseTheme);
    for (const [role, entry] of pendingRoleEdits) next = writeRole(next, role, entry.value);
    return next;
  };

  const restoreCachedDelta = (rawDelta: Record<string, unknown>, deltaGen: number): boolean => {
    let restoredAnyDelta = false;
    if (isPlainObject(rawDelta.roles)) {
      for (const [role, raw] of Object.entries(rawDelta.roles)) {
        const value = parseRoleValue(role, raw);
        if (value === null) continue;
        pendingRoleEdits.set(role as EditedRole, { value, gen: deltaGen });
        restoredAnyDelta = true;
      }
    }
    if (rawDelta.replacedSource === true) {
      pendingReplacedSourceGen = deltaGen;
      restoredAnyDelta = true;
    }
    if (Array.isArray(rawDelta.addedVariants)) {
      for (const candidate of rawDelta.addedVariants) {
        const valid = validateSavedVariant(candidate);
        if (!valid) continue;
        pendingAddedVariants.set(valid.id, { variant: valid, gen: deltaGen });
        restoredAnyDelta = true;
      }
    }
    if (Array.isArray(rawDelta.deletedVariantIds)) {
      for (const candidate of rawDelta.deletedVariantIds) {
        if (typeof candidate !== "string" || candidate.trim().length === 0) continue;
        pendingDeletedVariants.set(candidate, deltaGen);
        restoredAnyDelta = true;
      }
    }
    return restoredAnyDelta;
  };

  return {
    hasPending: hasPendingLocalDelta,
    clear: clearAllPendingLocalDelta,
    acknowledgeUpTo: acknowledgeLocalDeltaUpTo,
    serialize: serializePendingDelta,
    rebaseVariants: rebaseVariantsOntoHost,
    replayRoles: replayPendingRoleEditsOntoTheme,
    restoreCachedDelta,
    hasReplacement: () => pendingReplacedSourceGen > 0,
    deletedVariantIds: () => [...pendingDeletedVariants.keys()].slice(-MAX_STUDIO_SAVED_VARIANTS),
    recordRoleEdits(before: Theme, theme: Theme, colors: readonly FineTuneRoleKey[], gen: number) {
      const locks = themeRoles
        .map((role) => `lock.${role}` as const)
        .filter((role) => readRole(before, role) !== readRole(theme, role));
      for (const role of [...colors, ...locks]) {
        pendingRoleEdits.set(role, { value: readRole(theme, role), gen });
      }
    },
    recordSourceReplacement(gen: number) {
      pendingReplacedSourceGen = gen;
      pendingRoleEdits.clear();
    },
    recordVariantAdded(variant: StudioDraftVariant, gen: number) {
      pendingDeletedVariants.delete(variant.id);
      pendingAddedVariants.set(variant.id, { variant: cloneVariant(variant), gen });
    },
    recordVariantDeleted(id: string, gen: number) {
      pendingAddedVariants.delete(id);
      pendingDeletedVariants.set(id, gen);
    },
  };
};
