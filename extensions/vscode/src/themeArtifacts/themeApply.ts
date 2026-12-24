import {
  JOURNAL_VERSION,
  type AppliedState,
  type KeyBackup,
  type OwnedTextMateRule,
  type RootExistenceMap,
  type SemanticBackupEntry,
  type ThemePayload,
} from "../protocol/stateGuards";

// Only used to recover profiles that selected the retired theme slot.
export const HUEFY_THEME_LABEL = "Huefy";

export const BASE_COLOR_THEME = "Default Dark Modern";

export const THEME_SETTING_KEYS = [
  "editor.fontFamily",
  "editor.fontSize",
  "editor.lineHeight",
  "editor.fontLigatures",
  "terminal.integrated.fontFamily",
  "terminal.integrated.fontSize",
  "terminal.integrated.lineHeight",
] as const;

export type ThemeSettingKey = (typeof THEME_SETTING_KEYS)[number];

export type ThemeStateSnapshot = {
  workbench: Record<string, unknown>;
  token: Record<string, unknown>;
  semantic: Record<string, unknown>;
  settings: Partial<Record<ThemeSettingKey, unknown>>;
  colorTheme?: unknown;
  colorThemeExisted?: boolean;
  rootExisted?: RootExistenceMap;
};

type ThemeSettingUpdate = {
  key: ThemeSettingKey;
  value: unknown;
};

type ThemeApplyPlan = {
  appliedState: AppliedState;
  shouldWriteColorTheme: boolean;
  colorTheme?: string;
  workbench: Record<string, unknown>;
  token: Record<string, unknown>;
  semantic: Record<string, unknown>;
  settings: ThemeSettingUpdate[];
};

type ThemeRevertPlan = {
  appliedState: AppliedState;
  shouldWriteColorTheme: boolean;
  colorTheme: unknown;
  workbench: Record<string, unknown>;
  workbenchRootValue: Record<string, unknown> | undefined;
  token: Record<string, unknown>;
  tokenRootValue: Record<string, unknown> | undefined;
  semantic: Record<string, unknown>;
  semanticRootValue: Record<string, unknown> | undefined;
  settings: ThemeSettingUpdate[];
};

const hasOwn = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);

const isPlainObject = (input: unknown): input is Record<string, unknown> =>
  Boolean(input) && typeof input === "object" && !Array.isArray(input);

export const deepClone = <T>(value: T): T => {
  if (Array.isArray(value)) {
    return value.map((item) => deepClone(item)) as unknown as T;
  }
  if (isPlainObject(value)) {
    const copy: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      copy[key] = deepClone(entry);
    }
    return copy as T;
  }
  return value;
};

export const deepEqual = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!hasOwn(b, key) || !deepEqual(a[key], b[key])) return false;
    }
    return true;
  }
  return false;
};

const cloneBackupMap = (map: Record<string, KeyBackup> | undefined): Record<string, KeyBackup> => {
  const next: Record<string, KeyBackup> = {};
  if (!map) return next;
  for (const [key, backup] of Object.entries(map)) {
    next[key] = deepClone(backup);
  }
  return next;
};

const cloneAppliedState = (state: AppliedState | null): AppliedState => ({
  version: state?.version ?? JOURNAL_VERSION,
  workbench: cloneBackupMap(state?.workbench),
  token: cloneBackupMap(state?.token),
  semantic: cloneBackupMap(state?.semantic),
  settings: cloneBackupMap(state?.settings),
  colorTheme: state?.colorTheme ? deepClone(state.colorTheme) : null,
  ...(state?.ownedTextMateRules ? { ownedTextMateRules: deepClone(state.ownedTextMateRules) } : {}),
  ...(state?.pendingOwnedTextMateRules
    ? { pendingOwnedTextMateRules: deepClone(state.pendingOwnedTextMateRules) }
    : {}),
  ...(state?.textMateRulesExisted !== undefined
    ? { textMateRulesExisted: state.textMateRulesExisted }
    : {}),
  ...(state?.semanticEntries ? { semanticEntries: deepClone(state.semanticEntries) } : {}),
  ...(state?.semanticContainers ? { semanticContainers: deepClone(state.semanticContainers) } : {}),
  ...(state?.rootExisted ? { rootExisted: { ...state.rootExisted } } : {}),
});

const rememberOriginalAndApplied = (
  backupMap: Record<string, KeyBackup>,
  current: Record<string, unknown>,
  key: string,
  nextValue: unknown,
) => {
  const existed = hasOwn(current, key) && current[key] !== undefined;
  // A manual edit between two previews is the new value to restore.
  if (!hasOwn(backupMap, key) || !shouldRestoreKey(existed, current[key], backupMap[key])) {
    backupMap[key] = {
      existed,
      ...(existed ? { value: deepClone(current[key]) } : {}),
      appliedValue: deepClone(nextValue),
    };
    return;
  }
  const existing = backupMap[key];
  backupMap[key] = {
    existed: existing.existed,
    ...(hasOwn(existing, "value") ? { value: deepClone(existing.value) } : {}),
    appliedValue: deepClone(nextValue),
  };
};

