// Plans overlay applies, pre-write journals, pending reconciliation, and reverts.
// Maps v1/v2 AppliedState <-> unified TrackedEntry paths via a lossless codec
// (unpackTrackedEntries / packAppliedState) with one path accessor and one
// ownership check, keeping TextMate array rules specialized.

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
export const COLOR_ROOTS = [
  ["workbench", "workbench.colorCustomizations"],
  ["token", "editor.tokenColorCustomizations"],
  ["semantic", "editor.semanticTokenColorCustomizations"],
] as const;
export type ColorRoot = (typeof COLOR_ROOTS)[number][0];
export type JournalRootKey = ColorRoot | "colorTheme" | "setting";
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

type ThemeSettingUpdate = { key: ThemeSettingKey; value: unknown };
type SnapshotHit = { existed: boolean; value?: unknown };
type TrackedEntry = {
  path: readonly string[];
  existed: boolean;
  before?: unknown;
  applied?: unknown;
  pending?: unknown;
};
type JournalMeta = Pick<
  AppliedState,
  | "ownedTextMateRules"
  | "pendingOwnedTextMateRules"
  | "textMateRulesExisted"
  | "semanticContainers"
  | "rootExisted"
> & { version: number };
type RevertDraft = {
  snapshot: ThemeStateSnapshot;
  settings: ThemeSettingUpdate[];
  shouldWriteColorTheme: boolean;
  colorTheme: unknown;
};

const ROOT_META_KEYS: Partial<Record<ColorRoot, readonly (keyof AppliedState)[]>> = {
  token: ["ownedTextMateRules", "pendingOwnedTextMateRules", "textMateRulesExisted"],
  semantic: ["semanticEntries", "semanticContainers"],
};
const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
export const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v);
const pathsEqual = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((s, i) => s === b[i]);
const pathKey = (path: readonly string[]) => JSON.stringify(path);

export const deepClone = <T>(value: T): T => {
  if (Array.isArray(value)) return value.map((item) => deepClone(item)) as unknown as T;
  if (!isPlainObject(value)) return value;
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) copy[k] = deepClone(v);
  return copy as T;
};

export const deepEqual = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => hasOwn(b, k) && deepEqual(a[k], b[k]))
  );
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
    (COLOR_ROOTS.some(([r]) => Object.keys(state[r]).length > 0) ||
      Object.keys(state.settings).length > 0 ||
      state.ownedTextMateRules?.length ||
      state.pendingOwnedTextMateRules?.length ||
      state.semanticEntries?.length),
  );
export const hasAppliedEntries = (state: AppliedState | null): boolean =>
  Boolean(state && (hasOverlayEntries(state) || state.colorTheme !== null));
export const hasThemePayloadEntries = (payload: ThemePayload) =>
  COLOR_ROOTS.some(([, k]) => Object.keys(payload[k]).length > 0) ||
  THEME_SETTING_KEYS.some((k) => payload[k] !== undefined);

export const clearJournalRoot = (state: AppliedState, root: JournalRootKey, key?: string): void => {
  if (root === "colorTheme") state.colorTheme = null;
  else if (root === "setting") {
    if (key) delete state.settings[key];
  } else {
    state[root] = {};
    for (const field of ROOT_META_KEYS[root] ?? []) delete state[field];
  }
};

export const replaceJournalRoot = (
  target: AppliedState,
  source: AppliedState,
  root: JournalRootKey,
  key?: string,
): AppliedState => {
  const merged = deepClone(target);
  if (root === "colorTheme")
    merged.colorTheme = source.colorTheme ? deepClone(source.colorTheme) : null;
  else if (root === "setting") {
    if (key && source.settings[key]) merged.settings[key] = deepClone(source.settings[key]);
  } else {
    const prevTmExisted = merged.textMateRulesExisted;
    clearJournalRoot(merged, root);
    merged[root] = deepClone(source[root]);
    if (source.rootExisted?.[root] !== undefined)
      merged.rootExisted = { ...merged.rootExisted, [root]: source.rootExisted[root] };
    for (const field of ROOT_META_KEYS[root] ?? []) {
      if (field === "pendingOwnedTextMateRules") continue;
      const val = source[field] ?? (field === "textMateRulesExisted" ? prevTmExisted : undefined);
      if (val !== undefined) (merged as Record<string, unknown>)[field] = deepClone(val);
    }
  }
  return merged;
};

