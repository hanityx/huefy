import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent as ReactFocusEvent,
} from "react";
import {
  ensureEditorFontLoaded,
  getEditorFontStatus,
  subscribeEditorFontStatus,
} from "@/shared/infra/editorFontLoader";
import { EDITOR_FONT_OPTIONS, findEditorFontOption } from "@/shared/model/editorFonts";
import { Button } from "@/shared/ui/Button";
import { cn } from "@/shared/ui/cn";
import styles from "./EditorFontSwitcher.module.css";

export type EditorFontSwitcherProps = {
  value: string;
  label: string;
  localBadgeLabel?: string;
  onSelectFont: (fontFamily: string) => void;
  className?: string;
};

export function EditorFontSwitcher({
  value,
  label,
  localBadgeLabel = "Local",
  onSelectFont,
  className,
}: EditorFontSwitcherProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const pointerInsideRef = useRef(false);
  const listboxId = useId();

  const currentOption = findEditorFontOption(value);
  const displayName = currentOption ? currentOption.family : value;
  const currentStatus = useSyncExternalStore(
    subscribeEditorFontStatus,
    () => getEditorFontStatus(displayName),
    () => "idle",
  );
  const isFallback = currentStatus === "error";

  const focusTrigger = useCallback(() => {
    rootRef.current
      ?.querySelector<HTMLButtonElement>('[data-testid="editor-font-trigger"]')
      ?.focus();
  }, []);

  const closeMenu = useCallback(
    (restoreFocus = false) => {
      pointerInsideRef.current = false;
      setOpen(false);
      if (restoreFocus) {
        queueMicrotask(focusTrigger);
      }
    },
    [focusTrigger],
  );

  const handleRootBlur = useCallback(
    (event: ReactFocusEvent<HTMLDivElement>) => {
      if (!open) return;
      const nextTarget = event.relatedTarget;
      if (nextTarget instanceof Node && rootRef.current?.contains(nextTarget)) {
        return;
      }
      if (nextTarget === null && pointerInsideRef.current) {
        return;
      }
      closeMenu(false);
    },
    [closeMenu, open],
  );

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        rootRef.current &&
        event.target instanceof Node &&
        !rootRef.current.contains(event.target)
      ) {
        closeMenu(false);
      }
    };

    const handleFocusIn = (event: globalThis.FocusEvent) => {
      if (
        rootRef.current &&
        event.target instanceof Node &&
        !rootRef.current.contains(event.target)
      ) {
        closeMenu(false);
      }
    };

    const handleWindowBlur = () => {
      closeMenu(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      pointerInsideRef.current = false;
      const focusInside = Boolean(
        rootRef.current &&
        document.activeElement instanceof Node &&
        rootRef.current.contains(document.activeElement),
      );
      if (!focusInside) {
        closeMenu(false);
        return;
      }

      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
        return;
      }

      if (
        event.key !== "ArrowDown" &&
        event.key !== "ArrowUp" &&
        event.key !== "Home" &&
        event.key !== "End"
      ) {
        return;
      }

      const options = Array.from(
        rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [],
      );
      if (options.length === 0) return;

      event.preventDefault();
      const currentIndex = options.findIndex((node) => node === document.activeElement);
      let nextIndex = 0;
      if (event.key === "Home") {
        nextIndex = 0;
      } else if (event.key === "End") {
        nextIndex = options.length - 1;
      } else if (event.key === "ArrowDown") {
        nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % options.length;
      } else {
        nextIndex = currentIndex <= 0 ? options.length - 1 : (currentIndex - 1) % options.length;
      }
      options[nextIndex]?.focus();
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("focusin", handleFocusIn);
    window.addEventListener("blur", handleWindowBlur);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      pointerInsideRef.current = false;
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("focusin", handleFocusIn);
      window.removeEventListener("blur", handleWindowBlur);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [closeMenu, open]);

  useEffect(() => {
    if (!open) return;
    const selected =
      rootRef.current?.querySelector<HTMLButtonElement>('[role="option"][aria-selected="true"]') ??
      rootRef.current?.querySelector<HTMLButtonElement>('[role="option"]');
    selected?.focus();
    selected?.scrollIntoView({ block: "nearest" });
  }, [open]);

  const handleSelect = (family: string) => {
    void ensureEditorFontLoaded(family).catch(() => {});
    onSelectFont(family);
    closeMenu(true);
  };

  const triggerAriaLabel = isFallback
    ? `${label}: ${displayName} (fallback: Geist Mono)`
    : `${label}: ${displayName}`;

  const triggerTitle = isFallback ? `${displayName} → Geist Mono` : label;

  return (
    <div
      ref={rootRef}
      className={cn(styles.root, className)}
      onBlur={handleRootBlur}
      onPointerDownCapture={() => {
        pointerInsideRef.current = true;
      }}
      onMouseDownCapture={() => {
        pointerInsideRef.current = true;
      }}
      onTouchStartCapture={() => {
        pointerInsideRef.current = true;
      }}
    >
      <Button
        variant="ghost"
        size="sm"
        className={cn(
          styles.trigger,
          open && styles.triggerOpen,
          isFallback && styles.triggerFallback,
        )}
        aria-label={triggerAriaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        data-testid="editor-font-trigger"
        data-font-status={currentStatus}
        title={triggerTitle}
        onMouseDown={(event) => {
          if (open) event.preventDefault();
        }}
        onClick={() => setOpen((prev) => !prev)}
      >
        {isFallback ? (
          <span
            className={styles.fallbackDot}
            aria-hidden="true"
            data-testid="editor-font-fallback-indicator"
          />
        ) : null}
        <span className={styles.triggerText}>{displayName}</span>
        <svg
          className={cn(styles.chevron, open && styles.chevronOpen)}
          width="9"
          height="9"
          viewBox="0 0 10 10"
          aria-hidden="true"
        >
          <path
            d="M2.2 3.8 5 6.6l2.8-2.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </Button>

      {open ? (
        <div
          id={listboxId}
          role="listbox"
          aria-label={label}
          className={styles.menu}
          data-testid="editor-font-menu"
        >
          {EDITOR_FONT_OPTIONS.map((option) => {
            const selected = option.family.toLowerCase() === value.trim().toLowerCase();
            const optionFailed = getEditorFontStatus(option.family) === "error";
            return (
              <Button
                key={option.family}
                variant="ghost"
                size="sm"
                role="option"
                aria-selected={selected}
                data-font-family={option.family}
                data-font-status={optionFailed ? "error" : undefined}
                className={cn(styles.option, selected && styles.optionActive)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => handleSelect(option.family)}
              >
                <span className={styles.optionLeft}>
                  <span className={styles.checkSlot} aria-hidden="true">
                    {selected ? (
                      <svg width="11" height="11" viewBox="0 0 12 12">
                        <path
                          d="M2.2 6.3 4.8 8.9 9.8 3.4"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    ) : null}
                  </span>
                  <span className={styles.optionName}>{option.family}</span>
                </span>
                {optionFailed ? (
                  <span className={styles.retryTag} aria-hidden="true">
                    ↻
                  </span>
                ) : option.source === "local" ? (
                  <span className={styles.metaTag}>{localBadgeLabel}</span>
                ) : option.ligatures ? (
                  <span className={styles.ligaTag} aria-hidden="true">
                    =&gt;
                  </span>
                ) : null}
              </Button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
