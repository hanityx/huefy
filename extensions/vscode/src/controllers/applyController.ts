import { readFileSync } from "node:fs";
import { copyFile } from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";
import {
  withProfileFileLock,
  writeFileAtomic,
  type ProfileFileLockLease,
} from "../host/atomicFile";
import { applyIterm2Palette } from "../host/iterm2Apply";
import { mergeMatchingThemeScopedMaps } from "../themeArtifacts/themeSnapshot";
import type { ExtensionState } from "../host/extensionState";
import {
  parseAppliedJournal,
  JOURNAL_VERSION,
  SettingsConflictError,
  type ApplyModeOptions,
  type AppliedState,
  type ThemePayload,
} from "../protocol/stateGuards";
import {
  createSettingsTransactionManager,
  type GlobalInspection,
} from "../themeArtifacts/settingsTransaction";
import { hasAppliedEntries, HUEFY_THEME_LABEL } from "../themeArtifacts/themeApply";

// Host lifecycle boundary: all settings writes share one single serial transaction chain.
const APPLIED_STATE_KEY = "huefy.appliedState.v1";

class DamagedJournalError extends Error {}

// Don't apply half a palette when VS Code will keep a higher-priority surface color.
const checkColorOverrides = (payload: ThemePayload) => {
  const requested = payload["workbench.colorCustomizations"];
  if (!Object.keys(requested).length) return;
  const setting = "workbench.colorCustomizations";
  const layers = vscode.workspace.getConfiguration().inspect<Record<string, unknown>>(setting);
  if (!layers) return;
  const theme = vscode.workspace.getConfiguration("workbench").get<string>("colorTheme") ?? "";
  const workspace = { ...layers.workspaceValue, ...layers.workspaceFolderValue };
  const scoped = mergeMatchingThemeScopedMaps(layers.globalValue ?? {}, theme);
  const local = mergeMatchingThemeScopedMaps(workspace, theme);
  for (const [key, desired] of Object.entries(requested)) {
    const actual = local[key] ?? scoped[key] ?? workspace[key];
    if (
      typeof desired !== "string" ||
      typeof actual !== "string" ||
      actual.toLowerCase() === desired.toLowerCase()
    )
      continue;
    const source = local[key]
      ? vscode.l10n.t("Workspace settings ({0})", theme)
      : scoped[key]
        ? vscode.l10n.t("User settings ({0})", theme)
        : vscode.l10n.t("Workspace settings");
    throw new SettingsConflictError(
      vscode.l10n.t(
        "Blocked by {0} overriding {1}. Remove or update those overrides in settings, then apply again.",
        source,
        setting + " / " + key,
      ),
    );
  }
};

