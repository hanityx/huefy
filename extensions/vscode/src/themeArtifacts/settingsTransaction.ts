import type { AppliedState, ApplyModeOptions, ThemePayload } from "../protocol/stateGuards";
import {
  COLOR_ROOTS,
  THEME_SETTING_KEYS,
  buildApplyPlan,
  buildPreparedJournalState,
  buildRevertPlan,
  clearJournalRoot,
  deepClone,
  deepEqual,
  hasAppliedEntries,
  isPlainObject,
  makeEmptyAppliedState,
  reconcilePendingAppliedState,
  replaceJournalRoot,
  walkObjectPath,
  type ColorRoot,
  type JournalRootKey,
  type ThemeSettingKey,
  type ThemeStateSnapshot,
} from "./themeApply";

export type GlobalInspection = { existed: boolean; value?: unknown };
export type SettingsStore = {
  inspectGlobal: (key: string) => GlobalInspection;
  updateGlobal: (key: string, value: unknown) => Promise<void>;
};
export type JournalStore = {
  read: () => AppliedState | null;
  write: (state: AppliedState | null) => Promise<void>;
};
export type CreateSettingsTransactionManagerOptions = {
  settingsStore: SettingsStore;
  journalStore: JournalStore;
  withLock?: <T>(operation: () => Promise<T>) => Promise<T>;
};

type PlannedWrite = {
  key: string;
  category: JournalRootKey;
  previousExisted: boolean;
  previousValue: unknown;
  nextValue: unknown;
};
type RevertPlan = NonNullable<ReturnType<typeof buildRevertPlan>>;
type OverlayPlan = ReturnType<typeof buildApplyPlan> & {
  rootValue: (root: ColorRoot) => Record<string, unknown> | undefined;
};
type TxContext = {
  settingsStore: SettingsStore;
  getObservedState: () => AppliedState | null;
  syncJournalFromStore: () => AppliedState | null;
  saveJournal: (next: AppliedState | null) => Promise<void>;
};

const MAX_DRIFT_REPLAN_ATTEMPTS = 5;
const DIRTY_SETTINGS_ERROR_RE = /\b(EACCES|EPERM|EROFS|ENOSPC|NoPermissions)\b/;

const omitsAppliedColors = (state: AppliedState, payload: ThemePayload) => {
  const semantic = payload["editor.semanticTokenColorCustomizations"];
  const rules = payload["editor.tokenColorCustomizations"].textMateRules;
  const missingSem = (path: string[]) => {
    const h = walkObjectPath(semantic, path);
    return !h || h[0][h[1]] === undefined;
  };
  return (
    COLOR_ROOTS.some(([r, k]) => Object.keys(state[r]).some((key) => !(key in payload[k]))) ||
    Boolean(state.semanticEntries?.some(({ path }) => missingSem(path))) ||
    Boolean(
      state.ownedTextMateRules?.some(
        ({ scope }) =>
          !Array.isArray(rules) ||
          !rules.some((r) => isPlainObject(r) && deepEqual(r.scope, scope)),
      ),
    )
  );
};

const matchesInspection = (inspect: GlobalInspection, target: unknown) =>
  target === undefined ? !inspect.existed : inspect.existed && deepEqual(inspect.value, target);

const readGlobalSnapshot = (store: SettingsStore): ThemeStateSnapshot => {
  const ct = store.inspectGlobal("workbench.colorTheme");
  const settings: Partial<Record<ThemeSettingKey, unknown>> = {};
  for (const key of THEME_SETTING_KEYS) {
    const inspect = store.inspectGlobal(key);
    if (inspect.existed) settings[key] = deepClone(inspect.value);
  }
  const snap: ThemeStateSnapshot = {
    ...(ct.existed && { colorTheme: deepClone(ct.value) }),
    colorThemeExisted: ct.existed,
    workbench: {},
    token: {},
    semantic: {},
    settings,
    rootExisted: {},
  };
  for (const [root, key] of COLOR_ROOTS) {
    const inspect = store.inspectGlobal(key);
    if (isPlainObject(inspect.value)) snap[root] = deepClone(inspect.value);
    snap.rootExisted![root] = inspect.existed;
  }
  return snap;
};

