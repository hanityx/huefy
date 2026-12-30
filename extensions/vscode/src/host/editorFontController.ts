import * as vscode from "vscode";
import type { HostToWebviewMessage } from "../protocol/messages";
import {
  buildInstalledFontsSnapshot,
  extractPrimaryFontFamily,
  formatVsCodeEditorFontFamily,
  listCachedInstalledMonospaceFonts,
  sanitizeFontFamilyName,
} from "./installedFonts";

/**
 * globalState key for the user's pre-Huefy `editor.fontFamily` (User settings).
 * The backup survives panel reopens and VS Code restarts. Once the User value no longer
 * matches what Huefy wrote (a manual edit wins) it is ignored, and the next explicit
 * apply or restore clears it.
 */
export const EDITOR_FONT_BACKUP_KEY = "huefy.editorFontBackup.v1";

export type EditorFontBackup = {
  version: 1;
  hadGlobalValue: boolean;
  globalValue?: string;
  appliedValue: string;
};

export type EditorFontMemento = Pick<vscode.Memento, "get" | "update">;

export type EditorFontApplyResult = {
  activeFontFamily: string;
  rawFontFamily: string;
  hasExplicitSetting: boolean;
  /** Workspace or folder settings override the User value Huefy writes. */
  hasWorkspaceOverride: boolean;
  /** Host-authoritative restore availability. Omitted when no backup store is wired. */
  canRestoreOriginal?: boolean;
};

export type EditorFontSetOptions = { restoreRaw?: boolean };

type EditorFontState = {
  globalValue: string | undefined;
  effectiveFontFamily: string;
  rawFontFamily: string;
  hasExplicitSetting: boolean;
  hasWorkspaceOverride: boolean;
};

const MAX_RAW_FONT_FAMILY_CHARS = 512;
const isSafeRawFontFamily = (value: string) =>
  value.length <= MAX_RAW_FONT_FAMILY_CHARS && !/[\r\n\0{}]/.test(value);

export const readCurrentEditorFontState = (): EditorFontState => {
  const editorConfig = vscode.workspace.getConfiguration("editor");
  const inspected = editorConfig.inspect<string>("fontFamily");
  const globalValue =
    typeof inspected?.globalValue === "string" ? inspected.globalValue : undefined;
  const effective = editorConfig.get<string>("fontFamily");
  const effectiveFontFamily =
    typeof effective === "string" ? effective : (globalValue ?? inspected?.defaultValue ?? "");
  const hasWorkspaceOverride =
    inspected?.workspaceValue !== undefined || inspected?.workspaceFolderValue !== undefined;
  return {
    globalValue,
    // What the editor renders right now (workspace/folder values win over User settings).
    effectiveFontFamily,
    // The User-settings value Huefy writes and restores; falls back to the effective value.
    rawFontFamily: globalValue ?? effectiveFontFamily,
    hasExplicitSetting: inspected?.globalValue !== undefined,
    hasWorkspaceOverride,
  };
};

const parseBackup = (value: unknown): EditorFontBackup | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.version !== 1) return null;
  if (typeof record.hadGlobalValue !== "boolean") return null;
  if (typeof record.appliedValue !== "string" || !isSafeRawFontFamily(record.appliedValue)) {
    return null;
  }
  if (record.hadGlobalValue) {
    if (typeof record.globalValue !== "string" || !isSafeRawFontFamily(record.globalValue)) {
      return null;
    }
    return {
      version: 1,
      hadGlobalValue: true,
      globalValue: record.globalValue,
      appliedValue: record.appliedValue,
    };
  }
  return { version: 1, hadGlobalValue: false, appliedValue: record.appliedValue };
};

export type CreateEditorFontControllerOptions = {
  /** VS Code `globalState` (or any Memento). Missing store keeps the legacy webview-driven restore. */
  getStore?: () => EditorFontMemento | null | undefined;
  listInstalledFonts?: () => Promise<readonly string[]>;
};