const recordRootExistence = (
  appliedState: AppliedState,
  root: keyof RootExistenceMap,
  existed: boolean | undefined,
) => {
  if (existed === undefined) return;
  if (!appliedState.rootExisted) {
    appliedState.rootExisted = {};
  }
  if (appliedState.rootExisted[root] === undefined) {
    appliedState.rootExisted[root] = existed;
  }
};

const canonicalScopeSignature = (scope: string | string[]): string => {
  const list = Array.isArray(scope) ? scope : [scope];
  return list
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0)
    .sort()
    .join("|");
};

const asOwnedTextMateRule = (input: unknown): OwnedTextMateRule | null => {
  if (!isPlainObject(input)) return null;
  if (!isPlainObject(input.settings)) return null;
  const rawScope = input.scope;
  if (typeof rawScope === "string" && rawScope.trim().length > 0) {
    return {
      scope: rawScope,
      settings: deepClone(input.settings),
    };
  }
  if (Array.isArray(rawScope)) {
    const scopes = rawScope.filter(
      (item): item is string => typeof item === "string" && item.trim().length > 0,
    );
    if (scopes.length > 0) {
      return {
        scope: scopes,
        settings: deepClone(input.settings),
      };
    }
  }
  return null;
};

// An identical user rule may precede ours. Never downgrade the copy count
// when a later manual edit removes or changes the Huefy copy.
const countedRule = (rule: OwnedTextMateRule, rules: unknown) => {
  const { expectedCopies = 1, ...value } = rule;
  const copies = Array.isArray(rules) ? rules.filter((item) => deepEqual(item, value)).length : 0;
  return copies > expectedCopies ? { ...deepClone(rule), expectedCopies: copies } : deepClone(rule);
};

const ownedRuleIndex = (rules: unknown[], { expectedCopies = 1, ...value }: OwnedTextMateRule) => {
  let last = -1;
  let copies = 0;
  for (let i = rules.length - 1; i >= 0; i--) {
    if (!deepEqual(rules[i], value)) continue;
    if (last < 0) last = i;
    copies++;
    if (copies === expectedCopies) return last;
  }
  return -1;
};

const pathsEqual = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((segment, index) => segment === b[index]);

const addContainerIfMissing = (containers: string[][], targetPath: string[]) => {
  if (containers.some((existing) => pathsEqual(existing, targetPath))) return;
  containers.push([...targetPath]);
};

// A shorthand rule is backed up as one value. Once expanded, we only own its color.
const matchesExpandedForeground = (
  entry: SemanticBackupEntry,
  current: unknown,
  applied: unknown,
) =>
  entry.path.at(-2) === "rules" &&
  typeof entry.value === "string" &&
  isPlainObject(current) &&
  isPlainObject(applied) &&
  typeof applied.foreground === "string" &&
  current.foreground === applied.foreground;

const mergeSemanticRecursive = ({
  currentObj,
  incomingObj,
  pathPrefix,
  topLevelBackups,
  nestedEntries,
  createdContainers,
}: {
  currentObj: Record<string, unknown>;
  incomingObj: Record<string, unknown>;
  pathPrefix: string[];
  topLevelBackups: Record<string, KeyBackup>;
  nestedEntries: SemanticBackupEntry[];
  createdContainers: string[][];
}): Record<string, unknown> => {
  const result: Record<string, unknown> = deepClone(currentObj);

  for (const [key, incomingVal] of Object.entries(incomingObj)) {
    const entryPath = [...pathPrefix, key];
    const currentExists = hasOwn(result, key) && result[key] !== undefined;
    const currentVal = result[key];

    if (isPlainObject(incomingVal) && (!currentExists || isPlainObject(currentVal))) {
      // A shorthand color expands into an object. Keep one owner for its foreground;
      // older journals may already have a more recent backup on the child.
      if (entryPath.at(-2) === "rules" && typeof incomingVal.foreground === "string") {
        const rule = nestedEntries.find((entry) => pathsEqual(entry.path, entryPath));
        if (rule && typeof rule.value === "string") {
          const child = nestedEntries.find((entry) =>
            pathsEqual(entry.path, [...entryPath, "foreground"]),
          );
          const owned = child
            ? isPlainObject(currentVal) &&
              shouldRestoreKey(hasOwn(currentVal, "foreground"), currentVal.foreground, child)
            : matchesExpandedForeground(rule, currentVal, rule.appliedValue);
          if (!owned) {
            nestedEntries.splice(nestedEntries.indexOf(rule), 1);
          } else if (!child && Object.keys(incomingVal).length === 1) {
            rule.appliedValue = deepClone(incomingVal);
            result[key] = { ...(currentVal as Record<string, unknown>), ...incomingVal };
            continue;
          }
        }
      }
      if (!currentExists) {
        addContainerIfMissing(createdContainers, entryPath);
      }
      const nextChildBase = currentExists ? (currentVal as Record<string, unknown>) : {};
      result[key] = mergeSemanticRecursive({
        currentObj: nextChildBase,
        incomingObj: incomingVal,
        pathPrefix: entryPath,
        topLevelBackups,
        nestedEntries,
        createdContainers,
      });
      continue;
    }

    if (entryPath.length === 1) {
      rememberOriginalAndApplied(topLevelBackups, currentObj, key, incomingVal);
    } else {
      // A user replaced the object with a shorthand. Its old children no longer exist.
      if (typeof currentVal === "string" && entryPath.at(-2) === "rules") {
        for (let i = nestedEntries.length - 1; i >= 0; i--) {
          const path = nestedEntries[i].path;
          if (path.length > entryPath.length && entryPath.every((part, j) => path[j] === part))
            nestedEntries.splice(i, 1);
        }
      }
      const existingEntry = nestedEntries.find((entry) => pathsEqual(entry.path, entryPath));
      if (existingEntry) {
        if (
          !shouldRestoreKey(currentExists, currentVal, existingEntry) &&
          !matchesExpandedForeground(existingEntry, currentVal, existingEntry.appliedValue)
        ) {
          existingEntry.existed = currentExists;
          if (currentExists) existingEntry.value = deepClone(currentVal);
          else delete existingEntry.value;
        }
        existingEntry.appliedValue = deepClone(incomingVal);
        delete existingEntry.pendingAppliedValue;
      } else {
        nestedEntries.push({
          path: entryPath,
          existed: currentExists,
          ...(currentExists ? { value: deepClone(currentVal) } : {}),
          appliedValue: deepClone(incomingVal),
        });
      }
    }

    result[key] = deepClone(incomingVal);
  }

  return result;
};

