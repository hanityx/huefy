import { useCallback, useRef, useState } from "react";
import { createEditHistory, startHistory, type EditHistory } from "@/shared/domain/editHistory";
import type { MessageKey } from "@/shared/model/i18n";
import { cloneTheme, touchTheme, type Theme } from "@/shared/model/models";
import { isThemeSnapshotEqual } from "@/app/history/history";

export type ThemeMutationInput = Theme | ((current: Theme) => Theme);
type Translator = (key: MessageKey, params?: Record<string, string | number>) => string;
type UseThemeHistoryParams = {
  initial: EditHistory<Theme> | (() => EditHistory<Theme>);
  showToast: (message: string) => void;
  t: Translator;
};

const same = (left: Theme, right: Theme) =>
  left.meta.pinId === right.meta.pinId && isThemeSnapshotEqual(left, right);
const steps = createEditHistory<Theme>(same);
const resolve = (current: Theme, next: ThemeMutationInput): Theme =>
  typeof next === "function" ? next(cloneTheme(current)) : cloneTheme(next);

// LandingRoot unmounts Studio on same-document route changes. Keep the active
// undo stack in this tab's module so returning from Themes preserves Undo/Redo.
let lastHistory: EditHistory<Theme> | null = null;
export const resetThemeHistoryCacheForTests = () => {
  lastHistory = null;
};

export const resumeHistory = (draft: Theme, previousDraft: Theme | null): EditHistory<Theme> =>
  lastHistory && same(lastHistory.present, draft)
    ? lastHistory
    : startHistory(draft, previousDraft && !same(previousDraft, draft) ? previousDraft : null);

export const useThemeHistory = ({ initial, showToast, t }: UseThemeHistoryParams) => {
  const [history, setHistory] = useState(initial);
  const latest = useRef(history);

  const update = useCallback((next: EditHistory<Theme>) => {
    if (next === latest.current) return;
    latest.current = next;
    lastHistory = next;
    setHistory(next);
  }, []);

  const pushHistory = useCallback(
    (nextInput: ThemeMutationInput) =>
      update(steps.edit(latest.current, touchTheme(resolve(latest.current.present, nextInput)))),
    [update],
  );

  const setThemePreview = useCallback(
    (buildNextTheme: (current: Theme) => Theme) => {
      const current = latest.current;
      update(steps.preview(current, touchTheme(buildNextTheme(cloneTheme(current.present)))));
    },
    [update],
  );

  const commitThemePreview = useCallback(() => update(steps.commit(latest.current)), [update]);

  const replaceTheme = useCallback(
    (buildNextTheme: (current: Theme) => Theme) => {
      const current = latest.current;
      const present = buildNextTheme(cloneTheme(current.present));
      if (!same(current.present, present)) update({ ...current, present });
    },
    [update],
  );

  const getLatestTheme = useCallback(() => latest.current.present, []);

  const step = useCallback(
    (run: (current: EditHistory<Theme>) => EditHistory<Theme>, toastKey: MessageKey) => {
      const current = latest.current;
      const next = run(current);
      if (next === current) return;
      update(next);
      if (!same(current.present, next.present)) showToast(t(toastKey));
    },
    [showToast, t, update],
  );

  const undo = useCallback(() => step(steps.undo, "toast.undo"), [step]);
  const redo = useCallback(() => step(steps.redo, "toast.redo"), [step]);

  return {
    theme: history.present,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    isPreviewActive: history.previewFrom !== undefined,
    getLatestTheme,
    pushHistory,
    setThemePreview,
    commitThemePreview,
    replaceTheme,
    undo,
    redo,
  };
};