const copyMeta = (src: Partial<JournalMeta> | null | undefined, version: number): JournalMeta => {
  const meta: JournalMeta = { version };
  if (src?.ownedTextMateRules?.length) meta.ownedTextMateRules = deepClone(src.ownedTextMateRules);
  if (src?.pendingOwnedTextMateRules?.length)
    meta.pendingOwnedTextMateRules = deepClone(src.pendingOwnedTextMateRules);
  if (src?.textMateRulesExisted !== undefined) meta.textMateRulesExisted = src.textMateRulesExisted;
  if (src?.semanticContainers?.length) meta.semanticContainers = deepClone(src.semanticContainers);
  if (src?.rootExisted && Object.keys(src.rootExisted).length)
    meta.rootExisted = { ...src.rootExisted };
  return meta;
};

const toEntry = (path: readonly string[], b: KeyBackup): TrackedEntry => ({
  path: [...path],
  existed: b.existed,
  ...(hasOwn(b, "value") && { before: deepClone(b.value) }),
  ...(b.appliedValue !== undefined && { applied: deepClone(b.appliedValue) }),
  ...(b.pendingAppliedValue !== undefined && { pending: deepClone(b.pendingAppliedValue) }),
});

const toBackup = (e: TrackedEntry): KeyBackup => ({
  existed: e.existed,
  ...(hasOwn(e, "before") && { value: deepClone(e.before) }),
  ...(e.applied !== undefined && { appliedValue: deepClone(e.applied) }),
  ...(e.pending !== undefined && { pendingAppliedValue: deepClone(e.pending) }),
});

const unpackTrackedEntries = (state: AppliedState | null) => {
  const entries: TrackedEntry[] = [];
  if (state) {
    for (const [r] of COLOR_ROOTS)
      for (const [k, b] of Object.entries(state[r])) entries.push(toEntry([r, k], b));
    for (const e of state.semanticEntries ?? []) entries.push(toEntry(["semantic", ...e.path], e));
    for (const [k, b] of Object.entries(state.settings)) entries.push(toEntry(["settings", k], b));
    if (state.colorTheme) entries.push(toEntry(["colorTheme"], state.colorTheme));
  }
  return { entries, meta: copyMeta(state, state?.version ?? JOURNAL_VERSION) };
};

const packAppliedState = (entries: TrackedEntry[], meta: JournalMeta): AppliedState => {
  const state: AppliedState = { ...makeEmptyAppliedState(), ...copyMeta(meta, meta.version) };
  const sem: SemanticBackupEntry[] = [];
  for (const entry of entries) {
    const [r, ...rest] = entry.path;
    const b = toBackup(entry);
    if (r === "colorTheme") state.colorTheme = b;
    else if (r === "settings") state.settings[rest[0]] = b;
    else if (r === "semantic" && rest.length > 1) sem.push({ path: [...rest], ...b });
    else if (r === "workbench" || r === "token" || r === "semantic") state[r][rest[0]] = b;
  }
  if (sem.length) state.semanticEntries = sem;
  return state;
};

export const walkObjectPath = (root: Record<string, unknown>, path: readonly string[]) => {
  if (!path.length) return null;
  let cur = root;
  for (let i = 0; i < path.length - 1; i += 1) {
    if (!hasOwn(cur, path[i]) || !isPlainObject(cur[path[i]])) return null;
    cur = cur[path[i]] as Record<string, unknown>;
  }
  return [cur, path[path.length - 1]] as const;
};