export const makeEmptyAppliedState = (): AppliedState => ({
  workbench: {},
  token: {},
  semantic: {},
  settings: {},
  colorTheme: null,
});

export const hasOverlayEntries = (state: AppliedState | null): boolean =>
  Boolean(
    state &&
    (Object.keys(state.workbench).length > 0 ||
      Object.keys(state.token).length > 0 ||
      Object.keys(state.semantic).length > 0 ||
      Object.keys(state.settings).length > 0 ||
      (state.ownedTextMateRules?.length ?? 0) > 0 ||
      (state.pendingOwnedTextMateRules?.length ?? 0) > 0 ||
      (state.semanticEntries?.length ?? 0) > 0),
  );

export const hasAppliedEntries = (state: AppliedState | null): boolean =>
  Boolean(state && (hasOverlayEntries(state) || state.colorTheme !== null));

export const hasThemePayloadEntries = (payload: ThemePayload) =>
  Object.keys(payload["workbench.colorCustomizations"]).length > 0 ||
  Object.keys(payload["editor.tokenColorCustomizations"]).length > 0 ||
  Object.keys(payload["editor.semanticTokenColorCustomizations"]).length > 0 ||
  THEME_SETTING_KEYS.some((key) => payload[key] !== undefined);

const shouldRestoreKey = (
  currentExists: boolean,
  currentValue: unknown,
  backup: KeyBackup,
): boolean => {
  const hasCommitted = backup.appliedValue !== undefined;
  const hasPending = backup.pendingAppliedValue !== undefined;
  if (!hasCommitted && !hasPending) {
    return true;
  }
  if (!currentExists) return false;
  if (hasCommitted && deepEqual(currentValue, backup.appliedValue)) return true;
  if (hasPending && deepEqual(currentValue, backup.pendingAppliedValue)) return true;
  return false;
};