export const createEditorFontController = ({
  getStore = () => null,
  listInstalledFonts = listCachedInstalledMonospaceFonts,
}: CreateEditorFontControllerOptions = {}) => {
  let queue: Promise<unknown> = Promise.resolve();
  const serialize = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };

  /**
   * Returns the backup only while User settings still hold the value Huefy wrote.
   * Any other value means the user edited `editor.fontFamily` themselves, so Restore is
   * unavailable and can never overwrite that manual choice.
   *
   * Read-only on purpose: it runs on every `editor.fontFamily` change, and another VS Code
   * window can observe the new User value before its globalState cache receives the
   * matching backup. Deleting here would let that window wipe the writer's Restore.
   */
  const resolveValidBackup = (
    store: EditorFontMemento,
    globalValue: string | undefined,
  ): EditorFontBackup | null => {
    const stored = store.get<unknown>(EDITOR_FONT_BACKUP_KEY);
    if (stored === undefined) return null;
    const backup = parseBackup(stored);
    if (!backup || globalValue !== backup.appliedValue) return null;
    return backup;
  };

  /** Write-path variant: an explicit apply/restore also clears a stale or malformed backup. */
  const resolveBackupForWrite = async (
    store: EditorFontMemento,
    globalValue: string | undefined,
  ): Promise<EditorFontBackup | null> => {
    const backup = resolveValidBackup(store, globalValue);
    if (!backup && store.get<unknown>(EDITOR_FONT_BACKUP_KEY) !== undefined) {
      await store.update(EDITOR_FONT_BACKUP_KEY, undefined);
    }
    return backup;
  };

  const toResult = (
    state: EditorFontState,
    canRestoreOriginal?: boolean,
  ): EditorFontApplyResult => ({
    activeFontFamily: extractPrimaryFontFamily(state.effectiveFontFamily),
    rawFontFamily: state.rawFontFamily,
    hasExplicitSetting: state.hasExplicitSetting,
    hasWorkspaceOverride: state.hasWorkspaceOverride,
    ...(canRestoreOriginal !== undefined ? { canRestoreOriginal } : {}),
  });

  const readStateWithEffective = async () => {
    const state = readCurrentEditorFontState();
    const store = getStore() ?? null;
    if (!store) return { state, result: toResult(state) };
    const backup = resolveValidBackup(store, state.globalValue);
    return { state, result: toResult(state, backup !== null) };
  };
  const readState = async (): Promise<EditorFontApplyResult> =>
    (await readStateWithEffective()).result;

  const restoreOriginal = async (
    rawFontFamily: string,
    store: EditorFontMemento | null,
  ): Promise<EditorFontApplyResult> => {
    const editorConfig = vscode.workspace.getConfiguration("editor");
    if (!store) {
      // Legacy path (no backup store): the webview supplies the raw value it observed first.
      const rawValue = rawFontFamily.trim();
      if (!isSafeRawFontFamily(rawValue)) {
        throw new Error("Invalid font family value");
      }
      await editorConfig.update(
        "fontFamily",
        rawValue.length > 0 ? rawValue : undefined,
        vscode.ConfigurationTarget.Global,
      );
      return toResult(readCurrentEditorFontState());
    }

    const backup = await resolveBackupForWrite(store, readCurrentEditorFontState().globalValue);
    if (!backup) {
      // Nothing Huefy wrote is still in place; never clobber the user's current value.
      throw new Error("No Huefy editor font change to restore");
    }
    await editorConfig.update(
      "fontFamily",
      backup.hadGlobalValue ? backup.globalValue : undefined,
      vscode.ConfigurationTarget.Global,
    );
    await store.update(EDITOR_FONT_BACKUP_KEY, undefined);
    return toResult(readCurrentEditorFontState(), false);
  };

  const applyFont = async (
    fontFamily: string,
    store: EditorFontMemento | null,
  ): Promise<EditorFontApplyResult> => {
    const cleaned = sanitizeFontFamilyName(fontFamily);
    const formatted = cleaned ? formatVsCodeEditorFontFamily(cleaned) : null;
    if (!formatted) {
      throw new Error("Unsupported font family name");
    }
    const editorConfig = vscode.workspace.getConfiguration("editor");
    if (!store) {
      await editorConfig.update("fontFamily", formatted, vscode.ConfigurationTarget.Global);
      return toResult(readCurrentEditorFontState());
    }

    const before = readCurrentEditorFontState();
    const existing = await resolveBackupForWrite(store, before.globalValue);
    if (!existing && before.globalValue === formatted) {
      // Already exactly this value and not written by Huefy: nothing to change or restore.
      return toResult(before, false);
    }

    const previousStored = store.get<unknown>(EDITOR_FONT_BACKUP_KEY);
    const nextBackup: EditorFontBackup = existing
      ? { ...existing, appliedValue: formatted }
      : {
          version: 1,
          hadGlobalValue: before.globalValue !== undefined,
          ...(before.globalValue !== undefined ? { globalValue: before.globalValue } : {}),
          appliedValue: formatted,
        };
    // Persist the snapshot before writing so the configuration-change refresh triggered by
    // our own write already sees a matching `appliedValue`.
    await store.update(EDITOR_FONT_BACKUP_KEY, nextBackup);
    try {
      await editorConfig.update("fontFamily", formatted, vscode.ConfigurationTarget.Global);
    } catch (error) {
      await store.update(EDITOR_FONT_BACKUP_KEY, previousStored);
      throw error;
    }
    return toResult(readCurrentEditorFontState(), true);
  };

  const setEditorFont = (fontFamily: string, options?: EditorFontSetOptions) =>
    serialize(() => {
      const store = getStore() ?? null;
      return options?.restoreRaw
        ? restoreOriginal(fontFamily, store)
        : applyFont(fontFamily, store);
    });

  const postInstalledFonts = async (
    postToPanel: (message: HostToWebviewMessage) => Promise<boolean>,
    requestId?: string,
  ): Promise<void> => {
    try {
      const scanned = await listInstalledFonts();
      const { state, result: current } = await serialize(readStateWithEffective);
      const snapshot = buildInstalledFontsSnapshot(
        scanned,
        state.effectiveFontFamily,
        current.hasExplicitSetting,
      );
      await postToPanel({
        type: "installed-fonts",
        ok: true,
        fonts: snapshot.fonts,
        activeFontFamily: snapshot.activeFontFamily,
        rawFontFamily: current.rawFontFamily,
        hasExplicitSetting: snapshot.hasExplicitSetting,
        hasWorkspaceOverride: current.hasWorkspaceOverride,
        ...(current.canRestoreOriginal !== undefined
          ? { canRestoreOriginal: current.canRestoreOriginal }
          : {}),
        ...(requestId ? { requestId } : {}),
      });
    } catch (error) {
      await postToPanel({
        type: "installed-fonts",
        ok: false,
        fonts: [],
        activeFontFamily: "",
        rawFontFamily: "",
        hasExplicitSetting: false,
        error: String(error),
        ...(requestId ? { requestId } : {}),
      });
    }
  };

  return { postInstalledFonts, setEditorFont, readState: () => serialize(readState) };
};