const walkSnapshot = (s: ThemeStateSnapshot, [root, ...rest]: readonly string[]) => {
  const base =
    root === "settings"
      ? (s.settings as Record<string, unknown>)
      : root === "workbench" || root === "token" || root === "semantic"
        ? s[root]
        : null;
  return base ? walkObjectPath(base, rest) : null;
};

export const readSnapshotPath = (s: ThemeStateSnapshot, path: readonly string[]): SnapshotHit => {
  if (path[0] === "colorTheme") {
    const existed = s.colorThemeExisted ?? (hasOwn(s, "colorTheme") && s.colorTheme !== undefined);
    return existed ? { existed: true, value: s.colorTheme } : { existed: false };
  }
  const hit = walkSnapshot(s, path);
  return hit && hasOwn(hit[0], hit[1]) && hit[0][hit[1]] !== undefined
    ? { existed: true, value: hit[0][hit[1]] }
    : { existed: false };
};

const writeDraftPath = (
  draft: RevertDraft,
  path: readonly string[],
  existed: boolean,
  val: unknown,
) => {
  const next = existed ? deepClone(val) : undefined;
  if (path[0] === "colorTheme") {
    draft.shouldWriteColorTheme = true;
    draft.colorTheme = next;
  } else if (path[0] === "settings") {
    draft.settings.push({ key: path[1] as ThemeSettingKey, value: next });
  } else {
    const hit = walkSnapshot(draft.snapshot, path);
    if (!hit) return;
    if (existed) hit[0][hit[1]] = next;
    else delete hit[0][hit[1]];
  }
};

// A shorthand rule is backed up as one value. Once expanded, we only own its color.
const matchesExpandedForeground = (entry: TrackedEntry, current: unknown, applied: unknown) =>
  entry.path[0] === "semantic" &&
  entry.path.at(-2) === "rules" &&
  typeof entry.before === "string" &&
  isPlainObject(current) &&
  isPlainObject(applied) &&
  typeof applied.foreground === "string" &&
  current.foreground === applied.foreground;

const isOwnedValue = (
  entry: TrackedEntry,
  exists: boolean,
  value: unknown,
): "none" | "exact" | "expanded-foreground" => {
  const candidates = [entry.applied, entry.pending].filter((v) => v !== undefined);
  if (!candidates.length) {
    if (entry.path[0] !== "colorTheme") return "exact";
    // Legacy journal without appliedValue: restore base ONLY for Default Dark Modern or Huefy.
    return exists && (value === BASE_COLOR_THEME || value === HUEFY_THEME_LABEL) ? "exact" : "none";
  }
  if (!exists) return "none";
  if (candidates.some((v) => deepEqual(value, v))) return "exact";
  return candidates.some((v) => matchesExpandedForeground(entry, value, v))
    ? "expanded-foreground"
    : "none";
};

// A manual edit between two previews becomes the new original value to restore.
const recordTrackedValue = (
  map: Map<string, TrackedEntry>,
  path: readonly string[],
  actual: SnapshotHit,
  nextValue: unknown,
) => {
  const key = pathKey(path);
  const prev = map.get(key);
  const keep = prev && isOwnedValue(prev, actual.existed, actual.value) !== "none";
  map.set(key, {
    path: [...path],
    existed: keep ? prev.existed : actual.existed,
    ...(keep
      ? hasOwn(prev, "before") && { before: deepClone(prev.before) }
      : actual.existed && { before: deepClone(actual.value) }),
    applied: deepClone(nextValue),
  });
};

const scopeSig = (scope: string | string[]) =>
  (Array.isArray(scope) ? scope : [scope])
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join("|");

const asOwnedTextMateRule = (input: unknown): OwnedTextMateRule | null => {
  if (!isPlainObject(input) || !isPlainObject(input.settings)) return null;
  const raw = input.scope;
  if (typeof raw === "string" && raw.trim())
    return { scope: raw, settings: deepClone(input.settings) };
  if (!Array.isArray(raw)) return null;
  const scopes = raw.filter((s): s is string => typeof s === "string" && s.trim().length > 0);
  return scopes.length ? { scope: scopes, settings: deepClone(input.settings) } : null;
};