const buildThemeApplyPlan = ({
  appliedState,
  current,
  payload,
  includeSettings,
}: {
  appliedState: AppliedState | null;
  current: ThemeStateSnapshot;
  payload: ThemePayload;
  includeSettings: boolean;
}): ThemeApplyPlan => {
  const nextAppliedState = cloneAppliedState(appliedState);
  nextAppliedState.version = JOURNAL_VERSION;
  delete nextAppliedState.pendingOwnedTextMateRules;

  const workbenchEntries = Object.entries(payload["workbench.colorCustomizations"]);
  const workbench = deepClone(current.workbench);
  if (workbenchEntries.length > 0) {
    recordRootExistence(nextAppliedState, "workbench", current.rootExisted?.workbench);
    const incomingWorkbenchKeys = new Set(workbenchEntries.map(([key]) => key));
    // When a narrower Studio overlay (e.g. editor.* fine-tune) supersedes a broader
    // Huefy workbench apply (e.g. Theme Pack), restore stale Huefy-owned non-editor
    // chrome keys so VS Code panels/sidebars never remain painted with the old Pack.
    const isEditorOnlyWorkbenchUpdate = workbenchEntries.every(([key]) =>
      key.startsWith("editor."),
    );
    if (isEditorOnlyWorkbenchUpdate) {
      for (const [staleKey, backup] of Object.entries(nextAppliedState.workbench)) {
        if (incomingWorkbenchKeys.has(staleKey) || staleKey.startsWith("editor.")) {
          continue;
        }
        const currentExists = hasOwn(workbench, staleKey) && workbench[staleKey] !== undefined;
        if (shouldRestoreKey(currentExists, workbench[staleKey], backup)) {
          if (backup.existed) {
            workbench[staleKey] = deepClone(backup.value);
          } else {
            delete workbench[staleKey];
          }
        }
        delete nextAppliedState.workbench[staleKey];
      }
    }
    for (const [key, value] of workbenchEntries) {
      rememberOriginalAndApplied(nextAppliedState.workbench, current.workbench, key, value);
      workbench[key] = deepClone(value);
    }
  }

  const tokenPayload = payload["editor.tokenColorCustomizations"];
  const tokenEntries = Object.entries(tokenPayload);
  const token = deepClone(current.token);
  if (tokenEntries.length > 0) {
    recordRootExistence(nextAppliedState, "token", current.rootExisted?.token);
    for (const [key, value] of tokenEntries) {
      if (key === "textMateRules" && Array.isArray(value)) {
        const incomingRules = value
          .map(asOwnedTextMateRule)
          .filter((rule): rule is OwnedTextMateRule => rule !== null);
        if (incomingRules.length === 0) continue;

        if (nextAppliedState.textMateRulesExisted === undefined) {
          nextAppliedState.textMateRulesExisted =
            hasOwn(current.token, "textMateRules") && Array.isArray(current.token.textMateRules);
        }

        const currentRules: unknown[] = Array.isArray(token.textMateRules)
          ? deepClone(token.textMateRules)
          : [];
        const ownedRules = nextAppliedState.ownedTextMateRules
          ? deepClone(nextAppliedState.ownedTextMateRules)
          : [];

        for (const incomingRule of incomingRules) {
          const incomingSignature = canonicalScopeSignature(incomingRule.scope);
          const existingOwnedIndex = ownedRules.findIndex(
            (owned) => canonicalScopeSignature(owned.scope) === incomingSignature,
          );

          const previous = ownedRules[existingOwnedIndex];
          const matched = previous ? ownedRuleIndex(currentRules, previous) : -1;
          if (matched >= 0) currentRules[matched] = deepClone(incomingRule);
          else currentRules.push(deepClone(incomingRule));
          const owner = countedRule(incomingRule, currentRules);
          if (previous) ownedRules[existingOwnedIndex] = owner;
          else ownedRules.push(owner);
        }

        token.textMateRules = currentRules;
        nextAppliedState.ownedTextMateRules = ownedRules;
        continue;
      }

      rememberOriginalAndApplied(nextAppliedState.token, current.token, key, value);
      token[key] = deepClone(value);
    }
  }

  const semanticPayload = payload["editor.semanticTokenColorCustomizations"];
  let semantic = deepClone(current.semantic);
  if (Object.keys(semanticPayload).length > 0) {
    recordRootExistence(nextAppliedState, "semantic", current.rootExisted?.semantic);
    const nestedEntries = nextAppliedState.semanticEntries
      ? deepClone(nextAppliedState.semanticEntries)
      : [];
    const createdContainers = nextAppliedState.semanticContainers
      ? deepClone(nextAppliedState.semanticContainers)
      : [];

    semantic = mergeSemanticRecursive({
      currentObj: semantic,
      incomingObj: semanticPayload,
      pathPrefix: [],
      topLevelBackups: nextAppliedState.semantic,
      nestedEntries,
      createdContainers,
    });

    if (nestedEntries.length > 0) {
      nextAppliedState.semanticEntries = nestedEntries;
    }
    if (createdContainers.length > 0) {
      nextAppliedState.semanticContainers = createdContainers;
    }
  }

  const settings: ThemeSettingUpdate[] = [];
  if (includeSettings) {
    for (const key of THEME_SETTING_KEYS) {
      const value = payload[key];
      if (value === undefined) continue;
      rememberOriginalAndApplied(
        nextAppliedState.settings,
        current.settings as Record<string, unknown>,
        key,
        value,
      );
      settings.push({ key, value });
    }
  }

  // Color overlays NEVER write or back up workbench.colorTheme.
  return {
    appliedState: nextAppliedState,
    shouldWriteColorTheme: false,
    workbench,
    token,
    semantic,
    settings,
  };
};

export const buildApplyPlan = ({
  appliedState,
  current,
  payload,
  colorsOnly = false,
}: {
  appliedState: AppliedState | null;
  current: ThemeStateSnapshot;
  payload: ThemePayload;
  colorsOnly?: boolean;
}): ThemeApplyPlan =>
  buildThemeApplyPlan({
    appliedState,
    current,
    payload,
    includeSettings: !colorsOnly,
  });

export const buildLiveApplyPlan = ({
  appliedState,
  current,
  payload,
}: {
  appliedState: AppliedState | null;
  current: ThemeStateSnapshot;
  payload: ThemePayload;
}): ThemeApplyPlan =>
  buildThemeApplyPlan({
    appliedState,
    current,
    payload,
    includeSettings: false,
  });

