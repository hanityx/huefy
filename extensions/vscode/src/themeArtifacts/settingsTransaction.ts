import type { AppliedState, ApplyModeOptions, ThemePayload } from "../protocol/stateGuards";
import {
  THEME_SETTING_KEYS,
  buildApplyPlan,
  buildPreparedJournalState,
  buildRevertPlan,
  deepClone,
  deepEqual,
  hasAppliedEntries,
  makeEmptyAppliedState,
  reconcilePendingAppliedState,
  type ThemeSettingKey,
  type ThemeStateSnapshot,
} from "./themeApply";

export type GlobalInspection = {
  existed: boolean;
  value?: unknown;
};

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

type WriteCategory = "workbench" | "token" | "semantic" | "colorTheme" | "setting";

type PlannedWrite = {
  key: string;
  category: WriteCategory;
  previousExisted: boolean;
  previousValue: unknown;
  nextValue: unknown;
};

const isPlainObject = (input: unknown): input is Record<string, unknown> =>
  Boolean(input) && typeof input === "object" && !Array.isArray(input);

const omitsAppliedColors = (state: AppliedState, payload: ThemePayload) => {
  const workbench = payload["workbench.colorCustomizations"];
  const tokens = payload["editor.tokenColorCustomizations"];
  const semantic = payload["editor.semanticTokenColorCustomizations"];
  const rules = tokens.textMateRules;
  return (
    Object.keys(state.workbench).some((key) => !(key in workbench)) ||
    Object.keys(state.token).some((key) => !(key in tokens)) ||
    Object.keys(state.semantic).some((key) => !(key in semantic)) ||
    state.semanticEntries?.some(
      ({ path }) =>
        path.reduce<unknown>(
          (value, key) => (isPlainObject(value) ? value[key] : undefined),
          semantic,
        ) === undefined,
    ) ||
    state.ownedTextMateRules?.some(
      ({ scope }) =>
        !Array.isArray(rules) ||
        !rules.some((rule) => isPlainObject(rule) && deepEqual(rule.scope, scope)),
    )
  );
};

const matchesInspection = (inspection: GlobalInspection, targetValue: unknown): boolean => {
  if (targetValue === undefined) {
    return !inspection.existed;
  }
  return inspection.existed && deepEqual(inspection.value, targetValue);
};

const readGlobalSnapshot = (settingsStore: SettingsStore): ThemeStateSnapshot => {
  const colorThemeInspect = settingsStore.inspectGlobal("workbench.colorTheme");
  const workbenchInspect = settingsStore.inspectGlobal("workbench.colorCustomizations");
  const tokenInspect = settingsStore.inspectGlobal("editor.tokenColorCustomizations");
  const semanticInspect = settingsStore.inspectGlobal("editor.semanticTokenColorCustomizations");

  const settings: Partial<Record<ThemeSettingKey, unknown>> = {};
  for (const key of THEME_SETTING_KEYS) {
    const inspect = settingsStore.inspectGlobal(key);
    if (inspect.existed) {
      settings[key] = deepClone(inspect.value);
    }
  }

  return {
    ...(colorThemeInspect.existed ? { colorTheme: deepClone(colorThemeInspect.value) } : {}),
    colorThemeExisted: colorThemeInspect.existed,
    workbench: isPlainObject(workbenchInspect.value) ? deepClone(workbenchInspect.value) : {},
    token: isPlainObject(tokenInspect.value) ? deepClone(tokenInspect.value) : {},
    semantic: isPlainObject(semanticInspect.value) ? deepClone(semanticInspect.value) : {},
    settings,
    rootExisted: {
      workbench: workbenchInspect.existed,
      token: tokenInspect.existed,
      semantic: semanticInspect.existed,
    },
  };
};

// A narrower overlay also removes keys. Compare the actual before/after values
// rather than replaying the incoming payload, which knows nothing about them.
const rollbackValue = (before: unknown, after: unknown, live: unknown): unknown => {
  if (deepEqual(live, after)) return before;
  if (deepEqual(before, after)) return live;
  if (!isPlainObject(live)) return live;
  if (before !== undefined && !isPlainObject(before)) return live;
  if (after !== undefined && !isPlainObject(after)) return live;
  const restored = { ...live };
  for (const key of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])) {
    const value = rollbackValue(before?.[key], after?.[key], live[key]);
    if (value === undefined) delete restored[key];
    else restored[key] = value;
  }
  return restored;
};

const MAX_DRIFT_REPLAN_ATTEMPTS = 5;