// A narrower overlay also removes keys. Compare actual before/after values rather than replaying payload.
const rollbackValue = (before: unknown, after: unknown, live: unknown): unknown => {
  if (deepEqual(live, after)) return before;
  if (deepEqual(before, after) || !isPlainObject(live)) return live;
  if (
    (before !== undefined && !isPlainObject(before)) ||
    (after !== undefined && !isPlainObject(after))
  )
    return live;
  const restored = { ...live };
  for (const key of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])) {
    const value = rollbackValue(before?.[key], after?.[key], live[key]);
    if (value === undefined) delete restored[key];
    else restored[key] = value;
  }
  return restored;
};

const pushIfChanged = (
  writes: PlannedWrite[],
  store: SettingsStore,
  category: JournalRootKey,
  key: string,
  nextValue: unknown,
) => {
  const prev = store.inspectGlobal(key);
  if (!matchesInspection(prev, nextValue)) {
    writes.push({
      key,
      category,
      previousExisted: prev.existed,
      previousValue: deepClone(prev.value),
      nextValue,
    });
  }
};

// Compute the new overlay on the unpainted snapshot without committing a separate Revert.
const computeOverlayPlan = (
  prev: AppliedState | null,
  snap: ThemeStateSnapshot,
  payload: ThemePayload,
  options: ApplyModeOptions,
  replacing: boolean,
): OverlayPlan => {
  const base =
    replacing && prev
      ? buildRevertPlan({
          appliedState: { ...prev, colorTheme: null, settings: {} },
          current: snap,
        })
      : null;
  const input: ThemeStateSnapshot = base
    ? {
        ...snap,
        workbench: base.workbench,
        token: base.token,
        semantic: base.semantic,
        rootExisted: {
          workbench: snap.rootExisted?.workbench && base.workbenchRootValue !== undefined,
          token: snap.rootExisted?.token && base.tokenRootValue !== undefined,
          semantic: snap.rootExisted?.semantic && base.semanticRootValue !== undefined,
        },
      }
    : snap;
  const appliedState =
    base && prev
      ? { ...makeEmptyAppliedState(), colorTheme: prev.colorTheme, settings: prev.settings }
      : prev;
  const plan = buildApplyPlan({
    appliedState,
    current: input,
    payload,
    colorsOnly: options.colorsOnly,
  });
  return {
    ...plan,
    rootValue: (r) =>
      !input.rootExisted?.[r] && !Object.keys(plan[r]).length ? undefined : plan[r],
  };
};

const planOverlayWrites = (
  store: SettingsStore,
  payload: ThemePayload,
  plan: OverlayPlan,
  replacing: boolean,
) => {
  const writes: PlannedWrite[] = [];
  for (const [root, key] of COLOR_ROOTS)
    if (replacing || Object.keys(payload[key]).length)
      pushIfChanged(writes, store, root, key, plan.rootValue(root));
  for (const u of plan.settings) pushIfChanged(writes, store, "setting", u.key, u.value);
  return writes;
};

// Re-inspect before writing and after journal awaits, scoping replans strictly to THIS write.
const replanWriteOnDrift = async (
  ctx: TxContext,
  write: PlannedWrite,
  computePlan: (snapshot: ThemeStateSnapshot) => OverlayPlan,
  prepare: (next: AppliedState) => AppliedState,
  state: { final: AppliedState; prepared: AppliedState },
): Promise<{ skipWrite: boolean }> => {
  for (let attempt = 0; attempt < MAX_DRIFT_REPLAN_ATTEMPTS; attempt += 1) {
    const fresh = ctx.settingsStore.inspectGlobal(write.key);
    if (fresh.existed === write.previousExisted && deepEqual(fresh.value, write.previousValue))
      return { skipWrite: false };
    const single = computePlan(readGlobalSnapshot(ctx.settingsStore));
    const nextFinal = replaceJournalRoot(
      state.final,
      single.appliedState,
      write.category,
      write.key,
    );
    write.previousExisted = fresh.existed;
    write.previousValue = deepClone(fresh.value);
    if (write.category === "setting") {
      const matched = single.settings.find((item) => item.key === write.key);
      if (matched) write.nextValue = matched.value;
    } else if (write.category !== "colorTheme") write.nextValue = single.rootValue(write.category);
    const nextPrepared = prepare(nextFinal);
    if (!deepEqual(nextFinal, state.final) || !deepEqual(nextPrepared, state.prepared)) {
      state.final = nextFinal;
      state.prepared = nextPrepared;
      await ctx.saveJournal(state.prepared);
      continue;
    }
    return { skipWrite: matchesInspection(fresh, write.nextValue) };
  }
  throw new Error(`Settings root drifted repeatedly during write: ${write.key}`);
};