const readNestedSemanticValue = (
  root: Record<string, unknown>,
  entryPath: string[],
): { existed: boolean; value?: unknown } => {
  let cursor: Record<string, unknown> = root;
  for (let i = 0; i < entryPath.length - 1; i += 1) {
    const segment = entryPath[i];
    if (!hasOwn(cursor, segment) || !isPlainObject(cursor[segment])) {
      return { existed: false };
    }
    cursor = cursor[segment] as Record<string, unknown>;
  }
  const leafKey = entryPath[entryPath.length - 1];
  if (hasOwn(cursor, leafKey) && cursor[leafKey] !== undefined) {
    return { existed: true, value: cursor[leafKey] };
  }
  return { existed: false };
};

const reconcileBackupEntry = (
  backup: KeyBackup,
  currentExists: boolean,
  currentValue: unknown,
): KeyBackup | null => {
  if (backup.pendingAppliedValue === undefined) {
    if (backup.appliedValue !== undefined) return deepClone(backup);
    // Only legacy overlays can lack an owner. When carrying one into v2,
    // keep its original but limit future restores to the value observed now.
    return currentExists ? { ...deepClone(backup), appliedValue: deepClone(currentValue) } : null;
  }
  const next: KeyBackup = {
    existed: backup.existed,
    ...(hasOwn(backup, "value") ? { value: deepClone(backup.value) } : {}),
  };
  if (currentExists && deepEqual(currentValue, backup.pendingAppliedValue)) {
    next.appliedValue = deepClone(backup.pendingAppliedValue);
    return next;
  }
  if (backup.appliedValue !== undefined) {
    next.appliedValue = deepClone(backup.appliedValue);
    return next;
  }
  // Pending-only entry that never landed in settings: discard ownership rather than
  // converting it into an unconditional legacy backup that could wipe external edits.
  return null;
};

// Apply appends one rule per scope and replaces it in place. After a failed
// save, the last match is ours; a matching earlier rule can belong to the user.
const resolveOwnedRules = (state: AppliedState, rules: unknown): OwnedTextMateRule[] => {
  const committed = state.ownedTextMateRules ?? [];
  if (!state.pendingOwnedTextMateRules?.length || !Array.isArray(rules)) return committed;
  const owned = new Map(committed.map((rule) => [canonicalScopeSignature(rule.scope), rule]));
  for (const pending of state.pendingOwnedTextMateRules) {
    const scope = canonicalScopeSignature(pending.scope);
    const previous = owned.get(scope);
    const priorIndex = previous ? ownedRuleIndex(rules, previous) : -1;
    if (ownedRuleIndex(rules, pending) > priorIndex) owned.set(scope, pending);
  }
  return [...owned.values()];
};

/**
 * Reconcile any unresolved in-flight `pendingAppliedValue` / `pendingOwnedTextMateRules`
 * against the actual current global settings BEFORE preparing a subsequent transaction,
 * promoting landed pending writes and discarding unlanded pending-only ownership.
 */
