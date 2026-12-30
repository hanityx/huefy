import { useEffect, useRef } from "react";
import { Button, TextField } from "@/shared/ui";
import type { ProductTranslator } from "@/features/gallery/components/feedProductText";
import { HUE_FILTERS, type HueFilterKey } from "@/features/gallery/components/feedHueFilters";
import styles from "./FeedFilterBar.module.css";

export type FeedFilterBarProps = {
  hueFilter: HueFilterKey;
  query: string;
  queryInput: string;
  instantSearch?: boolean;
  shortcutDisabled?: boolean;
  webview?: boolean;
  t: ProductTranslator;
  onHueFilterChange: (filter: HueFilterKey) => void;
  onQueryInputChange: (value: string) => void;
  onQuerySubmit: (value: string) => void;
  onQueryClear: () => void;
};

export function FeedFilterBar({
  hueFilter,
  query,
  queryInput,
  instantSearch = false,
  shortcutDisabled = false,
  webview = false,
  t,
  onHueFilterChange,
  onQueryInputChange,
  onQuerySubmit,
  onQueryClear,
}: FeedFilterBarProps) {
  const formRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (webview || shortcutDisabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }
      const input = formRef.current?.querySelector<HTMLInputElement>("#feed-search");
      if (!input) return;
      event.preventDefault();
      input.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortcutDisabled, webview]);

  const searchPlaceholder = t("feed.searchPlaceholder");

  return (
    <form
      ref={formRef}
      className={`${styles.filterBar} ${webview ? styles.filterBarWebview : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        onQuerySubmit(queryInput.trim());
      }}
    >
      <div className={styles.huePaletteGroup} role="group" aria-label={t("feed.hueFilterAria")}>
        {HUE_FILTERS.map((filter) => {
          const filterLabel = t(filter.labelKey);
          const selectedLabel = hueFilter === filter.key ? ` ${t("feed.selected")}` : "";
          const shortLabel = filter.shortLabelKey ? t(filter.shortLabelKey) : filterLabel;
          // WCAG 2.5.3 Label in Name: accessible name matches visible chip label.
          const accessibleLabel = filter.key === "all" ? filterLabel : shortLabel;
          const isActive = hueFilter === filter.key;
          return (
            <Button
              key={filter.key}
              variant="ghost"
              size="sm"
              className={`${styles.huePaletteButton} ${isActive ? styles.huePaletteButtonActive : ""}`}
              aria-label={`${accessibleLabel} ${filter.rangeLabel}${selectedLabel}`}
              aria-pressed={isActive}
              onClick={() => onHueFilterChange(filter.key)}
            >
              {filter.swatches.length === 1 ? (
                <span className={styles.huePaletteSwatches} aria-hidden="true">
                  <span
                    className={styles.huePaletteSwatch}
                    style={{ backgroundColor: filter.swatches[0] }}
                  />
                </span>
              ) : filter.swatches.length > 1 ? (
                <span
                  className={styles.huePaletteSwatches}
                  aria-hidden="true"
                  style={{
                    background: `conic-gradient(${[...filter.swatches, filter.swatches[0]].join(", ")})`,
                  }}
                />
              ) : null}
              <span className={styles.huePaletteLabel}>{shortLabel}</span>
            </Button>
          );
        })}
      </div>

      <div className={styles.searchBox}>
        <Button
          type="submit"
          variant="ghost"
          size="sm"
          className={styles.searchSubmitBtn}
          aria-label={t("feed.searchSubmit")}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="7.25" cy="7.25" r="4.75" stroke="currentColor" strokeWidth="1.4" />
            <path
              d="M10.75 10.75 13.75 13.75"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
        </Button>
        <TextField
          id="feed-search"
          className={styles.searchField}
          labelClassName={styles.srOnly}
          inputClassName={styles.searchInput}
          label={t("feed.search")}
          aria-label={t("feed.searchSubmit")}
          value={queryInput}
          placeholder={searchPlaceholder}
          onChange={(event) => {
            const value = event.target.value;
            onQueryInputChange(value);
            const trimmed = value.trim();
            if (!trimmed && query) {
              onQueryClear();
            } else if (instantSearch) {
              onQuerySubmit(trimmed);
            }
          }}
        />
        {query || queryInput ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={styles.searchClearBtn}
            aria-label={t("feed.clear")}
            onClick={onQueryClear}
          >
            ×
          </Button>
        ) : null}
      </div>
    </form>
  );
}