export const createThemeApplyController = (state: ExtensionState) => {
  let activeLockLease: ProfileFileLockLease | null = null;

  const inspectGlobal = (key: string): GlobalInspection => {
    const inspected = vscode.workspace.getConfiguration().inspect(key);
    if (inspected && inspected.globalValue !== undefined) {
      return { existed: true, value: inspected.globalValue };
    }
    return { existed: false };
  };

  const updateGlobal = async (key: string, value: unknown): Promise<void> => {
    if (activeLockLease) {
      await activeLockLease.assertStillOwned();
    }
    const config = vscode.workspace.getConfiguration();
    await config.update(key, value, vscode.ConfigurationTarget.Global);
  };

  const getJournalMirrorPath = (context: vscode.ExtensionContext | null | undefined) => {
    const dir = context?.globalStorageUri?.fsPath;
    return dir ? path.join(dir, "applied-state.v1.json") : null;
  };

  const getProfileLockPath = (context: vscode.ExtensionContext | null | undefined) => {
    const dir = context?.globalStorageUri?.fsPath;
    return dir ? path.join(dir, "applied-state.lock") : null;
  };

  const unreadableJournalMessage = () =>
    vscode.l10n.t(
      "Huefy cannot read the settings recovery record. Apply and Revert are disabled until it is restored.",
    );

  const unreadableJournal = () => new DamagedJournalError(unreadableJournalMessage());
  const unreadableJournalAccess = () => new Error(unreadableJournalMessage());

  const readJournalRecord = (context: vscode.ExtensionContext): unknown => {
    const file = getJournalMirrorPath(context);
    if (file) {
      let raw: string;
      try {
        raw = readFileSync(file, "utf8");
      } catch (error) {
        // Only absence permits a fallback to this window's potentially stale cache.
        // Transient permission/I/O failures stay fail-closed without offering discard.
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          return context.globalState.get(APPLIED_STATE_KEY);
        }
        throw unreadableJournalAccess();
      }
      try {
        return JSON.parse(raw);
      } catch {
        throw unreadableJournal();
      }
    }
    return context.globalState.get(APPLIED_STATE_KEY);
  };

  const writeJournalMirror = async (
    context: vscode.ExtensionContext | null | undefined,
    normalized: AppliedState | null,
  ): Promise<void> => {
    const mirrorPath = getJournalMirrorPath(context);
    if (!mirrorPath) return;
    if (activeLockLease) {
      await activeLockLease.assertStillOwned();
    }
    const atomicOpts = activeLockLease
      ? { beforeRename: () => activeLockLease!.assertStillOwned() }
      : undefined;
    if (!normalized) {
      // Write explicit cleared tombstone atomically so other open windows never fall back
      // to stale in-memory globalState after a cross-window revert.
      await writeFileAtomic(
        mirrorPath,
        `${JSON.stringify({ version: JOURNAL_VERSION, cleared: true }, null, 2)}\n`,
        atomicOpts,
      );
      return;
    }
    await writeFileAtomic(mirrorPath, `${JSON.stringify(normalized, null, 2)}\n`, atomicOpts);
  };

  const readJournal = (): AppliedState | null => {
    if (!state.context) return state.appliedState;
    const saved = parseAppliedJournal(readJournalRecord(state.context));
    if (saved === "future") {
      throw new Error(
        vscode.l10n.t(
          "The settings recovery record requires a newer Huefy version. Update Huefy before applying or reverting.",
        ),
      );
    }
    if (saved === "damaged") throw unreadableJournal();
    state.appliedState = saved;
    return saved;
  };

  const writeJournal = async (next: AppliedState | null): Promise<void> => {
    const normalized = next && hasAppliedEntries(next) ? next : null;
    if (state.context) {
      // Write authoritative disk mirror FIRST so a mirror failure never advances globalState
      // ahead of settings or leaves split-brain state across windows.
      await writeJournalMirror(state.context, normalized);
      if (activeLockLease) {
        await activeLockLease.assertStillOwned();
      }
      await state.context.globalState.update(APPLIED_STATE_KEY, normalized ?? undefined);
    }
    state.appliedState = normalized;
  };

  const withProfileLock = async <T>(operation: () => Promise<T>): Promise<T> => {
    const lockPath = getProfileLockPath(state.context);
    if (!lockPath) return operation();
    return withProfileFileLock(lockPath, async (lease) => {
      activeLockLease = lease;
      try {
        return await operation();
      } finally {
        activeLockLease = null;
      }
    });
  };

  const transactions = createSettingsTransactionManager({
    settingsStore: { inspectGlobal, updateGlobal },
    journalStore: { read: readJournal, write: writeJournal },
    withLock: withProfileLock,
  });

  const isJournalDamaged = (): boolean => {
    if (!state.context) return false;
    try {
      return parseAppliedJournal(readJournalRecord(state.context)) === "damaged";
    } catch (error) {
      return error instanceof DamagedJournalError;
    }
  };

  const discardDamagedJournal = async (): Promise<boolean> =>
    transactions.runExclusive(async () => {
      if (!isJournalDamaged()) return false;
      const mirrorPath = getJournalMirrorPath(state.context);
      if (mirrorPath) {
        const backupPath = path.join(
          path.dirname(mirrorPath),
          `applied-state.v1.damaged-${Date.now()}.json`,
        );
        try {
          // Copy instead of rename so a subsequent write failure never turns the
          // damaged mirror into ENOENT and re-enables a stale globalState cache.
          await copyFile(mirrorPath, backupPath);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        }
      }
      await writeJournal(null);
      transactions.reloadJournal();
      return true;
    });

  let discardPromptActive = false;
  const promptDiscardDamagedJournal = (message: string) => {
    if (discardPromptActive) return;
    discardPromptActive = true;
    const discardAction = vscode.l10n.t("Discard recovery record");
    void Promise.resolve(vscode.window.showWarningMessage(message, discardAction))
      .then(async (action) => {
        if (action !== discardAction) return;
        const confirm = await Promise.resolve(
          vscode.window.showWarningMessage(
            vscode.l10n.t("Discard the unreadable Huefy recovery record?"),
            {
              modal: true,
              detail: vscode.l10n.t(
                "Your current VS Code settings will stay as they are, and Huefy will not revert earlier changes.",
              ),
            },
            discardAction,
          ),
        );
        if (confirm !== discardAction) return;
        const discarded = await discardDamagedJournal();
        if (discarded) {
          void vscode.window.showInformationMessage?.(
            vscode.l10n.t("Huefy: recovery record discarded."),
          );
        }
      })
      .catch((error) => {
        const detail = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage?.(
          vscode.l10n.t("Huefy could not discard the recovery record: {0}", detail),
        );
      })
      .finally(() => {
        discardPromptActive = false;
      });
  };

  const applyThemePayload = async (payload: ThemePayload, options?: ApplyModeOptions) => {
    checkColorOverrides(payload);
    try {
      return await transactions.applyOverlay(payload, options);
    } catch (error) {
      if (error instanceof DamagedJournalError) promptDiscardDamagedJournal(error.message);
      throw error;
    }
  };

  const applyLiveThemePayload = async (payload: ThemePayload, options?: ApplyModeOptions) => {
    checkColorOverrides(payload);
    return transactions.applyLive(payload, options);
  };

  // A picker selection outside the old slot writer has no trustworthy backup.
  const offerBaseTheme = () => {
    if (vscode.workspace.getConfiguration("workbench").get("colorTheme") !== HUEFY_THEME_LABEL) {
      return false;
    }
    const choose = vscode.l10n.t("Choose Color Theme");
    void vscode.window
      .showInformationMessage(
        vscode.l10n.t("Huefy no longer provides a base theme. Choose one in VS Code."),
        choose,
      )
      .then((action) => {
        if (action === choose)
          return vscode.commands.executeCommand("workbench.action.selectTheme");
      });
    return true;
  };

  const revertTheme = async (silent = false): Promise<boolean> => {
    let reverted: boolean;
    try {
      ({ reverted } = await transactions.revert(
        vscode.l10n.t(
          "Another window changed Huefy colors. Revert again to remove the latest changes for this profile.",
        ),
      ));
    } catch (error) {
      if (error instanceof DamagedJournalError) promptDiscardDamagedJournal(error.message);
      throw error;
    }
    if (!offerBaseTheme() && !silent) {
      const message = reverted
        ? vscode.l10n.t("Huefy: reverted.")
        : vscode.l10n.t("Huefy: nothing to revert.");
      void vscode.window.showInformationMessage(message);
    }
    return reverted;
  };

  const applyThemePayloadByMode = async (payload: ThemePayload, options?: ApplyModeOptions) => {
    const result = await applyThemePayload(payload, options);

    // Explicit applies only (Studio Apply, Packs, deep links). Live orb drags go through
    // applyLiveThemePayload and never reach iTerm2. Failures warn but never undo the theme.
    try {
      await applyIterm2Palette(payload["workbench.colorCustomizations"]);
    } catch (error) {
      vscode.window.showWarningMessage(
        vscode.l10n.t("Huefy: iTerm2 auto-apply skipped ({0})", String(error)),
      );
    }
    return result;
  };

  const restoreAppliedState = (context: vscode.ExtensionContext) => {
    state.context = context;
    try {
      const journal = transactions.reloadJournal();
      if (!journal?.colorTheme) offerBaseTheme();
    } catch (error) {
      // Studio remains usable. Every write rechecks the record under the profile lock.
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof DamagedJournalError) {
        promptDiscardDamagedJournal(message);
      } else {
        void vscode.window.showWarningMessage(message);
      }
    }
  };

  return {
    applyThemePayload,
    applyThemePayloadByMode,
    applyLiveThemePayload,
    revertTheme,
    discardDamagedJournal,
    restoreAppliedState,
    hasAppliedState: () => transactions.hasAppliedState(),
    getAppliedState: () => transactions.getAppliedState(),
    runExclusive: transactions.runExclusive,
  };
};

export type ThemeApplyController = ReturnType<typeof createThemeApplyController>;