export const reconcilePendingAppliedState = (
  state: AppliedState | null,
  current: ThemeStateSnapshot,
): AppliedState | null => {
  if (!state) return null;
  const reconciled = cloneAppliedState(state);

  for (const [key, backup] of Object.entries(reconciled.workbench)) {
    const exists = hasOwn(current.workbench, key) && current.workbench[key] !== undefined;
    const next = reconcileBackupEntry(backup, exists, current.workbench[key]);
    if (next) reconciled.workbench[key] = next;
    else delete reconciled.workbench[key];
  }

  for (const [key, backup] of Object.entries(reconciled.token)) {
    const exists = hasOwn(current.token, key) && current.token[key] !== undefined;
    const next = reconcileBackupEntry(backup, exists, current.token[key]);
    if (next) reconciled.token[key] = next;
    else delete reconciled.token[key];
  }

  if (reconciled.pendingOwnedTextMateRules && reconciled.pendingOwnedTextMateRules.length > 0) {
    const mergedOwned = resolveOwnedRules(reconciled, current.token.textMateRules);
    if (mergedOwned.length > 0) {
      reconciled.ownedTextMateRules = mergedOwned;
    } else {
      delete reconciled.ownedTextMateRules;
    }
    delete reconciled.pendingOwnedTextMateRules;
  }

  for (const [key, backup] of Object.entries(reconciled.semantic)) {
    const exists = hasOwn(current.semantic, key) && current.semantic[key] !== undefined;
    const next = reconcileBackupEntry(backup, exists, current.semantic[key]);
    if (next) reconciled.semantic[key] = next;
    else delete reconciled.semantic[key];
  }

  if (reconciled.semanticEntries && reconciled.semanticEntries.length > 0) {
    const nextEntries: SemanticBackupEntry[] = [];
    for (const entry of reconciled.semanticEntries) {
      // A manual shorthand replaces the entire rule. Retire old children
      // before preparing a journal, not just when merging the final payload.
      if (
        entry.path.at(-3) === "rules" &&
        typeof readNestedSemanticValue(current.semantic, entry.path.slice(0, -1)).value === "string"
      )
        continue;
      const actual = readNestedSemanticValue(current.semantic, entry.path);
      if (entry.pendingAppliedValue === undefined) {
        const backup = reconcileBackupEntry(entry, actual.existed, actual.value);
        if (backup) nextEntries.push({ ...backup, path: [...entry.path] });
        continue;
      }
      const nextEntry: SemanticBackupEntry = {
        path: [...entry.path],
        existed: entry.existed,
        ...(hasOwn(entry, "value") ? { value: deepClone(entry.value) } : {}),
      };
      if (
        actual.existed &&
        (deepEqual(actual.value, entry.pendingAppliedValue) ||
          matchesExpandedForeground(entry, actual.value, entry.pendingAppliedValue))
      ) {
        nextEntry.appliedValue = deepClone(entry.pendingAppliedValue);
        nextEntries.push(nextEntry);
      } else if (entry.appliedValue !== undefined) {
        nextEntry.appliedValue = deepClone(entry.appliedValue);
        nextEntries.push(nextEntry);
      }
      // Otherwise discard unlanded pending-only semantic entry.
    }
    if (nextEntries.length > 0) {
      reconciled.semanticEntries = nextEntries;
    } else {
      delete reconciled.semanticEntries;
    }
  }

  for (const [key, backup] of Object.entries(reconciled.settings)) {
    const settingKey = key as ThemeSettingKey;
    const exists =
      hasOwn(current.settings, settingKey) && current.settings[settingKey] !== undefined;
    const next = reconcileBackupEntry(backup, exists, current.settings[settingKey]);
    if (next) reconciled.settings[key] = next;
    else delete reconciled.settings[key];
  }

  if (reconciled.colorTheme && reconciled.colorTheme.pendingAppliedValue !== undefined) {
    const exists =
      current.colorThemeExisted ??
      (hasOwn(current, "colorTheme") && current.colorTheme !== undefined);
    reconciled.colorTheme = reconcileBackupEntry(reconciled.colorTheme, exists, current.colorTheme);
  }

  return hasAppliedEntries(reconciled) ? reconciled : null;
};

const prepareKeyBackup = (prev: KeyBackup | undefined, next: KeyBackup): KeyBackup => {
  const prepared: KeyBackup = {
    existed: next.existed,
    ...(hasOwn(next, "value") ? { value: deepClone(next.value) } : {}),
  };
  if (prev && prev.appliedValue !== undefined) {
    prepared.appliedValue = deepClone(prev.appliedValue);
  }
  if (next.appliedValue !== undefined) {
    if (!prev || !deepEqual(prev.appliedValue, next.appliedValue)) {
      prepared.pendingAppliedValue = deepClone(next.appliedValue);
    } else if (prepared.appliedValue === undefined) {
      prepared.appliedValue = deepClone(next.appliedValue);
    }
  }
  return prepared;
};

const prepareBackupMap = (
  prevMap: Record<string, KeyBackup> | undefined,
  nextMap: Record<string, KeyBackup>,
): Record<string, KeyBackup> => {
  // A narrower overlay may be dropping keys. Until that write commits, their
  // old values can still be on disk and must remain recoverable.
  const out: Record<string, KeyBackup> = deepClone(prevMap ?? {});
  for (const [key, nextBackup] of Object.entries(nextMap)) {
    const prevBackup = prevMap && hasOwn(prevMap, key) ? prevMap[key] : undefined;
    out[key] = prepareKeyBackup(prevBackup, nextBackup);
  }
  return out;
};

/**
 * Construct a durable pre-write journal preserving the last committed `appliedValue`
 * alongside the in-flight `pendingAppliedValue` so a crash or failed write never
 * orphans settings or misclassifies a previously applied Huefy color as a user edit.
 */
