import { useCallback, useEffect, useRef, useState } from "react";
import { isThemeSnapshotEqual } from "@/app/history/history";
import { planThemeSave } from "@/app/persistence/persistence";
import {
  loadPins,
  readStoredTheme,
  saveRecoveryPin,
  saveTheme,
  THEME_STORAGE_KEY,
  type StoredTheme,
} from "@/shared/infra/storage";
import type { Theme } from "@/shared/model/models";

type UseThemePersistenceParams = {
  initial: StoredTheme;
  theme: Theme;
  pinApplication: number;
  setPins: (pins: Theme[]) => void;
  pauseThemePersistence: boolean;
};

export const useThemePersistence = ({
  initial,
  theme,
  pinApplication,
  setPins,
  pauseThemePersistence,
}: UseThemePersistenceParams) => {
  const [storageError, setStorageError] = useState(false);
  const latest = useRef({ theme, pinApplication, pauseThemePersistence });
  const lastSavedPinApplication = useRef(pinApplication);
  const base = useRef<StoredTheme>({
    ...theme,
    revision: initial.revision,
    sourceRevision: initial.sourceRevision,
  });
  const recoveryId = useRef<string | undefined>(undefined);

  const persist = useCallback(() => {
    const {
      theme: local,
      pinApplication: selection,
      pauseThemePersistence: paused,
    } = latest.current;
    if (paused) return true;
    const pinApplied = selection !== lastSavedPinApplication.current;
    const stored = readStoredTheme();
    if (!pinApplied && stored && isThemeSnapshotEqual(base.current, local)) return true;

    const plan = planThemeSave(base.current, local, stored, pinApplied);
    if (plan.kind === "recover" || (recoveryId.current && plan.kind !== "replace")) {
      const id = saveRecoveryPin(local, recoveryId.current);
      if (!id) return false;
      recoveryId.current = id;
      // Saving our pin did not take ownership of the sibling's draft.
      base.current = {
        ...local,
        revision: base.current.revision,
        sourceRevision: base.current.sourceRevision,
      };
      // Storage events only notify sibling tabs. Update this tab's tray too.
      setPins(loadPins());
      return true;
    }

    if (plan.kind === "replace" && plan.backup) {
      const backup = plan.backup;
      // A prior attempt may have saved the backup before the main write failed.
      if (!loadPins().some((pin) => isThemeSnapshotEqual(pin, backup))) {
        if (!saveRecoveryPin(backup)) return false;
        setPins(loadPins());
      }
    }
    const revision = (stored?.revision ?? 0) + 1;
    const sourceRevision = plan.kind === "replace" ? revision : (stored?.sourceRevision ?? 0);
    if (!saveTheme({ ...plan.theme, revision, sourceRevision })) return false;
    recoveryId.current = undefined;
    lastSavedPinApplication.current = selection;
    // A merge can contain sibling edits that this tab never displayed. Only
    // acknowledge a shared revision when the visible draft matches it.
    base.current = {
      ...local,
      revision: isThemeSnapshotEqual(local, plan.theme) ? revision : base.current.revision,
      sourceRevision,
    };
    return true;
  }, [setPins]);

  const retryPersistence = useCallback(() => setStorageError(!persist()), [persist]);

  useEffect(() => {
    latest.current = { theme, pinApplication, pauseThemePersistence };
    if (pauseThemePersistence) return;
    const timer = setTimeout(() => {
      // Serialize overlapping read/merge/write cycles, including equal debounce deadlines.
      if (!navigator.locks) return retryPersistence();
      void navigator.locks
        .request(THEME_STORAGE_KEY, retryPersistence)
        .catch(() => setStorageError(true));
    }, 180);
    return () => clearTimeout(timer);
  }, [theme, pinApplication, pauseThemePersistence, retryPersistence]);

  useEffect(() => {
    // Closing a tab cannot wait for an asynchronous lock or the debounce timer.
    const flush = () => {
      persist();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("beforeunload", flush);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("beforeunload", flush);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      flush();
    };
  }, [persist]);

  return { storageError, retryPersistence };
};
