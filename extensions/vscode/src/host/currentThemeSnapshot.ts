import * as vscode from "vscode";
import {
  buildInstalledThemeSnapshot,
  listInstalledThemesWithPreviews,
  resolveActiveInstalledTheme,
  type InstalledThemeContribution,
  type InstalledThemeExtensionSource,
} from "../themeArtifacts/installedThemes";
import {
  buildRevertPlan,
  hasAppliedEntries,
  reconcilePendingAppliedState,
} from "../themeArtifacts/themeApply";
import type { HostToWebviewMessage } from "../protocol/messages";
import type { AppliedState } from "../protocol/stateGuards";
import { buildCurrentThemeSnapshot as buildCurrentThemeSnapshotPayload } from "../themeArtifacts/themeSnapshot";

export type PanelPoster = (message: HostToWebviewMessage) => Promise<boolean>;

const collectInstalledThemeExtensions = (): InstalledThemeExtensionSource[] =>
  vscode.extensions.all.map((extension) => {
    const pkg = extension.packageJSON as {
      displayName?: unknown;
      name?: unknown;
      contributes?: { themes?: unknown };
    };
    const rawThemes = Array.isArray(pkg?.contributes?.themes)
      ? pkg.contributes.themes.filter(
          (theme): theme is InstalledThemeContribution =>
            Boolean(theme) && typeof theme === "object" && !Array.isArray(theme),
        )
      : [];
    const extensionName =
      typeof pkg?.displayName === "string" && pkg.displayName.trim().length > 0
        ? pkg.displayName.trim()
        : typeof pkg?.name === "string" && pkg.name.trim().length > 0
          ? pkg.name.trim()
          : undefined;

    return {
      extensionId: extension.id,
      ...(extensionName ? { extensionName } : {}),
      extensionPath: extension.extensionPath,
      themes: rawThemes,
    };
  });

const asPlainRecord = (value: unknown): Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const buildCurrentThemeSnapshot = async (appliedState?: AppliedState | null) => {
  const workbenchConfig = vscode.workspace.getConfiguration("workbench");
  const editorConfig = vscode.workspace.getConfiguration("editor");
  const terminalConfig = vscode.workspace.getConfiguration("terminal.integrated");

  let colorCustomizations = asPlainRecord(
    workbenchConfig.get<Record<string, unknown>>("colorCustomizations"),
  );
  let tokenColorCustomizations = asPlainRecord(
    editorConfig.get<Record<string, unknown>>("tokenColorCustomizations"),
  );
  let semanticTokenColorCustomizations = asPlainRecord(
    editorConfig.get<Record<string, unknown>>("semanticTokenColorCustomizations"),
  );

  // Strip Huefy's own active overlay in memory so "Use active theme" always reads
  // the true underlying VS Code theme instead of re-importing Huefy's prior edits.
  if (appliedState && hasAppliedEntries(appliedState)) {
    const currentSnapshot = {
      workbench: colorCustomizations,
      token: tokenColorCustomizations,
      semantic: semanticTokenColorCustomizations,
      settings: {},
      colorTheme: workbenchConfig.get<string>("colorTheme"),
    };
    const reconciled = reconcilePendingAppliedState(appliedState, currentSnapshot);
    if (reconciled) {
      const cleanPlan = buildRevertPlan({
        appliedState: reconciled,
        current: currentSnapshot,
      });
      if (cleanPlan) {
        colorCustomizations = cleanPlan.workbench;
        tokenColorCustomizations = cleanPlan.token;
        semanticTokenColorCustomizations = cleanPlan.semantic;
      }
    }
  }

  return buildCurrentThemeSnapshotPayload({
    extensions: collectInstalledThemeExtensions().map((extension) => ({
      extensionId: extension.extensionId,
      extensionName: extension.extensionName,
      extensionPath: extension.extensionPath,
      themes: extension.themes.map((theme) => ({
        label: typeof theme.label === "string" ? theme.label : undefined,
        id: typeof theme.id === "string" ? theme.id : undefined,
        uiTheme: typeof theme.uiTheme === "string" ? theme.uiTheme : undefined,
        path: typeof theme.path === "string" ? theme.path : undefined,
      })),
    })),
    workbench: {
      colorTheme: workbenchConfig.get<string>("colorTheme"),
      colorCustomizations,
    },
    editor: {
      tokenColorCustomizations,
      semanticTokenColorCustomizations,
      fontFamily: editorConfig.get<string>("fontFamily"),
      fontSize: editorConfig.get<number>("fontSize"),
      lineHeight: editorConfig.get<number>("lineHeight"),
      fontLigatures: editorConfig.get<boolean>("fontLigatures"),
    },
    terminal: {
      fontFamily: terminalConfig.get<string>("fontFamily"),
      fontSize: terminalConfig.get<number>("fontSize"),
      lineHeight: terminalConfig.get<number>("lineHeight"),
    },
  });
};

