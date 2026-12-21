import { useEffect } from "react";

type UseUndoRedoHotkeysParams = {
  enabled?: boolean;
  onUndo: () => void;
  onRedo: () => void;
};

type NavigatorWithUAData = Navigator & {
  userAgentData?: {
    platform?: string;
  };
};

export const isMacPlatform = (platformHint?: string | null, userAgent = "") => {
  const primary = (platformHint ?? "").trim();
  const source = (primary || userAgent).toUpperCase();
  return source.includes("MAC");
};

type HistoryHotkeyInput = Pick<
  KeyboardEvent,
  "key" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey" | "isComposing"
> & {
  isMac: boolean;
};

export const resolveHistoryHotkeyAction = (input: HistoryHotkeyInput): "undo" | "redo" | null => {
  if (input.isComposing) return null;
  if (input.altKey) return null;

  const withMod = input.isMac ? input.metaKey : input.ctrlKey;
  if (!withMod) return null;

  const key = input.key.toLowerCase();
  if (key === "z" && !input.shiftKey) return "undo";
  if (key === "y" || (key === "z" && input.shiftKey)) return "redo";
  return null;
};

export const isTextEditingTarget = (target: EventTarget | null) => {
  const element = target as {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
  } | null;
  if (!element) return false;

  const tagName = (element.tagName ?? "").toUpperCase();
  if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") return true;
  if (
    typeof element.closest === "function" &&
    element.closest(
      '[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]',
    )
  ) {
    return true;
  }

  return Boolean(element.isContentEditable);
};

export const useUndoRedoHotkeys = ({
  enabled = true,
  onUndo,
  onRedo,
}: UseUndoRedoHotkeysParams) => {
  useEffect(() => {
    if (!enabled) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTextEditingTarget(event.target)) return;

      const userAgentPlatform = (navigator as NavigatorWithUAData).userAgentData?.platform;
      const isMac = isMacPlatform(userAgentPlatform, navigator.userAgent);
      const action = resolveHistoryHotkeyAction({
        key: event.key,
        shiftKey: event.shiftKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        isComposing: event.isComposing,
        isMac,
      });

      if (action === "undo") {
        event.preventDefault();
        onUndo();
        return;
      }

      if (action === "redo") {
        event.preventDefault();
        onRedo();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled, onRedo, onUndo]);
};