const COLOR_ROOTS = [
  ["workbench", "workbench.colorCustomizations"],
  ["token", "editor.tokenColorCustomizations"],
  ["semantic", "editor.semanticTokenColorCustomizations"],
] as const;

const mergeReplannedCategoryBackup = (
  targetFinalState: AppliedState,
  singleWriteAppliedState: AppliedState,
  write: PlannedWrite,
): AppliedState => {
  const merged = deepClone(targetFinalState);
  if (write.category === "workbench") {
    merged.workbench = deepClone(singleWriteAppliedState.workbench);
    if (singleWriteAppliedState.rootExisted?.workbench !== undefined) {
      merged.rootExisted = {
        ...(merged.rootExisted ?? {}),
        workbench: singleWriteAppliedState.rootExisted.workbench,
      };
    }
  } else if (write.category === "token") {
    merged.token = deepClone(singleWriteAppliedState.token);
    if (singleWriteAppliedState.ownedTextMateRules) {
      merged.ownedTextMateRules = deepClone(singleWriteAppliedState.ownedTextMateRules);
    } else {
      delete merged.ownedTextMateRules;
    }
    if (singleWriteAppliedState.textMateRulesExisted !== undefined) {
      merged.textMateRulesExisted = singleWriteAppliedState.textMateRulesExisted;
    }
    if (singleWriteAppliedState.rootExisted?.token !== undefined) {
      merged.rootExisted = {
        ...(merged.rootExisted ?? {}),
        token: singleWriteAppliedState.rootExisted.token,
      };
    }
  } else if (write.category === "semantic") {
    merged.semantic = deepClone(singleWriteAppliedState.semantic);
    if (singleWriteAppliedState.semanticEntries) {
      merged.semanticEntries = deepClone(singleWriteAppliedState.semanticEntries);
    } else {
      delete merged.semanticEntries;
    }
    if (singleWriteAppliedState.semanticContainers) {
      merged.semanticContainers = deepClone(singleWriteAppliedState.semanticContainers);
    } else {
      delete merged.semanticContainers;
    }
    if (singleWriteAppliedState.rootExisted?.semantic !== undefined) {
      merged.rootExisted = {
        ...(merged.rootExisted ?? {}),
        semantic: singleWriteAppliedState.rootExisted.semantic,
      };
    }
  } else if (write.category === "setting") {
    const updated = singleWriteAppliedState.settings[write.key];
    if (updated) {
      merged.settings[write.key] = deepClone(updated);
    }
  }
  return merged;
};

