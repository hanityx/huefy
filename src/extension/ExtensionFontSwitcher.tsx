import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import type { InstalledFontEntry } from "@/shared/infra/vscodeBridge";
import { Button, TextField, cn } from "@/shared/ui";
import { computeFontMenuPlacement } from "./extensionFontMenuPlacement";
import styles from "./ExtensionFontSwitcher.module.css";

export type ExtensionFontSwitcherProps = {
  fonts: readonly InstalledFontEntry[];
  activeFont: string;
  loading?: boolean;
  canRestoreOriginal?: boolean;
  label: string;
  defaultLabel: string;
  loadingLabel: string;
  emptyLabel: string;
  searchPlaceholder: string;
  restoreLabel: string;
  /** Optional bottom obstruction (e.g. floating dock rail) to avoid overlapping when room permits. */
  avoidBottomRef?: RefObject<HTMLElement | null>;
  onOpen?: () => void;
  onSelectFont: (family: string) => void;
  onRestoreOriginal?: () => void;
  className?: string;
};

export function ExtensionFontSwitcher({
  fonts,
  activeFont,
  loading = false,
  canRestoreOriginal = false,
  label,
  defaultLabel,
  loadingLabel,
  emptyLabel,
  searchPlaceholder,
  restoreLabel,
  avoidBottomRef,
  onOpen,
  onSelectFont,
  onRestoreOriginal,
  className,
}: ExtensionFontSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [inheritedTheme, setInheritedTheme] = useState<string | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const displayName = activeFont.trim() || defaultLabel;
  const normalizedQuery = query.trim().toLowerCase();
  const filteredFonts = useMemo(() => {
    if (!normalizedQuery) return fonts;
    return fonts.filter((entry) => entry.family.toLowerCase().includes(normalizedQuery));
  }, [fonts, normalizedQuery]);

  const showSearch = fonts.length > 8;

  const getTriggerElement = useCallback(
    () =>
      rootRef.current?.querySelector<HTMLButtonElement>('[data-testid="ext-font-trigger"]') ?? null,
    [],
  );

  const containsNode = useCallback(
    (node: Node | null) =>
      Boolean(node && (rootRef.current?.contains(node) || menuRef.current?.contains(node))),
    [],
  );

  const measureMenuPlacement = useCallback(() => {
    const anchor = getTriggerElement() ?? rootRef.current;
    const menuNode = menuRef.current;
    if (!anchor || !menuNode || typeof window === "undefined") return;
    const triggerRect = anchor.getBoundingClientRect();
    const avoidBottomTop = avoidBottomRef?.current?.getBoundingClientRect().top ?? null;
    const next = computeFontMenuPlacement(triggerRect, window.innerWidth, window.innerHeight, {
      avoidBottomTop,
    });
    menuNode.style.setProperty("--ext-font-menu-left", `${next.left}px`);
    menuNode.style.setProperty("--ext-font-menu-width", `${next.width}px`);
    menuNode.style.setProperty("--ext-font-menu-max-height", `${next.maxHeight}px`);
    if (next.top !== undefined) {
      menuNode.style.setProperty("--ext-font-menu-top", `${next.top}px`);
      menuNode.style.removeProperty("--ext-font-menu-bottom");
    } else {
      menuNode.style.removeProperty("--ext-font-menu-top");
      if (next.bottom !== undefined) {
        menuNode.style.setProperty("--ext-font-menu-bottom", `${next.bottom}px`);
      } else {
        menuNode.style.removeProperty("--ext-font-menu-bottom");
      }
    }
    const themeAttr =
      rootRef.current?.closest("[data-theme]")?.getAttribute("data-theme") ?? undefined;
    setInheritedTheme(themeAttr);
  }, [avoidBottomRef, getTriggerElement]);

  const focusTrigger = useCallback(() => {
    getTriggerElement()?.focus();
  }, [getTriggerElement]);

  const closeMenu = useCallback(
    (restoreFocus = false) => {
      setOpen(false);
      setQuery("");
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
      if (nextTarget instanceof Node && containsNode(nextTarget)) {
        return;
      }
      closeMenu(false);
    },
    [closeMenu, containsNode, open],
  );

  useLayoutEffect(() => {
    if (!open) return;
    measureMenuPlacement();
    const handleScroll = (event: Event) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) {
        return;
      }
      measureMenuPlacement();
    };
    window.addEventListener("resize", measureMenuPlacement);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("resize", measureMenuPlacement);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [measureMenuPlacement, open]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !containsNode(event.target)) {
        closeMenu(false);
      }
    };

    const handleFocusIn = (event: globalThis.FocusEvent) => {
      if (event.target instanceof Node && !containsNode(event.target)) {
        closeMenu(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      const focusInside = Boolean(
        document.activeElement instanceof Node && containsNode(document.activeElement),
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

      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
        return;
      }

      const options = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [],
      );
      if (options.length === 0) return;

      event.preventDefault();
      const currentIndex = options.findIndex((node) => node === document.activeElement);
      const nextIndex =
        event.key === "ArrowDown"
          ? currentIndex < 0
            ? 0
            : (currentIndex + 1) % options.length
          : currentIndex <= 0
            ? options.length - 1
            : (currentIndex - 1) % options.length;
      options[nextIndex]?.focus();
    };

    const handleMenuMouseDown = (event: MouseEvent) => {
      if (event.target instanceof Element && !event.target.closest("input, button")) {
        event.preventDefault();
      }
    };

    const menuNode = menuRef.current;
    menuNode?.addEventListener("mousedown", handleMenuMouseDown);
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("focusin", handleFocusIn);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      menuNode?.removeEventListener("mousedown", handleMenuMouseDown);
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("focusin", handleFocusIn);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [closeMenu, containsNode, open]);

  useEffect(() => {
    if (!open) return;
    if (showSearch) {
      menuRef.current?.querySelector<HTMLInputElement>("input")?.focus();
      return;
    }
    const selected =
      menuRef.current?.querySelector<HTMLButtonElement>('[role="option"][aria-selected="true"]') ??
      menuRef.current?.querySelector<HTMLButtonElement>('[role="option"]');
    selected?.focus();
    selected?.scrollIntoView?.({ block: "nearest" });
  }, [open, showSearch]);

  const handleToggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        onOpen?.();
      } else {
        setQuery("");
      }
      return next;
    });
  };

  const handleSelect = (family: string) => {
    onSelectFont(family);
    closeMenu(true);
  };

  const handleRestore = () => {
    onRestoreOriginal?.();
    closeMenu(true);
  };

  const menuElement = open ? (
    <div
      ref={menuRef}
      className={styles.menu}
      data-theme={inheritedTheme}
      data-testid="ext-font-menu"
    >
      {showSearch ? (
        <div className={styles.searchWrap}>
          <TextField
            label={label}
            hideLabel
            value={query}
            placeholder={searchPlaceholder}
            inputClassName={styles.searchInput}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      ) : null}

      <div id={listboxId} role="listbox" aria-label={label} className={styles.list}>
        {loading && fonts.length === 0 ? (
          <div className={styles.emptyState}>{loadingLabel}</div>
        ) : filteredFonts.length === 0 ? (
          <div className={styles.emptyState}>{emptyLabel}</div>
        ) : (
          filteredFonts.map((entry) => {
            const selected =
              activeFont.trim().length > 0 &&
              entry.family.toLowerCase() === activeFont.trim().toLowerCase();
            return (
              <Button
                key={entry.family}
                variant="ghost"
                size="sm"
                role="option"
                aria-selected={selected}
                data-font-family={entry.family}
                className={cn(styles.option, selected && styles.optionActive)}
                onClick={() => handleSelect(entry.family)}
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
                  <span className={styles.optionName}>{entry.family}</span>
                </span>
              </Button>
            );
          })
        )}
      </div>

      {canRestoreOriginal && onRestoreOriginal ? (
        <div className={styles.footer}>
          <Button
            variant="ghost"
            size="sm"
            className={styles.restoreBtn}
            data-testid="ext-font-restore"
            onClick={handleRestore}
          >
            {restoreLabel}
          </Button>
        </div>
      ) : null}
    </div>
  ) : null;

  return (
    <div ref={rootRef} className={cn(styles.root, className)} onBlur={handleRootBlur}>
      <Button
        variant="ghost"
        size="sm"
        className={cn(styles.trigger, open && styles.triggerOpen)}
        aria-label={`${label}: ${displayName}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        data-testid="ext-font-trigger"
        title={`${label}: ${displayName}`}
        onClick={handleToggle}
      >
        <span className={styles.triggerText}>{displayName}</span>
        <span aria-hidden="true" className={styles.compactGlyph}>
          Aa
        </span>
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

      {menuElement && typeof document !== "undefined"
        ? createPortal(menuElement, document.body)
        : menuElement}
    </div>
  );
}