export const buildPreparedJournalState = (
  previous: AppliedState | null,
  next: AppliedState,
  plannedRules?: unknown,
  previousRules?: unknown,
): AppliedState => {
  const textMateRulesExisted = previous?.textMateRulesExisted ?? next.textMateRulesExisted;
  const containers = deepClone(previous?.semanticContainers ?? []);
  for (const path of next.semanticContainers ?? []) addContainerIfMissing(containers, path);
  const prepared: AppliedState = {
    version: next.version ?? JOURNAL_VERSION,
    workbench: prepareBackupMap(previous?.workbench, next.workbench),
    token: prepareBackupMap(previous?.token, next.token),
    semantic: prepareBackupMap(previous?.semantic, next.semantic),
    settings: prepareBackupMap(previous?.settings, next.settings),
    colorTheme: next.colorTheme
      ? prepareKeyBackup(previous?.colorTheme ?? undefined, next.colorTheme)
      : null,
    ...(textMateRulesExisted !== undefined ? { textMateRulesExisted } : {}),
    ...(containers.length ? { semanticContainers: containers } : {}),
    ...(previous?.rootExisted || next.rootExisted
      ? { rootExisted: { ...previous?.rootExisted, ...next.rootExisted } }
      : {}),
  };

  if (previous?.ownedTextMateRules?.length) {
    prepared.ownedTextMateRules = previous.ownedTextMateRules.map((rule) =>
      countedRule(rule, previousRules),
    );
  }
  if (
    next.ownedTextMateRules?.length &&
    !deepEqual(previous?.ownedTextMateRules, next.ownedTextMateRules)
  ) {
    prepared.pendingOwnedTextMateRules = next.ownedTextMateRules.map((rule) =>
      countedRule(rule, plannedRules),
    );
  }

  if (next.semanticEntries && next.semanticEntries.length > 0) {
    prepared.semanticEntries = next.semanticEntries.map((nextEntry) => {
      const prevEntry = previous?.semanticEntries?.find((candidate) =>
        pathsEqual(candidate.path, nextEntry.path),
      );
      return { path: [...nextEntry.path], ...prepareKeyBackup(prevEntry, nextEntry) };
    });
  }
  for (const entry of previous?.semanticEntries ?? []) {
    if (!prepared.semanticEntries?.some((item) => pathsEqual(item.path, entry.path))) {
      (prepared.semanticEntries ??= []).push(deepClone(entry));
    }
  }

  return prepared;
};

const revertSemanticEntry = (root: Record<string, unknown>, entry: SemanticBackupEntry) => {
  let cursor: Record<string, unknown> = root;
  for (let i = 0; i < entry.path.length - 1; i += 1) {
    const segment = entry.path[i];
    if (!hasOwn(cursor, segment) || !isPlainObject(cursor[segment])) {
      return;
    }
    cursor = cursor[segment] as Record<string, unknown>;
  }

  const leafKey = entry.path[entry.path.length - 1];
  const currentExists = hasOwn(cursor, leafKey) && cursor[leafKey] !== undefined;
  const currentValue = cursor[leafKey];

  const hasCommitted = entry.appliedValue !== undefined;
  const hasPending = entry.pendingAppliedValue !== undefined;
  if (hasCommitted || hasPending) {
    const matchesCommitted =
      hasCommitted && currentExists && deepEqual(currentValue, entry.appliedValue);
    const matchesPending =
      hasPending && currentExists && deepEqual(currentValue, entry.pendingAppliedValue);
    if (!matchesCommitted && !matchesPending) {
      if (
        isPlainObject(currentValue) &&
        (matchesExpandedForeground(entry, currentValue, entry.appliedValue) ||
          matchesExpandedForeground(entry, currentValue, entry.pendingAppliedValue))
      ) {
        currentValue.foreground = entry.value;
      }
      return;
    }
  }

  if (entry.existed) {
    cursor[leafKey] = deepClone(entry.value);
  } else {
    delete cursor[leafKey];
  }
};

const cleanupEmptySemanticContainer = (root: Record<string, unknown>, containerPath: string[]) => {
  if (containerPath.length === 0) return;
  let parent: Record<string, unknown> = root;
  for (let i = 0; i < containerPath.length - 1; i += 1) {
    const segment = containerPath[i];
    if (!hasOwn(parent, segment) || !isPlainObject(parent[segment])) {
      return;
    }
    parent = parent[segment] as Record<string, unknown>;
  }

  const leafKey = containerPath[containerPath.length - 1];
  const target = parent[leafKey];
  if (isPlainObject(target) && Object.keys(target).length === 0) {
    delete parent[leafKey];
  }
};