export const createSettingsTransactionManager = ({
  settingsStore,
  journalStore,
  withLock,
}: CreateSettingsTransactionManagerOptions) => {
  let currentAppliedState: AppliedState | null = journalStore.read();
  let serialTail: Promise<void> = Promise.resolve();

  const runSerial = <T>(operation: () => Promise<T>): Promise<T> => {
    const guarded = () => (withLock ? withLock(operation) : operation());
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
      // A mirror rename may have succeeded before updating globalState failed.
      // Remember our actual record so recovery isn't mistaken for another window.
      syncJournalFromStore();
      throw error;
    }
  };

  const applyOverlayInternal = async (
    payload: ThemePayload,
    options: ApplyModeOptions = {},
  ): Promise<{ changed: boolean }> => {
    // Reload authoritative journal under lock and reconcile any unresolved pending values
    // against actual settings before planning so multi-window and consecutive interrupted
    // transactions never lose prior backups or committed values.
    const rawJournalState = syncJournalFromStore();
    const current = readGlobalSnapshot(settingsStore);
    const previousAppliedState = reconcilePendingAppliedState(rawJournalState, current);
    const replacing =
      options.replaceColors &&
      previousAppliedState &&
      omitsAppliedColors(previousAppliedState, payload);

    // Compute the new overlay on the unpainted snapshot. Never commit a separate
    // Revert: the settings writes and their rollback start at the last preview.
    const computePlan = (snapshot: ThemeStateSnapshot) => {
      const baseline =
        replacing && previousAppliedState
          ? buildRevertPlan({
              appliedState: { ...previousAppliedState, colorTheme: null, settings: {} },
              current: snapshot,
            })
          : null;
      const input = baseline
        ? {
            ...snapshot,
            workbench: baseline.workbench,
            token: baseline.token,
            semantic: baseline.semantic,
            rootExisted: {
              workbench:
                snapshot.rootExisted?.workbench && baseline.workbenchRootValue !== undefined,
              token: snapshot.rootExisted?.token && baseline.tokenRootValue !== undefined,
              semantic: snapshot.rootExisted?.semantic && baseline.semanticRootValue !== undefined,
            },
          }
        : snapshot;
      const appliedState =
        baseline && previousAppliedState
          ? {
              ...makeEmptyAppliedState(),
              colorTheme: previousAppliedState.colorTheme,
              settings: previousAppliedState.settings,
            }
          : previousAppliedState;
      const plan = buildApplyPlan({
        appliedState,
        current: input,
        payload,
        colorsOnly: options.colorsOnly,
      });
      const rootValue = (category: (typeof COLOR_ROOTS)[number][0]) =>
        !input.rootExisted?.[category] && !Object.keys(plan[category]).length
          ? undefined
          : plan[category];
      return { ...plan, rootValue };
    };

    const plan = computePlan(current);
    const writes: PlannedWrite[] = [];

    for (const [category, key] of COLOR_ROOTS) {
      if (!replacing && !Object.keys(payload[key]).length) continue;
      const prevInspect = settingsStore.inspectGlobal(key);
      const nextValue = plan.rootValue(category);
      if (!matchesInspection(prevInspect, nextValue)) {
        writes.push({
          key,
          category,
          previousExisted: prevInspect.existed,
          previousValue: deepClone(prevInspect.value),
          nextValue,
        });
      }
    }

    for (const settingUpdate of plan.settings) {
      const prevInspect = settingsStore.inspectGlobal(settingUpdate.key);
      if (!matchesInspection(prevInspect, settingUpdate.value)) {
        writes.push({
          key: settingUpdate.key,
          category: "setting",
          previousExisted: prevInspect.existed,
          previousValue: deepClone(prevInspect.value),
          nextValue: settingUpdate.value,
        });
      }
    }

    let finalAppliedState = plan.appliedState;
    const journalChanged = !deepEqual(previousAppliedState, finalAppliedState);
    // A no-op cannot settle a failed write still open in a dirty settings buffer.
    if (writes.length === 0) {
      return { changed: false };
    }

    // Persist prepared recovery journal (preserving last-committed + pending values)
    // strictly BEFORE any settings write.
    const prepare = (state: AppliedState) => {
      const token = writes.find((write) => write.category === "token");
      return buildPreparedJournalState(
        previousAppliedState,
        state,
        isPlainObject(token?.nextValue) ? token.nextValue.textMateRules : undefined,
        isPlainObject(token?.previousValue) ? token.previousValue.textMateRules : undefined,
      );
    };
    let preparedState = prepare(finalAppliedState);
    if (journalChanged) {
      await saveJournal(preparedState);
    }

    const attemptedWrites: PlannedWrite[] = [];
    let writeError: unknown = null;
    let recoveryState = rawJournalState;

    for (const write of writes) {
      try {
        // Re-read global root immediately before writing AND after any replanning journal
        // await, scoping replans strictly to THIS remaining write so already-completed
        // roots' backups are never corrupted and concurrent edits are never erased.
        let skipWrite = false;
        let converged = false;
        for (let attempt = 0; attempt < MAX_DRIFT_REPLAN_ATTEMPTS; attempt += 1) {
          const freshInspect = settingsStore.inspectGlobal(write.key);
          const drifted =
            freshInspect.existed !== write.previousExisted ||
            !deepEqual(freshInspect.value, write.previousValue);

          if (!drifted) {
            converged = true;
            break;
          }

          const freshSnapshot = readGlobalSnapshot(settingsStore);
          const singlePlan = computePlan(freshSnapshot);
          const nextFinalState = mergeReplannedCategoryBackup(
            finalAppliedState,
            singlePlan.appliedState,
            write,
          );

          write.previousExisted = freshInspect.existed;
          write.previousValue = deepClone(freshInspect.value);
          if (write.category === "setting") {
            const matched = singlePlan.settings.find((item) => item.key === write.key);
            if (matched) write.nextValue = matched.value;
          } else if (write.category !== "colorTheme") {
            write.nextValue = singlePlan.rootValue(write.category);
          }

          const nextPrepared = prepare(nextFinalState);
          if (
            !deepEqual(nextFinalState, finalAppliedState) ||
            !deepEqual(nextPrepared, preparedState)
          ) {
            finalAppliedState = nextFinalState;
            preparedState = nextPrepared;
            await saveJournal(preparedState);
            // Re-inspect after the journal await in case another concurrent edit landed.
            continue;
          }

          if (matchesInspection(freshInspect, write.nextValue)) {
            skipWrite = true;
          }
          converged = true;
          break;
        }

        if (!converged) {
          throw new Error(`Settings root drifted repeatedly during write: ${write.key}`);
        }
        if (skipWrite) {
          continue;
        }

        await settingsStore.updateGlobal(write.key, write.nextValue).catch((error) => {
          // VS Code may stage this write in a dirty settings.json before the save fails.
          // Only this root may surface later; other planned writes were never attempted.
          if (/\b(EACCES|EPERM|EROFS|ENOSPC|NoPermissions)\b/.test(String(error))) {
            const staged = mergeReplannedCategoryBackup(
              previousAppliedState ?? makeEmptyAppliedState(),
              finalAppliedState,
              write,
            );
            recoveryState = prepare(staged);
          }
          throw error;
        });
        attemptedWrites.push(write);
      } catch (error) {
        writeError = error;
        const postFailInspect = settingsStore.inspectGlobal(write.key);
        if (matchesInspection(postFailInspect, write.nextValue)) {
          attemptedWrites.push(write);
        }
        break;
      }
    }

    if (writeError !== null) {
      let rollbackComplete = true;

      for (const write of [...attemptedWrites].reverse()) {
        const liveInspect = settingsStore.inspectGlobal(write.key);
        const restoreValue = rollbackValue(write.previousValue, write.nextValue, liveInspect.value);
        // A concurrently edited TextMate array has no stable per-rule identity.
        // Keep the prepared journal rather than guessing which copy is ours.
        if (
          write.category === "token" &&
          isPlainObject(liveInspect.value) &&
          isPlainObject(write.nextValue) &&
          !deepEqual(liveInspect.value.textMateRules, write.nextValue.textMateRules)
        ) {
          rollbackComplete = false;
        }
        if (matchesInspection(liveInspect, restoreValue)) continue;
        try {
          await settingsStore.updateGlobal(write.key, restoreValue);
        } catch {
          rollbackComplete = false;
        }
      }

      if (rollbackComplete) {
        try {
          await saveJournal(recoveryState);
        } catch {
          // Retain persisted recovery journal if journal rollback fails.
        }
      }

      throw writeError;
    }

    if (journalChanged && !deepEqual(preparedState, finalAppliedState)) {
      try {
        await saveJournal(finalAppliedState);
      } catch {
        // Keep prepared recovery journal intact; it tracks both prior and pending values.
      }
    }

    return { changed: writes.length > 0 || journalChanged };
  };

  const revertInternal = async (staleMessage?: string): Promise<{ reverted: boolean }> => {
    // Compare the complete observed journal under the lock; this works with
    // existing profiles and doesn't need a second revision file or migration.
    const observed = currentAppliedState;
    const activeState = syncJournalFromStore();
    if (!activeState || !hasAppliedEntries(activeState)) return { reverted: false };
    if (!deepEqual(observed, activeState)) {
      throw new Error(staleMessage ?? "Huefy colors changed in another window.");
    }

    const current = readGlobalSnapshot(settingsStore);
    const plan = buildRevertPlan({
      appliedState: activeState,
      current,
    });

    if (!plan) {
      await saveJournal(null);
      return { reverted: false };
    }

    const writes: PlannedWrite[] = [];

    if (plan.shouldWriteColorTheme) {
      const prevInspect = settingsStore.inspectGlobal("workbench.colorTheme");
      if (!matchesInspection(prevInspect, plan.colorTheme)) {
        writes.push({
          key: "workbench.colorTheme",
          category: "colorTheme",
          previousExisted: prevInspect.existed,
          previousValue: deepClone(prevInspect.value),
          nextValue: plan.colorTheme,
        });
      }
    }

    if (Object.keys(activeState.workbench).length > 0) {
      const prevInspect = settingsStore.inspectGlobal("workbench.colorCustomizations");
      if (!matchesInspection(prevInspect, plan.workbenchRootValue)) {
        writes.push({
          key: "workbench.colorCustomizations",
          category: "workbench",
          previousExisted: prevInspect.existed,
          previousValue: deepClone(prevInspect.value),
          nextValue: plan.workbenchRootValue,
        });
      }
    }

    if (
      Object.keys(activeState.token).length > 0 ||
      (activeState.ownedTextMateRules?.length ?? 0) > 0 ||
      (activeState.pendingOwnedTextMateRules?.length ?? 0) > 0
    ) {
      const prevInspect = settingsStore.inspectGlobal("editor.tokenColorCustomizations");
      if (!matchesInspection(prevInspect, plan.tokenRootValue)) {
        writes.push({
          key: "editor.tokenColorCustomizations",
          category: "token",
          previousExisted: prevInspect.existed,
          previousValue: deepClone(prevInspect.value),
          nextValue: plan.tokenRootValue,
        });
      }
    }

    if (
      Object.keys(activeState.semantic).length > 0 ||
      (activeState.semanticEntries?.length ?? 0) > 0
    ) {
      const prevInspect = settingsStore.inspectGlobal("editor.semanticTokenColorCustomizations");
      if (!matchesInspection(prevInspect, plan.semanticRootValue)) {
        writes.push({
          key: "editor.semanticTokenColorCustomizations",
          category: "semantic",
          previousExisted: prevInspect.existed,
          previousValue: deepClone(prevInspect.value),
          nextValue: plan.semanticRootValue,
        });
      }
    }

    for (const settingRevert of plan.settings) {
      const prevInspect = settingsStore.inspectGlobal(settingRevert.key);
      if (!matchesInspection(prevInspect, settingRevert.value)) {
        writes.push({
          key: settingRevert.key,
          category: "setting",
          previousExisted: prevInspect.existed,
          previousValue: deepClone(prevInspect.value),
          nextValue: settingRevert.value,
        });
      }
    }

    const remainingState = deepClone(activeState);
    let reverted = false;
    let revertError: unknown = null;

    for (const write of writes) {
      try {
        const freshInspect = settingsStore.inspectGlobal(write.key);
        let nextRevertValue = write.nextValue;
        const drifted =
          freshInspect.existed !== write.previousExisted ||
          !deepEqual(freshInspect.value, write.previousValue);

        if (drifted) {
          const freshPlan = buildRevertPlan({
            appliedState: activeState,
            current: readGlobalSnapshot(settingsStore),
          });
          if (!freshPlan) {
            continue;
          }
          if (write.category === "colorTheme") {
            if (!freshPlan.shouldWriteColorTheme) continue;
            nextRevertValue = freshPlan.colorTheme;
          } else if (write.category === "workbench") {
            nextRevertValue = freshPlan.workbenchRootValue;
          } else if (write.category === "token") {
            nextRevertValue = freshPlan.tokenRootValue;
          } else if (write.category === "semantic") {
            nextRevertValue = freshPlan.semanticRootValue;
          } else if (write.category === "setting") {
            const matched = freshPlan.settings.find((item) => item.key === write.key);
            if (!matched) continue;
            nextRevertValue = matched.value;
          }
          if (matchesInspection(freshInspect, nextRevertValue)) {
            continue;
          }
        }

        await settingsStore.updateGlobal(write.key, nextRevertValue);
        reverted = true;
        if (write.category === "colorTheme") {
          remainingState.colorTheme = null;
        } else if (write.category === "workbench") {
          remainingState.workbench = {};
        } else if (write.category === "token") {
          remainingState.token = {};
          delete remainingState.ownedTextMateRules;
          delete remainingState.pendingOwnedTextMateRules;
          delete remainingState.textMateRulesExisted;
        } else if (write.category === "semantic") {
          remainingState.semantic = {};
          delete remainingState.semanticEntries;
          delete remainingState.semanticContainers;
        } else if (write.category === "setting") {
          delete remainingState.settings[write.key];
        }
      } catch (error) {
        revertError = error;
        break;
      }
    }

    if (revertError !== null) {
      // Retain remaining recovery journal when revert is incomplete.
      if (hasAppliedEntries(remainingState)) {
        try {
          await saveJournal(remainingState);
        } catch {
          // Keep existing journal intact so recovery remains available.
        }
      }
      throw revertError;
    }

    await saveJournal(null);
    return { reverted };
  };

  return {
    getAppliedState: () => (currentAppliedState ? deepClone(currentAppliedState) : null),
    hasAppliedState: () => hasAppliedEntries(currentAppliedState),
    reloadJournal: syncJournalFromStore,
    runExclusive: runSerial,
    applyOverlay: (payload: ThemePayload, options?: ApplyModeOptions) =>
      runSerial(() => applyOverlayInternal(payload, options)),
    applyLive: (payload: ThemePayload, options?: ApplyModeOptions) =>
      runSerial(() => applyOverlayInternal(payload, { ...options, colorsOnly: true })),
    revert: (staleMessage?: string) => runSerial(() => revertInternal(staleMessage)),
  };
};