const rollbackAttemptedWrites = async (store: SettingsStore, attemptedWrites: PlannedWrite[]) => {
  let complete = true;
  for (const write of [...attemptedWrites].reverse()) {
    const live = store.inspectGlobal(write.key);
    const restoreValue = rollbackValue(write.previousValue, write.nextValue, live.value);
    // Concurrently edited TextMate arrays lack stable per-rule identity; retain prepared journal.
    if (
      write.category === "token" &&
      isPlainObject(live.value) &&
      isPlainObject(write.nextValue) &&
      !deepEqual(live.value.textMateRules, write.nextValue.textMateRules)
    ) {
      complete = false;
    }
    if (matchesInspection(live, restoreValue)) continue;
    try {
      await store.updateGlobal(write.key, restoreValue);
    } catch {
      complete = false;
    }
  }
  return complete;
};

const applyOverlayInternal = async (
  ctx: TxContext,
  payload: ThemePayload,
  options: ApplyModeOptions = {},
) => {
  const rawJournal = ctx.syncJournalFromStore();
  const current = readGlobalSnapshot(ctx.settingsStore);
  const previous = reconcilePendingAppliedState(rawJournal, current);
  const replacing = Boolean(
    options.replaceColors && previous && omitsAppliedColors(previous, payload),
  );
  const computePlan = (snap: ThemeStateSnapshot) =>
    computeOverlayPlan(previous, snap, payload, options, replacing);
  const plan = computePlan(current);
  const writes = planOverlayWrites(ctx.settingsStore, payload, plan, replacing);
  const state = { final: plan.appliedState, prepared: plan.appliedState };
  const journalChanged = !deepEqual(previous, state.final);
  // A no-op cannot settle a failed write still open in a dirty settings buffer.
  if (!writes.length) return { changed: false };

  const prepare = (next: AppliedState) => {
    const token = writes.find((w) => w.category === "token");
    return buildPreparedJournalState(
      previous,
      next,
      isPlainObject(token?.nextValue) ? token.nextValue.textMateRules : undefined,
      isPlainObject(token?.previousValue) ? token.previousValue.textMateRules : undefined,
    );
  };
  state.prepared = prepare(state.final);
  if (journalChanged) await ctx.saveJournal(state.prepared);

  const attempted: PlannedWrite[] = [];
  let writeError: unknown = null;
  let recoveryState = rawJournal;
  for (const write of writes) {
    try {
      const { skipWrite } = await replanWriteOnDrift(ctx, write, computePlan, prepare, state);
      if (skipWrite) continue;
      await ctx.settingsStore.updateGlobal(write.key, write.nextValue).catch((error) => {
        if (DIRTY_SETTINGS_ERROR_RE.test(String(error))) {
          recoveryState = prepare(
            replaceJournalRoot(
              previous ?? makeEmptyAppliedState(),
              state.final,
              write.category,
              write.key,
            ),
          );
        }
        throw error;
      });
      attempted.push(write);
    } catch (error) {
      writeError = error;
      if (matchesInspection(ctx.settingsStore.inspectGlobal(write.key), write.nextValue))
        attempted.push(write);
      break;
    }
  }

  if (writeError !== null) {
    if (await rollbackAttemptedWrites(ctx.settingsStore, attempted))
      await ctx.saveJournal(recoveryState).catch(() => undefined);
    throw writeError;
  }
  if (journalChanged && !deepEqual(state.prepared, state.final))
    await ctx.saveJournal(state.final).catch(() => undefined);
  return { changed: writes.length > 0 || journalChanged };
};

const hasRootEntries = (state: AppliedState, root: ColorRoot) =>
  Object.keys(state[root]).length > 0 ||
  (root === "token" &&
    Boolean(state.ownedTextMateRules?.length || state.pendingOwnedTextMateRules?.length)) ||
  (root === "semantic" && Boolean(state.semanticEntries?.length));

const resolveRevertWriteValue = (plan: RevertPlan, write: PlannedWrite) => {
  if (write.category === "colorTheme")
    return { shouldWrite: plan.shouldWriteColorTheme, value: plan.colorTheme };
  if (write.category === "setting") {
    const matched = plan.settings.find((item) => item.key === write.key);
    return matched
      ? { shouldWrite: true, value: matched.value }
      : { shouldWrite: false, value: undefined };
  }
  return { shouldWrite: true, value: plan[`${write.category}RootValue`] };
};