// An identical user rule may precede ours. Never downgrade copy count on manual edits.
const countedRule = (rule: OwnedTextMateRule, rules: unknown) => {
  const { expectedCopies = 1, ...value } = rule;
  const copies = Array.isArray(rules) ? rules.filter((item) => deepEqual(item, value)).length : 0;
  return copies > expectedCopies ? { ...deepClone(rule), expectedCopies: copies } : deepClone(rule);
};

const ownedRuleIndex = (rules: unknown[], { expectedCopies = 1, ...value }: OwnedTextMateRule) => {
  let last = -1;
  let copies = 0;
  for (let i = rules.length - 1; i >= 0; i -= 1) {
    if (!deepEqual(rules[i], value)) continue;
    if (last < 0) last = i;
    if (++copies === expectedCopies) return last;
  }
  return -1;
};

// After a failed save, the last match is ours; a matching earlier rule can belong to the user.
const resolveOwnedRules = (meta: JournalMeta, rules: unknown) => {
  const base = meta.ownedTextMateRules ?? [];
  if (!meta.pendingOwnedTextMateRules?.length || !Array.isArray(rules)) return base;
  const owned = new Map(base.map((r) => [scopeSig(r.scope), r]));
  for (const p of meta.pendingOwnedTextMateRules) {
    const prev = owned.get(scopeSig(p.scope));
    if (ownedRuleIndex(rules, p) > (prev ? ownedRuleIndex(rules, prev) : -1))
      owned.set(scopeSig(p.scope), p);
  }
  return [...owned.values()];
};

const mergeTextMateRules = (
  meta: JournalMeta,
  curToken: Record<string, unknown>,
  token: Record<string, unknown>,
  raw: unknown[],
) => {
  const incoming = raw.map(asOwnedTextMateRule).filter((r): r is OwnedTextMateRule => r !== null);
  if (!incoming.length) return;
  meta.textMateRulesExisted ??=
    hasOwn(curToken, "textMateRules") && Array.isArray(curToken.textMateRules);
  const rules: unknown[] = Array.isArray(token.textMateRules) ? deepClone(token.textMateRules) : [];
  const owned = deepClone(meta.ownedTextMateRules ?? []);
  for (const rule of incoming) {
    const idx = owned.findIndex((o) => scopeSig(o.scope) === scopeSig(rule.scope));
    const matched = idx >= 0 ? ownedRuleIndex(rules, owned[idx]) : -1;
    if (matched >= 0) rules[matched] = deepClone(rule);
    else rules.push(deepClone(rule));
    const nextOwner = countedRule(rule, rules);
    if (idx >= 0) owned[idx] = nextOwner;
    else owned.push(nextOwner);
  }
  token.textMateRules = rules;
  meta.ownedTextMateRules = owned;
};

const addContainer = (containers: string[][], target: string[]) => {
  if (!containers.some((c) => pathsEqual(c, target))) containers.push([...target]);
};

const mergeSemanticRecursive = (
  curObj: Record<string, unknown>,
  inObj: Record<string, unknown>,
  prefix: readonly string[],
  entryMap: Map<string, TrackedEntry>,
  containers: string[][],
): Record<string, unknown> => {
  const result = deepClone(curObj);
  for (const [key, inVal] of Object.entries(inObj)) {
    const path = [...prefix, key];
    const existed = hasOwn(result, key) && result[key] !== undefined;
    const curVal = result[key];

    if (isPlainObject(inVal) && (!existed || isPlainObject(curVal))) {
      if (path.at(-2) === "rules" && typeof inVal.foreground === "string") {
        const rule = entryMap.get(pathKey(path));
        if (rule && typeof rule.before === "string") {
          const child = entryMap.get(pathKey([...path, "foreground"]));
          const fg =
            isPlainObject(curVal) && hasOwn(curVal, "foreground") ? curVal.foreground : undefined;
          const owned = child
            ? fg !== undefined && isOwnedValue(child, true, fg) !== "none"
            : matchesExpandedForeground(rule, curVal, rule.applied);
          if (!owned) entryMap.delete(pathKey(path));
          else if (!child && Object.keys(inVal).length === 1) {
            rule.applied = deepClone(inVal);
            result[key] = { ...(curVal as Record<string, unknown>), ...inVal };
            continue;
          }
        }
      }
      if (!existed) addContainer(containers, path.slice(1));
      result[key] = mergeSemanticRecursive(
        existed ? (curVal as Record<string, unknown>) : {},
        inVal,
        path,
        entryMap,
        containers,
      );
      continue;
    }

    // A user replaced the object with a shorthand. Its old children no longer exist.
    if (typeof curVal === "string" && path.at(-2) === "rules") {
      for (const [k, c] of entryMap)
        if (c.path.length > path.length && path.every((p, j) => c.path[j] === p))
          entryMap.delete(k);
    }
    recordTrackedValue(entryMap, path, { existed, value: curVal }, inVal);
    result[key] = deepClone(inVal);
  }
  return result;
};

