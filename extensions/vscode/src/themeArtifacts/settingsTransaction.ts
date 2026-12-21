import type { AppliedState, ThemePayload } from "../protocol/stateGuards";
import {
  THEME_SETTING_KEYS,
  buildApplyPlan,
  buildLiveApplyPlan,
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

type OverlayOptions = { colorsOnly?: boolean; live?: boolean; replaceColors?: boolean };

type WriteCategory = "workbench" | "token" | "semantic" | "colorTheme" | "setting";

type PlannedWrite = {
  key: string;
  category: WriteCategory;
  previousExisted: boolean;
  previousValue: unknown;
  nextValue: unknown;
  deltaAppliedState?: AppliedState;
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

const buildDeltaAppliedStateForRollback = ({
  current,
  payload,
  includeSettings,
}: {
  current: ThemeStateSnapshot;
  payload: ThemePayload;
  includeSettings: boolean;
}): AppliedState => {
  const singleStepPlan = includeSettings
    ? buildApplyPlan({ appliedState: null, current, payload, colorsOnly: false })
    : buildLiveApplyPlan({ appliedState: null, current, payload });
  return singleStepPlan.appliedState;
};

const computeSurgicalRootRollbackValue = (
  category: "workbench" | "token" | "semantic",
  deltaState: AppliedState,
  liveValue: Record<string, unknown>,
): Record<string, unknown> | undefined => {
  const isolatedDelta = makeEmptyAppliedState();
  isolatedDelta.rootExisted = deltaState.rootExisted ? { ...deltaState.rootExisted } : undefined;
  if (category === "workbench") {
    isolatedDelta.workbench = deepClone(deltaState.workbench);
  } else if (category === "token") {
    isolatedDelta.token = deepClone(deltaState.token);
    if (deltaState.ownedTextMateRules) {
      isolatedDelta.ownedTextMateRules = deepClone(deltaState.ownedTextMateRules);
    }
    if (deltaState.textMateRulesExisted !== undefined) {
      isolatedDelta.textMateRulesExisted = deltaState.textMateRulesExisted;
    }
  } else {
    isolatedDelta.semantic = deepClone(deltaState.semantic);
    if (deltaState.semanticEntries) {
      isolatedDelta.semanticEntries = deepClone(deltaState.semanticEntries);
    }
    if (deltaState.semanticContainers) {
      isolatedDelta.semanticContainers = deepClone(deltaState.semanticContainers);
    }
  }

  const snapshot: ThemeStateSnapshot = {
    workbench: category === "workbench" ? deepClone(liveValue) : {},
    token: category === "token" ? deepClone(liveValue) : {},
    semantic: category === "semantic" ? deepClone(liveValue) : {},
    settings: {},
  };

  const revertPlan = buildRevertPlan({
    appliedState: isolatedDelta,
    current: snapshot,
  });
  if (!revertPlan) return liveValue;

  if (category === "workbench") return revertPlan.workbenchRootValue;
  if (category === "token") return revertPlan.tokenRootValue;
  return revertPlan.semanticRootValue;
};

const MAX_DRIFT_REPLAN_ATTEMPTS = 5;

const buildSingleWritePayload = (write: PlannedWrite, fullPayload: ThemePayload): ThemePayload => ({
  "workbench.colorCustomizations":
    write.category === "workbench" ? fullPayload["workbench.colorCustomizations"] : {},
  "editor.tokenColorCustomizations":
    write.category === "token" ? fullPayload["editor.tokenColorCustomizations"] : {},
  "editor.semanticTokenColorCustomizations":
    write.category === "semantic" ? fullPayload["editor.semanticTokenColorCustomizations"] : {},
  "editor.fontFamily":
    write.category === "setting" && write.key === "editor.fontFamily"
      ? fullPayload["editor.fontFamily"]
      : undefined,
  "editor.fontSize":
    write.category === "setting" && write.key === "editor.fontSize"
      ? fullPayload["editor.fontSize"]
      : undefined,
  "editor.lineHeight":
    write.category === "setting" && write.key === "editor.lineHeight"
      ? fullPayload["editor.lineHeight"]
      : undefined,
  "editor.fontLigatures":
    write.category === "setting" && write.key === "editor.fontLigatures"
      ? fullPayload["editor.fontLigatures"]
      : undefined,
  "terminal.integrated.fontFamily":
    write.category === "setting" && write.key === "terminal.integrated.fontFamily"
      ? fullPayload["terminal.integrated.fontFamily"]
      : undefined,
  "terminal.integrated.fontSize":
    write.category === "setting" && write.key === "terminal.integrated.fontSize"
      ? fullPayload["terminal.integrated.fontSize"]
      : undefined,
  "terminal.integrated.lineHeight":
    write.category === "setting" && write.key === "terminal.integrated.lineHeight"
      ? fullPayload["terminal.integrated.lineHeight"]
      : undefined,
});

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

  const applyOverlayInternal = async (
    payload: ThemePayload,
    options: OverlayOptions = {},
  ): Promise<{ changed: boolean }> => {
    const colorsOnly = options.colorsOnly === true;
    const live = options.live === true;
    const includeSettings = !colorsOnly && !live;

    // Reload authoritative journal under lock and reconcile any unresolved pending values
    // against actual settings before planning so multi-window and consecutive interrupted
    // transactions never lose prior backups or committed values.
    let rawJournalState = syncJournalFromStore();
    let current = readGlobalSnapshot(settingsStore);
    let previousAppliedState = reconcilePendingAppliedState(rawJournalState, current);
    if (
      options.replaceColors &&
      previousAppliedState &&
      omitsAppliedColors(previousAppliedState, payload)
    ) {
      // Narrowing a preview (e.g. Pack -> just keyword): remove the previous layer
      // under the same profile lock. Never reset a root directly or infer its defaults.
      await revertInternal(true);
      rawJournalState = syncJournalFromStore();
      current = readGlobalSnapshot(settingsStore);
      previousAppliedState = reconcilePendingAppliedState(rawJournalState, current);
    }
    const computePlan = (snapshot: ThemeStateSnapshot, targetPayload: ThemePayload = payload) =>
      live
        ? buildLiveApplyPlan({
            appliedState: previousAppliedState,
            current: snapshot,
            payload: targetPayload,
          })
        : buildApplyPlan({
            appliedState: previousAppliedState,
            current: snapshot,
            payload: targetPayload,
            colorsOnly,
          });

    const plan = computePlan(current);
    const deltaState = buildDeltaAppliedStateForRollback({
      current,
      payload,
      includeSettings,
    });

    const writes: PlannedWrite[] = [];

    if (Object.keys(payload["workbench.colorCustomizations"]).length > 0) {
      const prevInspect = settingsStore.inspectGlobal("workbench.colorCustomizations");
      if (!matchesInspection(prevInspect, plan.workbench)) {
        writes.push({
          key: "workbench.colorCustomizations",
          category: "workbench",
          previousExisted: prevInspect.existed,
          previousValue: deepClone(prevInspect.value),
          nextValue: plan.workbench,
          deltaAppliedState: deltaState,
        });
      }
    }

    if (Object.keys(payload["editor.tokenColorCustomizations"]).length > 0) {
      const prevInspect = settingsStore.inspectGlobal("editor.tokenColorCustomizations");
      if (!matchesInspection(prevInspect, plan.token)) {
        writes.push({
          key: "editor.tokenColorCustomizations",
          category: "token",
          previousExisted: prevInspect.existed,
          previousValue: deepClone(prevInspect.value),
          nextValue: plan.token,
          deltaAppliedState: deltaState,
        });
      }
    }

    if (Object.keys(payload["editor.semanticTokenColorCustomizations"]).length > 0) {
      const prevInspect = settingsStore.inspectGlobal("editor.semanticTokenColorCustomizations");
      if (!matchesInspection(prevInspect, plan.semantic)) {
        writes.push({
          key: "editor.semanticTokenColorCustomizations",
          category: "semantic",
          previousExisted: prevInspect.existed,
          previousValue: deepClone(prevInspect.value),
          nextValue: plan.semantic,
          deltaAppliedState: deltaState,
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
      const token = writes.find((write) => write.category === "token")?.nextValue;
      return buildPreparedJournalState(
        previousAppliedState,
        state,
        isPlainObject(token) ? token.textMateRules : undefined,
      );
    };
    let preparedState = prepare(finalAppliedState);
    if (journalChanged) {
      await journalStore.write(preparedState);
      currentAppliedState = deepClone(preparedState);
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
          const scopedPayload = buildSingleWritePayload(write, payload);
          const singlePlan = computePlan(freshSnapshot, scopedPayload);
          const freshDelta = buildDeltaAppliedStateForRollback({
            current: freshSnapshot,
            payload: scopedPayload,
            includeSettings,
          });

          const nextFinalState = mergeReplannedCategoryBackup(
            finalAppliedState,
            singlePlan.appliedState,
            write,
          );

          let freshNextValue: unknown = write.nextValue;
          if (write.category === "workbench") {
            freshNextValue = singlePlan.workbench;
          } else if (write.category === "token") {
            freshNextValue = singlePlan.token;
          } else if (write.category === "semantic") {
            freshNextValue = singlePlan.semantic;
          } else if (write.category === "setting") {
            const matchedSetting = singlePlan.settings.find((item) => item.key === write.key);
            if (matchedSetting) {
              freshNextValue = matchedSetting.value;
            }
          }

          write.previousExisted = freshInspect.existed;
          write.previousValue = deepClone(freshInspect.value);
          write.nextValue = freshNextValue;
          if (
            write.category === "workbench" ||
            write.category === "token" ||
            write.category === "semantic"
          ) {
            write.deltaAppliedState = freshDelta;
          }

          const nextPrepared = prepare(nextFinalState);
          if (
            !deepEqual(nextFinalState, finalAppliedState) ||
            !deepEqual(nextPrepared, preparedState)
          ) {
            finalAppliedState = nextFinalState;
            preparedState = nextPrepared;
            await journalStore.write(preparedState);
            currentAppliedState = deepClone(preparedState);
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
        if (matchesInspection(liveInspect, write.nextValue)) {
          const restoreValue = write.previousExisted ? write.previousValue : undefined;
          try {
            await settingsStore.updateGlobal(write.key, restoreValue);
          } catch {
            rollbackComplete = false;
          }
          continue;
        }

        // Value changed outside this operation: for root customization maps,
        // surgically roll back only our unmodified keys while preserving external edits.
        if (
          (write.category === "workbench" ||
            write.category === "token" ||
            write.category === "semantic") &&
          write.deltaAppliedState &&
          liveInspect.existed &&
          isPlainObject(liveInspect.value)
        ) {
          const surgicalValue = computeSurgicalRootRollbackValue(
            write.category,
            write.deltaAppliedState,
            liveInspect.value,
          );
          if (!matchesInspection(liveInspect, surgicalValue)) {
            try {
              await settingsStore.updateGlobal(write.key, surgicalValue);
            } catch {
              rollbackComplete = false;
            }
          }
        }
      }

      if (rollbackComplete) {
        try {
          await journalStore.write(recoveryState);
          currentAppliedState = recoveryState;
        } catch {
          // Retain persisted recovery journal if journal rollback fails.
        }
      }

      throw writeError;
    }

    if (journalChanged && !deepEqual(preparedState, finalAppliedState)) {
      try {
        await journalStore.write(finalAppliedState);
        currentAppliedState = deepClone(finalAppliedState);
      } catch {
        // Keep prepared recovery journal intact; it tracks both prior and pending values.
      }
    }

    return { changed: writes.length > 0 || journalChanged };
  };

  const revertInternal = async (colorsOnly = false): Promise<{ reverted: boolean }> => {
    const journal = syncJournalFromStore();
    if (!journal) return { reverted: false };
    const activeState = colorsOnly ? { ...journal, colorTheme: null, settings: {} } : journal;
    if (!hasAppliedEntries(activeState)) {
      return { reverted: false };
    }

    const current = readGlobalSnapshot(settingsStore);
    const plan = buildRevertPlan({
      appliedState: activeState,
      current,
    });

    if (!plan) {
      await journalStore.write(null);
      currentAppliedState = null;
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

    const remainingState = deepClone(journal);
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
          await journalStore.write(remainingState);
          currentAppliedState = remainingState;
        } catch {
          // Keep existing journal intact so recovery remains available.
        }
      }
      throw revertError;
    }

    const retained =
      colorsOnly && (journal.colorTheme || Object.keys(journal.settings).length)
        ? { ...makeEmptyAppliedState(), colorTheme: journal.colorTheme, settings: journal.settings }
        : null;
    await journalStore.write(retained);
    currentAppliedState = retained;
    return { reverted };
  };

  return {
    getAppliedState: () => (currentAppliedState ? deepClone(currentAppliedState) : null),
    hasAppliedState: () => hasAppliedEntries(currentAppliedState),
    reloadJournal: () => {
      currentAppliedState = journalStore.read();
      return currentAppliedState ? deepClone(currentAppliedState) : null;
    },
    runExclusive: runSerial,
    applyOverlay: (payload: ThemePayload, options?: OverlayOptions) =>
      runSerial(() => applyOverlayInternal(payload, { ...options, live: false })),
    applyLive: (payload: ThemePayload, options?: OverlayOptions) =>
      runSerial(() => applyOverlayInternal(payload, { ...options, colorsOnly: true, live: true })),
    revert: () => runSerial(() => revertInternal()),
  };
};
