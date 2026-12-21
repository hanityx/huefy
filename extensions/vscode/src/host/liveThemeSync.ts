import { HUEFY_THEME_LABEL } from "../themeArtifacts/themeApply";

export type WorkspaceThemeSyncControllerOptions = {
  postInstalledThemes: (syncSeq?: number, isStale?: () => boolean) => Promise<void>;
  postCurrentThemeSnapshot: (syncSeq?: number, isStale?: () => boolean) => Promise<void>;
  getActiveColorTheme: () => string | undefined;
  debounceMs?: number;
};

/**
 * Coalesces real-time VS Code workspace theme / extension changes into clean
 * debounced webview pushes with monotonic sequencing. Preserves pending
 * active-theme snapshot intent across superseding extension refreshes so an
 * extension change during an in-flight theme switch never drops the snapshot.
 */
export const createWorkspaceThemeSyncController = ({
  postInstalledThemes,
  postCurrentThemeSnapshot,
  getActiveColorTheme,
  debounceMs = 120,
}: WorkspaceThemeSyncControllerOptions) => {
  let disposed = false;
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;
  let snapshotSyncNeeded = false;
  let latestSeq = 0;

  const flush = async (seq: number) => {
    pendingTimer = null;
    const isStale = () => disposed || seq !== latestSeq;
    if (isStale()) return;

    try {
      await postInstalledThemes(seq, isStale);
    } catch {
      // Ignore transient host post failures on closing panels.
    }

    if (isStale() || !snapshotSyncNeeded) return;

    const activeTheme = getActiveColorTheme()?.trim();
    if (activeTheme === HUEFY_THEME_LABEL) {
      snapshotSyncNeeded = false;
      return;
    }

    try {
      await postCurrentThemeSnapshot(seq, isStale);
      if (!isStale()) {
        snapshotSyncNeeded = false;
      }
    } catch {
      // Ignore transient host post failures on closing panels.
    }
  };

  const schedule = (includeSnapshot: boolean) => {
    if (disposed) return;
    latestSeq += 1;
    const scheduledSeq = latestSeq;
    if (includeSnapshot) {
      snapshotSyncNeeded = true;
    }
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
    }
    pendingTimer = setTimeout(() => {
      void flush(scheduledSeq);
    }, debounceMs);
  };

  return {
    notifyActiveThemeChanged: () => schedule(true),
    notifyConfigurationChanged: (affectsColorTheme: boolean) => {
      if (affectsColorTheme) {
        schedule(true);
      }
    },
    notifyExtensionsChanged: () => schedule(false),
    dispose: () => {
      disposed = true;
      latestSeq += 1;
      snapshotSyncNeeded = false;
      if (pendingTimer !== null) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }
    },
  };
};