// Narrower editor.* overlay restores stale Huefy-owned non-editor chrome keys.
const pruneStaleChrome = (
  map: Map<string, TrackedEntry>,
  wb: Record<string, unknown>,
  keep: Set<string>,
) => {
  for (const [key, e] of [...map.entries()]) {
    const k = e.path[1];
    if (e.path[0] !== "workbench" || keep.has(k) || k.startsWith("editor.")) continue;
    if (isOwnedValue(e, hasOwn(wb, k) && wb[k] !== undefined, wb[k]) !== "none") {
      if (e.existed) wb[k] = deepClone(e.before);
      else delete wb[k];
    }
    map.delete(key);
  }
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
}) => {
  const { entries, meta } = unpackTrackedEntries(appliedState);
  meta.version = JOURNAL_VERSION;
  delete meta.pendingOwnedTextMateRules;
  const entryMap = new Map(entries.map((e) => [pathKey(e.path), e]));
  const track = (path: readonly string[], val: unknown) =>
    recordTrackedValue(entryMap, path, readSnapshotPath(current, path), val);
  const markRoot = (root: ColorRoot) => {
    if (current.rootExisted?.[root] !== undefined)
      (meta.rootExisted ??= {})[root] ??= current.rootExisted[root];
  };

  const workbench = deepClone(current.workbench);
  const wbEntries = Object.entries(payload["workbench.colorCustomizations"]);
  if (wbEntries.length) {
    markRoot("workbench");
    if (wbEntries.every(([k]) => k.startsWith("editor.")))
      pruneStaleChrome(entryMap, workbench, new Set(wbEntries.map(([k]) => k)));
    for (const [k, v] of wbEntries) {
      track(["workbench", k], v);
      workbench[k] = deepClone(v);
    }
  }

  const token = deepClone(current.token);
  const tokenEntries = Object.entries(payload["editor.tokenColorCustomizations"]);
  if (tokenEntries.length) {
    markRoot("token");
    for (const [k, v] of tokenEntries) {
      if (k === "textMateRules" && Array.isArray(v))
        mergeTextMateRules(meta, current.token, token, v);
      else {
        track(["token", k], v);
        token[k] = deepClone(v);
      }
    }
  }

  const semanticPayload = payload["editor.semanticTokenColorCustomizations"];
  let semantic = deepClone(current.semantic);
  if (Object.keys(semanticPayload).length) {
    markRoot("semantic");
    const containers = deepClone(meta.semanticContainers ?? []);
    semantic = mergeSemanticRecursive(
      semantic,
      semanticPayload,
      ["semantic"],
      entryMap,
      containers,
    );
    if (containers.length) meta.semanticContainers = containers;
    else delete meta.semanticContainers;
  }

  const settings: ThemeSettingUpdate[] = [];
  if (!colorsOnly) {
    for (const key of THEME_SETTING_KEYS) {
      if (payload[key] === undefined) continue;
      track(["settings", key], payload[key]);
      settings.push({ key, value: payload[key] });
    }
  }

  // Color overlays NEVER write or back up workbench.colorTheme.
  return {
    appliedState: packAppliedState([...entryMap.values()], meta),
    shouldWriteColorTheme: false,
    workbench,
    token,
    semantic,
    settings,
  };
};