export const resolveCurrentActiveHostTheme = (): {
  id?: string;
  label?: string;
  uiTheme?: string;
} => {
  const activeColorTheme = vscode.workspace
    .getConfiguration("workbench")
    .get<string>("colorTheme")
    ?.trim();
  const active = resolveActiveInstalledTheme(collectInstalledThemeExtensions(), activeColorTheme);
  return {
    ...(active?.id ? { id: active.id } : {}),
    ...(active?.uiTheme ? { uiTheme: active.uiTheme } : {}),
    ...(active?.label
      ? { label: active.label }
      : activeColorTheme
        ? { label: activeColorTheme }
        : {}),
  };
};

export const postCurrentThemeSnapshot = async (
  postToPanel: PanelPoster,
  requestId?: string,
  options?: {
    liveSync?: boolean;
    syncSeq?: number;
    isStale?: () => boolean;
    getAppliedState?: () => AppliedState | null;
  },
) => {
  try {
    const active = resolveCurrentActiveHostTheme();
    const snapshot = await buildCurrentThemeSnapshot(options?.getAppliedState?.() ?? null);
    if (options?.isStale?.()) return;
    await postToPanel({
      type: "current-theme-snapshot",
      payload: active.uiTheme ? { ...snapshot, uiTheme: active.uiTheme } : snapshot,
      ...(active.id ? { themeId: active.id } : {}),
      ...(requestId ? { requestId } : {}),
      ...(options?.liveSync ? { liveSync: true } : {}),
      ...(typeof options?.syncSeq === "number" ? { syncSeq: options.syncSeq } : {}),
    });
  } catch (error) {
    if (options?.isStale?.()) return;
    await postToPanel({
      type: "current-theme-snapshot-error",
      error: `Huefy current theme import failed: ${String(error)}`,
      ...(requestId ? { requestId } : {}),
    });
  }
};

export const postInstalledThemes = async (
  postToPanel: PanelPoster,
  requestId?: string,
  options?: { syncSeq?: number; isStale?: () => boolean },
) => {
  try {
    const activeColorTheme = vscode.workspace
      .getConfiguration("workbench")
      .get<string>("colorTheme");
    const themes = await listInstalledThemesWithPreviews(
      collectInstalledThemeExtensions(),
      activeColorTheme,
    );
    const activeTheme = themes.find((entry) => entry.isActive);
    if (options?.isStale?.()) return;
    await postToPanel({
      type: "installed-themes",
      themes,
      ...(activeTheme?.id ? { activeThemeId: activeTheme.id } : {}),
      ...(activeColorTheme ? { activeThemeLabel: activeColorTheme } : {}),
      ...(requestId ? { requestId } : {}),
      ...(typeof options?.syncSeq === "number" ? { syncSeq: options.syncSeq } : {}),
    });
  } catch (error) {
    if (options?.isStale?.()) return;
    await postToPanel({
      type: "installed-themes",
      themes: [],
      error: `Huefy installed themes listing failed: ${String(error)}`,
      ...(requestId ? { requestId } : {}),
    });
  }
};

export const postInstalledThemeSnapshot = async (
  postToPanel: PanelPoster,
  themeId: string,
  requestId?: string,
) => {
  try {
    const activeColorTheme = vscode.workspace
      .getConfiguration("workbench")
      .get<string>("colorTheme");
    const snapshot = await buildInstalledThemeSnapshot({
      themeId,
      extensions: collectInstalledThemeExtensions(),
      activeColorTheme,
    });
    await postToPanel({
      type: "current-theme-snapshot",
      payload: snapshot,
      themeId,
      ...(requestId ? { requestId } : {}),
    });
  } catch (error) {
    await postToPanel({
      type: "current-theme-snapshot-error",
      error: `Huefy installed theme import failed: ${String(error)}`,
      themeId,
      ...(requestId ? { requestId } : {}),
    });
  }
};
