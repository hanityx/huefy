import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { MessageKey } from "@/shared/model/i18n";
import { cloneTheme, MAX_HISTORY_COUNT, touchTheme, type Theme } from "@/shared/model/models";
import {
  isThemeSnapshotEqual,
  pushWithCap,
  resolveThemeMutation,
  resolveThemePreviewMutation,
  type ThemeMutationInput,
} from "@/app/history/history";

const copyTheme = (theme: Theme) => cloneTheme(theme);

type Translator = (key: MessageKey, params?: Record<string, string | number>) => string;

type UseThemeHistoryParams = {
  theme: Theme;
  setTheme: Dispatch<SetStateAction<Theme>>;
  onThemeMutationStart: () => void;
  setStatus: Dispatch<SetStateAction<string>>;
  showToast: (message: string) => void;
  t: Translator;
};

export const useThemeHistory = ({
  theme,
  setTheme,
  onThemeMutationStart,
  setStatus,
  showToast,
  t,
}: UseThemeHistoryParams) => {
  const [history, setHistory] = useState<Theme[]>([]);
  const [future, setFuture] = useState<Theme[]>([]);
  const [isPreviewActive, setIsPreviewActive] = useState(false);
  const themeRef = useRef(theme);
  const historyRef = useRef<Theme[]>(history);
  const futureRef = useRef<Theme[]>(future);
  const previewOriginRef = useRef<Theme | null>(null);

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    futureRef.current = future;
  }, [future]);

  const appendHistory = useCallback((snapshot: Theme) => {
    setHistory((prev) => {
      const next = pushWithCap(prev, snapshot, MAX_HISTORY_COUNT);
      historyRef.current = next;
      return next;
    });
  }, []);

  const pushHistory = useCallback(
    (nextInput: ThemeMutationInput) => {
      const current = themeRef.current;
      const next = resolveThemeMutation(current, nextInput);
      if (current.meta.pinId === next.meta.pinId && isThemeSnapshotEqual(current, next)) {
        previewOriginRef.current = null;
        setIsPreviewActive(false);
        return;
      }
      previewOriginRef.current = null;
      setIsPreviewActive(false);
      appendHistory(copyTheme(current));
      setFuture(() => {
        futureRef.current = [];
        return [];
      });
      onThemeMutationStart();
      const touched = touchTheme(next);
      themeRef.current = touched;
      setTheme(touched);
    },
    [appendHistory, onThemeMutationStart, setTheme],
  );

  const setThemePreview = useCallback(
    (buildNextTheme: (current: Theme) => Theme) => {
      const current = themeRef.current;
      const previewNext = resolveThemePreviewMutation(current, buildNextTheme);
      if (isThemeSnapshotEqual(current, previewNext)) {
        return;
      }

      if (previewOriginRef.current === null) {
        previewOriginRef.current = copyTheme(current);
        setIsPreviewActive(true);
      }
      onThemeMutationStart();
      const next = touchTheme(previewNext);
      themeRef.current = next;
      setTheme(next);
    },
    [onThemeMutationStart, setTheme],
  );

  const commitThemePreview = useCallback(() => {
    const previewOrigin = previewOriginRef.current;
    if (!previewOrigin) return;
    previewOriginRef.current = null;
    setIsPreviewActive(false);
    if (isThemeSnapshotEqual(previewOrigin, themeRef.current)) return;
    appendHistory(previewOrigin);
    setFuture(() => {
      futureRef.current = [];
      return [];
    });
  }, [appendHistory]);

  const getLatestTheme = useCallback(() => themeRef.current, []);

  const undo = useCallback(() => {
    const currentHistory = historyRef.current;
    if (!currentHistory.length) return;

    const previous = currentHistory[currentHistory.length - 1];
    const currentTheme = copyTheme(themeRef.current);
    setHistory((prev) => {
      const next = prev.slice(0, -1);
      historyRef.current = next;
      return next;
    });
    setFuture((prev) => {
      const next = [currentTheme, ...prev];
      futureRef.current = next;
      return next;
    });
    onThemeMutationStart();
    const copied = copyTheme(previous);
    previewOriginRef.current = null;
    themeRef.current = copied;
    setIsPreviewActive(false);
    setTheme(copied);
    setStatus(t("status.undo"));
    showToast(t("toast.undo"));
  }, [onThemeMutationStart, setStatus, setTheme, showToast, t]);

  const redo = useCallback(() => {
    const currentFuture = futureRef.current;
    if (!currentFuture.length) return;

    const [next, ...rest] = currentFuture;
    const currentTheme = copyTheme(themeRef.current);
    setFuture(() => {
      futureRef.current = rest;
      return rest;
    });
    appendHistory(currentTheme);
    onThemeMutationStart();
    const copied = copyTheme(next);
    previewOriginRef.current = null;
    themeRef.current = copied;
    setIsPreviewActive(false);
    setTheme(copied);
    setStatus(t("status.redo"));
    showToast(t("toast.redo"));
  }, [appendHistory, onThemeMutationStart, setStatus, setTheme, showToast, t]);

  return {
    history,
    future,
    isPreviewActive,
    getLatestTheme,
    pushHistory,
    setThemePreview,
    commitThemePreview,
    undo,
    redo,
  };
};