const reconcileEntry = (entry: TrackedEntry, current: ThemeStateSnapshot): TrackedEntry | null => {
  const { path } = entry;
  // A manual shorthand replaces the entire rule; retire old children before preparing.
  if (
    path[0] === "semantic" &&
    path.length >= 4 &&
    path.at(-3) === "rules" &&
    typeof readSnapshotPath(current, path.slice(0, -1)).value === "string"
  ) {
    return null;
  }
  const actual = readSnapshotPath(current, path);
  if (entry.pending === undefined) {
    if (entry.applied !== undefined || path[0] === "colorTheme") return deepClone(entry);
    // Legacy unmarked non-colorTheme entries pin to observed current value on reconcile.
    return actual.existed ? { ...deepClone(entry), applied: deepClone(actual.value) } : null;
  }
  const landed =
    isOwnedValue({ ...entry, applied: undefined }, actual.existed, actual.value) !== "none";
  const nextApplied = landed ? entry.pending : entry.applied;
  if (nextApplied === undefined) return null;
  return {
    path: [...path],
    existed: entry.existed,
    ...(hasOwn(entry, "before") && { before: deepClone(entry.before) }),
    applied: deepClone(nextApplied),
  };
};

export const reconcilePendingAppliedState = (
  state: AppliedState | null,
  cur: ThemeStateSnapshot,
) => {
  if (!state) return null;
  const { entries, meta } = unpackTrackedEntries(state);
  const next = entries
    .map((e) => reconcileEntry(e, cur))
    .filter((e): e is TrackedEntry => e !== null);
  if (meta.pendingOwnedTextMateRules?.length) {
    meta.ownedTextMateRules = resolveOwnedRules(meta, cur.token.textMateRules);
    delete meta.pendingOwnedTextMateRules;
  }
  const reconciled = packAppliedState(next, meta);
  return hasAppliedEntries(reconciled) ? reconciled : null;
};

const prepareTrackedEntries = (prevEntries: TrackedEntry[], nextEntries: TrackedEntry[]) => {
  const prevByKey = new Map(prevEntries.map((e) => [pathKey(e.path), e]));
  const out = new Map<string, TrackedEntry>();
  for (const next of nextEntries) {
    const key = pathKey(next.path);
    const prev = prevByKey.get(key);
    const prepared: TrackedEntry = {
      path: [...next.path],
      existed: next.existed,
      ...(hasOwn(next, "before") && { before: deepClone(next.before) }),
      ...(prev?.applied !== undefined && { applied: deepClone(prev.applied) }),
    };
    if (next.applied !== undefined) {
      if (!prev || !deepEqual(prev.applied, next.applied))
        prepared.pending = deepClone(next.applied);
      else if (prepared.applied === undefined) prepared.applied = deepClone(next.applied);
    }
    out.set(key, prepared);
  }
  // Keep keys dropped by a narrower overlay recoverable until the write commits.
  for (const [key, prev] of prevByKey)
    if (prev.path[0] !== "colorTheme" && !out.has(key)) out.set(key, deepClone(prev));
  return [...out.values()];
};

export const buildPreparedJournalState = (
  previous: AppliedState | null,
  next: AppliedState,
  plannedRules?: unknown,
  previousRules?: unknown,
): AppliedState => {
  const prevU = unpackTrackedEntries(previous);
  const nextU = unpackTrackedEntries(next);
  const containers = deepClone(prevU.meta.semanticContainers ?? []);
  for (const path of nextU.meta.semanticContainers ?? []) addContainer(containers, path);
  const meta = copyMeta(
    {
      textMateRulesExisted: prevU.meta.textMateRulesExisted ?? nextU.meta.textMateRulesExisted,
      semanticContainers: containers,
      rootExisted: { ...prevU.meta.rootExisted, ...nextU.meta.rootExisted },
      ownedTextMateRules: prevU.meta.ownedTextMateRules?.map((r) => countedRule(r, previousRules)),
      pendingOwnedTextMateRules:
        nextU.meta.ownedTextMateRules?.length &&
        !deepEqual(prevU.meta.ownedTextMateRules, nextU.meta.ownedTextMateRules)
          ? nextU.meta.ownedTextMateRules.map((r) => countedRule(r, plannedRules))
          : undefined,
    },
    next.version ?? JOURNAL_VERSION,
  );
  return packAppliedState(prepareTrackedEntries(prevU.entries, nextU.entries), meta);
};