export const buildRevertPlan = ({
  appliedState,
  current,
}: {
  appliedState: AppliedState;
  current: ThemeStateSnapshot;
}): ThemeRevertPlan | null => {
  if (!hasAppliedEntries(appliedState)) {
    return null;
  }

  const workbench = deepClone(current.workbench);
  for (const [key, backup] of Object.entries(appliedState.workbench)) {
    const currentExists = hasOwn(workbench, key) && workbench[key] !== undefined;
    if (!shouldRestoreKey(currentExists, workbench[key], backup)) {
      continue;
    }
    if (backup.existed) {
      workbench[key] = deepClone(backup.value);
      continue;
    }
    delete workbench[key];
  }

  const token = deepClone(current.token);
  const ownedRulesToRemove = resolveOwnedRules(appliedState, token.textMateRules);
  const hasOwnedTextMateRules = ownedRulesToRemove.length > 0;

  for (const [key, backup] of Object.entries(appliedState.token)) {
    if (key === "textMateRules" && hasOwnedTextMateRules) continue;
    const currentExists = hasOwn(token, key) && token[key] !== undefined;
    if (!shouldRestoreKey(currentExists, token[key], backup)) {
      continue;
    }
    if (backup.existed) {
      token[key] = deepClone(backup.value);
      continue;
    }
    delete token[key];
  }

  if (hasOwnedTextMateRules && Array.isArray(token.textMateRules)) {
    const nextRules = deepClone(token.textMateRules);
    for (const ownedRule of ownedRulesToRemove) {
      const index = ownedRuleIndex(nextRules, ownedRule);
      if (index >= 0) nextRules.splice(index, 1);
    }

    if (nextRules.length === 0 && appliedState.textMateRulesExisted === false) {
      delete token.textMateRules;
    } else {
      token.textMateRules = nextRules;
    }
  }

  const semantic = deepClone(current.semantic);
  // Older Live journals can back up a shorthand rule and then its foreground.
  // Unwind the child first so the parent can still match its applied value.
  const entries = [...(appliedState.semanticEntries ?? [])].sort(
    (a, b) => b.path.length - a.path.length,
  );
  for (const entry of entries) {
    // A 0.1.0 parent can still match a color the user manually restored after
    // the last child write. Compare that child against the untouched snapshot.
    if (typeof entry.value === "string" && entry.path.at(-2) === "rules") {
      const child = entries.find((item) => pathsEqual(item.path, [...entry.path, "foreground"]));
      if (child?.appliedValue !== undefined) {
        const actual = readNestedSemanticValue(current.semantic, child.path);
        if (!shouldRestoreKey(actual.existed, actual.value, child)) continue;
      }
    }
    revertSemanticEntry(semantic, entry);
  }
  const sortedContainers = [...(appliedState.semanticContainers ?? [])].sort(
    (a, b) => b.length - a.length,
  );
  for (const containerPath of sortedContainers) {
    cleanupEmptySemanticContainer(semantic, containerPath);
  }
  for (const [key, backup] of Object.entries(appliedState.semantic)) {
    const currentExists = hasOwn(semantic, key) && semantic[key] !== undefined;
    if (!shouldRestoreKey(currentExists, semantic[key], backup)) {
      continue;
    }
    if (backup.existed) {
      semantic[key] = deepClone(backup.value);
      continue;
    }
    delete semantic[key];
  }

  const settings: ThemeSettingUpdate[] = [];
  for (const [key, backup] of Object.entries(appliedState.settings)) {
    const settingKey = key as ThemeSettingKey;
    const currentExists =
      hasOwn(current.settings, settingKey) && current.settings[settingKey] !== undefined;
    const currentValue = current.settings[settingKey];
    if (!shouldRestoreKey(currentExists, currentValue, backup)) {
      continue;
    }
    settings.push({
      key: settingKey,
      value: backup.existed ? deepClone(backup.value) : undefined,
    });
  }

  let shouldWriteColorTheme = false;
  let colorTheme: unknown = undefined;

  if (appliedState.colorTheme !== null) {
    const currentColorThemeExisted =
      current.colorThemeExisted ??
      (hasOwn(current, "colorTheme") && current.colorTheme !== undefined);
    const currentColorThemeValue = current.colorTheme;

    const hasCommittedColorTheme = appliedState.colorTheme.appliedValue !== undefined;
    const hasPendingColorTheme = appliedState.colorTheme.pendingAppliedValue !== undefined;
    if (hasCommittedColorTheme || hasPendingColorTheme) {
      const matchesCommitted =
        hasCommittedColorTheme &&
        currentColorThemeExisted &&
        deepEqual(currentColorThemeValue, appliedState.colorTheme.appliedValue);
      const matchesPending =
        hasPendingColorTheme &&
        currentColorThemeExisted &&
        deepEqual(currentColorThemeValue, appliedState.colorTheme.pendingAppliedValue);
      if (matchesCommitted || matchesPending) {
        shouldWriteColorTheme = true;
        colorTheme = appliedState.colorTheme.existed ? appliedState.colorTheme.value : undefined;
      }
    } else {
      // Legacy journal without appliedValue: restore base ONLY when current is
      // Default Dark Modern or Huefy; preserve any other selection or explicit removal.
      if (
        currentColorThemeExisted &&
        (currentColorThemeValue === BASE_COLOR_THEME ||
          currentColorThemeValue === HUEFY_THEME_LABEL)
      ) {
        shouldWriteColorTheme = true;
        colorTheme = appliedState.colorTheme.existed ? appliedState.colorTheme.value : undefined;
      }
    }
  }

  const workbenchRootValue =
    Object.keys(workbench).length === 0 && appliedState.rootExisted?.workbench === false
      ? undefined
      : workbench;
  const tokenRootValue =
    Object.keys(token).length === 0 && appliedState.rootExisted?.token === false
      ? undefined
      : token;
  const semanticRootValue =
    Object.keys(semantic).length === 0 && appliedState.rootExisted?.semantic === false
      ? undefined
      : semantic;

  return {
    appliedState: makeEmptyAppliedState(),
    shouldWriteColorTheme,
    colorTheme,
    workbench,
    workbenchRootValue,
    token,
    tokenRootValue,
    semantic,
    semanticRootValue,
    settings,
  };
};