const planRevertWrites = (store: SettingsStore, active: AppliedState, plan: RevertPlan) => {
  const writes: PlannedWrite[] = [];
  if (plan.shouldWriteColorTheme)
    pushIfChanged(writes, store, "colorTheme", "workbench.colorTheme", plan.colorTheme);
  for (const [root, key] of COLOR_ROOTS)
    if (hasRootEntries(active, root))
      pushIfChanged(writes, store, root, key, plan[`${root}RootValue`]);
  for (const r of plan.settings) pushIfChanged(writes, store, "setting", r.key, r.value);
  return writes;
};

const revertInternal = async (
  ctx: TxContext,
  staleMessage?: string,
): Promise<{ reverted: boolean }> => {
  const observed = ctx.getObservedState();
  const activeState = ctx.syncJournalFromStore();
  if (!activeState || !hasAppliedEntries(activeState)) return { reverted: false };
  if (!deepEqual(observed, activeState))
    throw new Error(staleMessage ?? "Huefy colors changed in another window.");

  const plan = buildRevertPlan({
    appliedState: activeState,
    current: readGlobalSnapshot(ctx.settingsStore),
  });
  if (!plan) {
    await ctx.saveJournal(null);
    return { reverted: false };
  }

  const remaining = deepClone(activeState);
  let reverted = false;
  let revertError: unknown = null;
  for (const write of planRevertWrites(ctx.settingsStore, activeState, plan)) {
    try {
      const fresh = ctx.settingsStore.inspectGlobal(write.key);
      let nextVal = write.nextValue;
      if (fresh.existed !== write.previousExisted || !deepEqual(fresh.value, write.previousValue)) {
        const freshPlan = buildRevertPlan({
          appliedState: activeState,
          current: readGlobalSnapshot(ctx.settingsStore),
        });
        if (!freshPlan) continue;
        const resolved = resolveRevertWriteValue(freshPlan, write);
        if (!resolved.shouldWrite || matchesInspection(fresh, resolved.value)) continue;
        nextVal = resolved.value;
      }
      await ctx.settingsStore.updateGlobal(write.key, nextVal);
      reverted = true;
      clearJournalRoot(remaining, write.category, write.key);
    } catch (error) {
      revertError = error;
      break;
    }
  }

  if (revertError !== null) {
    if (hasAppliedEntries(remaining)) await ctx.saveJournal(remaining).catch(() => undefined);
    throw revertError;
  }
  await ctx.saveJournal(null);
  return { reverted };
};

export const createSettingsTransactionManager = ({
  settingsStore,
  journalStore,
  withLock,
}: CreateSettingsTransactionManagerOptions) => {
  let currentAppliedState: AppliedState | null = journalStore.read();
  let serialTail: Promise<void> = Promise.resolve();
  const runSerial = <T>(op: () => Promise<T>): Promise<T> => {
    const guarded = () => (withLock ? withLock(op) : op());
    const next = serialTail.then(guarded, guarded);
    serialTail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };
  const syncJournalFromStore = (): AppliedState | null => {
    currentAppliedState = journalStore.read();
    return currentAppliedState ? deepClone(currentAppliedState) : null;
  };
  const saveJournal = async (next: AppliedState | null) => {
    try {
      await journalStore.write(next);
      currentAppliedState = deepClone(next);
    } catch (error) {
      syncJournalFromStore();
      throw error;
    }
  };
  const ctx: TxContext = {
    settingsStore,
    getObservedState: () => currentAppliedState,
    syncJournalFromStore,
    saveJournal,
  };
  return {
    getAppliedState: () => (currentAppliedState ? deepClone(currentAppliedState) : null),
    hasAppliedState: () => hasAppliedEntries(currentAppliedState),
    reloadJournal: syncJournalFromStore,
    runExclusive: runSerial,
    applyOverlay: (payload: ThemePayload, options?: ApplyModeOptions) =>
      runSerial(() => applyOverlayInternal(ctx, payload, options)),
    applyLive: (payload: ThemePayload, options?: ApplyModeOptions) =>
      runSerial(() => applyOverlayInternal(ctx, payload, { ...options, colorsOnly: true })),
    revert: (staleMessage?: string) => runSerial(() => revertInternal(ctx, staleMessage)),
  };
};