export const buildRevertPlan = ({
  appliedState,
  current,
}: {
  appliedState: AppliedState;
  current: ThemeStateSnapshot;
}) => {
  if (!hasAppliedEntries(appliedState)) return null;
  const { entries, meta } = unpackTrackedEntries(appliedState);
  const snapshot: ThemeStateSnapshot = {
    ...current,
    workbench: deepClone(current.workbench),
    token: deepClone(current.token),
    semantic: deepClone(current.semantic),
  };
  const draft: RevertDraft = {
    snapshot,
    settings: [],
    shouldWriteColorTheme: false,
    colorTheme: undefined,
  };
  const ownedRules = resolveOwnedRules(meta, snapshot.token.textMateRules);
  const sorted = [...entries].sort((a, b) => b.path.length - a.path.length);

  for (const entry of sorted) {
    if (entry.path[0] === "token" && entry.path[1] === "textMateRules" && ownedRules.length)
      continue;
    // A 0.1.0 shorthand parent can still match after a manual child edit; check untouched snapshot.
    if (
      entry.path[0] === "semantic" &&
      entry.path.at(-2) === "rules" &&
      typeof entry.before === "string"
    ) {
      const child = sorted.find((item) => pathsEqual(item.path, [...entry.path, "foreground"]));
      if (child?.applied !== undefined) {
        const untouched = readSnapshotPath(current, child.path);
        if (isOwnedValue(child, untouched.existed, untouched.value) === "none") continue;
      }
    }
    const actual = readSnapshotPath(snapshot, entry.path);
    const own = isOwnedValue(entry, actual.existed, actual.value);
    if (own === "none") continue;
    const expanded = own === "expanded-foreground";
    writeDraftPath(
      draft,
      expanded ? [...entry.path, "foreground"] : entry.path,
      expanded ? true : entry.existed,
      entry.before,
    );
  }

  if (ownedRules.length && Array.isArray(snapshot.token.textMateRules)) {
    const nextRules = deepClone(snapshot.token.textMateRules);
    for (const rule of ownedRules) {
      const idx = ownedRuleIndex(nextRules, rule);
      if (idx >= 0) nextRules.splice(idx, 1);
    }
    if (!nextRules.length && meta.textMateRulesExisted === false)
      delete snapshot.token.textMateRules;
    else snapshot.token.textMateRules = nextRules;
  }

  for (const path of [...(meta.semanticContainers ?? [])].sort((a, b) => b.length - a.length)) {
    const hit = walkObjectPath(snapshot.semantic, path);
    if (hit && isPlainObject(hit[0][hit[1]]) && !Object.keys(hit[0][hit[1]] as object).length)
      delete hit[0][hit[1]];
  }

  const rootVal = (r: ColorRoot) =>
    !Object.keys(snapshot[r]).length && meta.rootExisted?.[r] === false ? undefined : snapshot[r];
  return {
    appliedState: makeEmptyAppliedState(),
    shouldWriteColorTheme: draft.shouldWriteColorTheme,
    colorTheme: draft.colorTheme,
    workbench: snapshot.workbench,
    workbenchRootValue: rootVal("workbench"),
    token: snapshot.token,
    tokenRootValue: rootVal("token"),
    semantic: snapshot.semantic,
    semanticRootValue: rootVal("semantic"),
    settings: draft.settings,
  };
};
