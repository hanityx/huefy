import { useEffect, useRef, type RefObject } from "react";
import {
  copyTextViaVsCode,
  isRunningInVsCodeWebview,
  subscribeToVsCodeBridgeResultMessages,
} from "@/shared/infra/vscodeBridge";

type ElementLike = {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
  getAttribute?: (name: string) => string | null;
};

type StudioShortcutInput = {
  key: string;
  code?: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
  target: EventTarget | null;
  modalOpen?: boolean;
};

type StudioShortcutAction = { type: "shuffle" } | { type: "toggleCompare" };

const EDITABLE_CLOSEST_SELECTOR = [
  "input",
  "textarea",
  "select",
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[contenteditable="plaintext-only"]',
  ".monaco-editor",
  ".inputarea",
  '[role="textbox"]',
  '[role="combobox"]',
  '[role="searchbox"]',
].join(", ");

const INTERACTIVE_CONTROL_CLOSEST_SELECTOR = [
  "button",
  "a[href]",
  "summary",
  '[role="button"]',
  '[role="link"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[role="listbox"]',
  '[role="combobox"]',
].join(", ");

const VSCODE_COPY_TIMEOUT_MS = 4000;
let vsCodeCopySeq = 0;

export const isShortcutEditableTarget = (target: EventTarget | null): boolean => {
  const element = target as ElementLike | null;
  if (!element) return false;

  const tagName = (element.tagName ?? "").toUpperCase();
  if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") {
    return true;
  }
  if (element.isContentEditable) return true;
  if (typeof element.closest === "function" && element.closest(EDITABLE_CLOSEST_SELECTOR)) {
    return true;
  }
  return false;
};

export const isInteractiveControlTarget = (target: EventTarget | null): boolean => {
  const element = target as ElementLike | null;
  if (!element) return false;
  const tagName = (element.tagName ?? "").toUpperCase();
  if (tagName === "BUTTON" || tagName === "A" || tagName === "SUMMARY") return true;
  if (
    typeof element.closest === "function" &&
    element.closest(INTERACTIVE_CONTROL_CLOSEST_SELECTOR)
  ) {
    return true;
  }
  return false;
};

const isStudioModalOpen = (doc?: Document | null): boolean => {
  if (!doc) return false;
  return Boolean(doc.querySelector('[role="dialog"], [aria-modal="true"]'));
};

export const resolveStudioShortcut = (input: StudioShortcutInput): StudioShortcutAction | null => {
  if (input.defaultPrevented || input.isComposing || input.modalOpen) return null;
  if (input.ctrlKey || input.metaKey || input.altKey) return null;
  if (isShortcutEditableTarget(input.target)) return null;
  if (isInteractiveControlTarget(input.target)) return null;

  const isSpace = input.key === " " || input.code === "Space";
  if (isSpace) {
    if (input.shiftKey) return null;
    return { type: "shuffle" };
  }

  const isBackslash = input.key === "\\" || (input.code === "Backslash" && !input.shiftKey);
  if (isBackslash) {
    return { type: "toggleCompare" };
  }

  return null;
};

const triggerStudioCompareToggle = (compareGroupLabel: string): boolean => {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }

  const compareEvent = new CustomEvent("huefy:toggle-compare", {
    cancelable: true,
  });
  const handledByListener = !window.dispatchEvent(compareEvent);
  if (handledByListener) return true;

  const groups = document.querySelectorAll<HTMLElement>('[role="group"]');
  for (const group of groups) {
    if (group.getAttribute("aria-label") !== compareGroupLabel) continue;
    const inactive = group.querySelector<HTMLButtonElement>('button[aria-pressed="false"]');
    if (inactive) {
      inactive.click();
      return true;
    }
  }
  return false;
};

const copyTextViaAcknowledgedVsCodeBridge = (text: string): Promise<boolean> =>
  new Promise((resolve) => {
    const requestId = `huefy-copy-${Date.now()}-${++vsCodeCopySeq}`;
    let settled = false;
    let timerId: number | null = null;
    let unsubscribe = () => {};

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (timerId !== null && typeof window !== "undefined") {
        window.clearTimeout(timerId);
        timerId = null;
      }
      unsubscribe();
      resolve(ok);
    };

    unsubscribe = subscribeToVsCodeBridgeResultMessages((message) => {
      if (message.type !== "copy-text-result" || message.requestId !== requestId) {
        return;
      }
      finish(message.ok);
    });

    if (typeof window !== "undefined") {
      timerId = window.setTimeout(() => finish(false), VSCODE_COPY_TIMEOUT_MS);
    }

    const posted = copyTextViaVsCode(text, requestId);
    if (!posted) {
      finish(false);
    }
  });

export const copyTextToClipboard = async (
  text: string,
  options?: { preferVsCodeBridge?: boolean },
): Promise<boolean> => {
  if ((options?.preferVsCodeBridge || isRunningInVsCodeWebview()) && isRunningInVsCodeWebview()) {
    return copyTextViaAcknowledgedVsCodeBridge(text);
  }
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for restricted webview or non-secure test contexts.
    }
  }
  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";
  document.body.appendChild(textarea);
  try {
    textarea.select();
    return Boolean(document.execCommand?.("copy"));
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
};

const isContainerHidden = (container?: HTMLElement | null): boolean => {
  if (!container) return false;
  if (container.closest('[aria-hidden="true"]')) return true;
  if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
    const style = window.getComputedStyle(container);
    if (style.display === "none" || style.visibility === "hidden") return true;
  }
  return false;
};

type UseColorComposerShortcutsParams = {
  enabled?: boolean;
  containerRef?: RefObject<HTMLElement | null>;
  compareGroupLabel: string;
  onShuffle: () => void;
};

export const useColorComposerShortcuts = ({
  enabled = true,
  containerRef,
  compareGroupLabel,
  onShuffle,
}: UseColorComposerShortcutsParams) => {
  const handlersRef = useRef({
    compareGroupLabel,
    onShuffle,
  });

  useEffect(() => {
    handlersRef.current = {
      compareGroupLabel,
      onShuffle,
    };
  }, [compareGroupLabel, onShuffle]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (isContainerHidden(containerRef?.current)) return;

      const action = resolveStudioShortcut({
        key: event.key,
        code: event.code,
        shiftKey: event.shiftKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        isComposing: event.isComposing,
        defaultPrevented: event.defaultPrevented,
        target: event.target,
        modalOpen: isStudioModalOpen(typeof document !== "undefined" ? document : null),
      });
      if (!action) return;

      if (action.type === "shuffle") {
        event.preventDefault();
        handlersRef.current.onShuffle();
        return;
      }
      if (action.type === "toggleCompare") {
        const toggled = triggerStudioCompareToggle(handlersRef.current.compareGroupLabel);
        if (toggled) {
          event.preventDefault();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [containerRef, enabled]);
};
