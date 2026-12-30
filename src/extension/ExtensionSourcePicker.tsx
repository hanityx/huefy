import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import type { StudioDraftState } from "@/extension/drafts/studioDraftStore";
import { translate, type Locale } from "@/shared/model/i18n";
import { Button, TextField } from "@/shared/ui";
import type { ExtensionStudioCopyKey } from "./extensionStudioCopy";
import { pickerItems, type PickerItemModel, type PickerTab } from "./extensionSourceModel";
import styles from "./ExtensionSourcePicker.module.css";
import pv from "./ExtensionSourcePickerPreview.module.css";

type PickerProps = {
  isActive: boolean;
  installedThemes: StudioDraftState["installedThemes"];
  sourceId?: string;
  tab: PickerTab;
  setTab: (tab: PickerTab) => void;
  locale?: Locale;
  tx: (key: ExtensionStudioCopyKey, params?: Record<string, string | number>) => string;
  onClose: () => void;
  onRequestThemes: () => void;
  onUseActive: () => void;
  onCommit: (item: PickerItemModel) => void;
};

// Query, keyboard selection and focus are transient dialog state. Keeping
// them here avoids rendering Studio, the editor and the composer on each key.
export function ExtensionSourcePicker({
  isActive,
  installedThemes,
  sourceId,
  tab,
  setTab,
  locale = "en",
  tx,
  onClose,
  onRequestThemes,
  onUseActive,
  onCommit,
}: PickerProps) {
  const [query, setQuery] = useState("");
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const listId = useId();
  const pickerPanelRef = useRef<HTMLDivElement | null>(null);
  const { themes, status } = installedThemes;
  const installedSearch = tx("picker.filterPlaceholder");
  const searchingSamples = tab === "samples";
  const darkLabel = translate(locale, "composer.appearanceDark");
  const lightLabel = translate(locale, "composer.appearanceLight");
  const { dark, light, ordered } = useMemo(
    () => pickerItems(tab, themes, sourceId, tx("picker.samplesShort"), query, locale),
    [tab, themes, sourceId, tx, query, locale],
  );
  const selected =
    ordered.find((item) => item.id === highlightedId) ??
    ordered.find((item) => item.isEditingSource) ??
    ordered.find((item) => item.isHostActive) ??
    ordered[0];
  const palette = selected?.palette;
  const stale = tab === "installed" && status === "error" && themes.length > 0;

  useEffect(() => {
    const input = pickerPanelRef.current?.querySelector<HTMLInputElement>("input");
    input?.focus();
  }, []);

  useEffect(() => {
    if (!isActive) return;
    const onPickerKeyDown = (event: KeyboardEvent) => {
      if (
        event.isComposing ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }
      const panel = pickerPanelRef.current;
      if (!panel) return;
      if (event.key === "Tab") {
        const stops = panel.querySelectorAll<HTMLElement>(
          'input, button:not(:disabled, [tabindex="-1"])',
        );
        const first = stops[0];
        const last = stops[stops.length - 1];
        if (
          document.activeElement === (event.shiftKey ? first : last) ||
          !panel.contains(document.activeElement)
        ) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
        return;
      }
      if (!panel.contains(document.activeElement)) return;
      const role = document.activeElement?.getAttribute("role");
      if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && role === "tab") {
        const nextTab = panel.querySelector<HTMLButtonElement>(
          '[role="tab"][aria-selected="false"]',
        );
        event.preventDefault();
        nextTab?.focus();
        nextTab?.click();
        return;
      }
      if (ordered.length === 0 || (role !== "option" && role !== "combobox")) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const currentIdx = selected ? ordered.findIndex((item) => item.id === selected.id) : 0;
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const nextIdx = (currentIdx + delta + ordered.length) % ordered.length;
        const nextId = ordered[nextIdx].id;
        setHighlightedId(nextId);
        const options = panel.querySelectorAll<HTMLElement>('[role="option"]');
        const targetOption = options[nextIdx];
        if (role === "option") {
          targetOption?.focus({ preventScroll: true });
        }
        if (targetOption && typeof targetOption.scrollIntoView === "function") {
          targetOption.scrollIntoView({ block: "nearest" });
        }
      } else if (event.key === "Enter" && role === "combobox" && selected) {
        event.preventDefault();
        onCommit(selected);
      }
    };
    window.addEventListener("keydown", onPickerKeyDown);
    return () => window.removeEventListener("keydown", onPickerKeyDown);
  }, [onCommit, isActive, ordered, selected]);

  const renderPickerRow = (item: PickerItemModel) => {
    const isSelected = selected?.id === item.id;
    const { palette } = item;
    const rolesFound = palette?.rolesFound ?? 0;
    return (
      <Button
        key={`${item.source}-${item.id}`}
        variant="ghost"
        size="sm"
        role="option"
        id={`${listId}-${encodeURIComponent(item.id)}`}
        aria-selected={isSelected}
        data-host-active={item.isHostActive ? "true" : undefined}
        data-editing-source={item.isEditingSource ? "true" : undefined}
        tabIndex={isSelected ? 0 : -1}
        onFocus={() => setHighlightedId(item.id)}
        className={`${styles.pickerItem} ${isSelected ? styles.pickerItemSelected : ""}`}
        onMouseMove={() => {
          if (!isSelected && document.activeElement?.getAttribute("role") !== "option") {
            setHighlightedId(item.id);
          }
        }}
        onClick={() => {
          if (selected?.id === item.id) {
            onCommit(item);
          } else {
            setHighlightedId(item.id);
          }
        }}
        onDoubleClick={() => onCommit(item)}
      >
        <span className={styles.pickerItemCopy}>
          <strong>{item.label}</strong>
          <small title={item.subline}>{item.subline}</small>
        </span>
        <span className={styles.pickerItemMeta}>
          {item.isHostActive ? (
            <span className={styles.pickerRoleBadge} data-testid="picker-host-active-badge">
              {tx("picker.activeBadge")}
            </span>
          ) : null}
          <span
            className={styles.pickerRoleBadge}
            data-roles-found={rolesFound}
            title={rolesFound === 0 ? tx("picker.previewUnavailable") : undefined}
          >
            {rolesFound}/14
          </span>
          {palette && rolesFound > 0 ? (
            <span
              className={styles.pickerMiniSwatch}
              style={{ "--picker-swatch-bg": palette.bg } as CSSProperties}
              aria-hidden="true"
            >
              {[palette.keyword, palette.function, palette.string, palette.error].map(
                (color, index) => (
                  <span
                    key={`${item.id}-sw-${index}`}
                    className={styles.pickerMiniDot}
                    style={{ "--swatch-color": color } as CSSProperties}
                  />
                ),
              )}
            </span>
          ) : (
            <span className={styles.pickerSwatchUnavailable} aria-hidden="true">
              —
            </span>
          )}
          <span
            className={styles.pickerCheckSlot}
            title={item.isEditingSource ? tx("picker.editingBadge") : undefined}
            aria-hidden="true"
          >
            {item.isEditingSource ? (
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
                <path
                  d="M3.5 8.5 6.5 11.5 12.5 4.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : null}
          </span>
        </span>
      </Button>
    );
  };

  const previewCardStyle = palette
    ? ({
        "--pv-bg": palette.bg,
        "--pv-fg": palette.fg,
        "--pv-kw": palette.keyword,
        "--pv-fn": palette.function,
        "--pv-str": palette.string,
        "--pv-num": palette.number,
        "--pv-type": palette.type,
        "--pv-var": palette.variable,
        "--pv-op": palette.operator,
        "--pv-err": palette.error,
      } as CSSProperties)
    : undefined;

  const selectedPaletteStrip = palette
    ? [
        palette.keyword,
        palette.function,
        palette.string,
        palette.number,
        palette.comment,
        palette.type,
        palette.variable,
        palette.operator,
        palette.property,
        palette.error,
      ]
    : [];

  return (
    <>
      <div className={styles.pickerBackdrop} aria-hidden="true" onClick={onClose} />
      <div
        className={styles.pickerPanel}
        role="dialog"
        aria-label={tx("picker.baseLabel")}
        aria-modal="true"
        ref={pickerPanelRef}
        data-testid="ext-theme-picker"
      >
        <div className={styles.pickerTopBar}>
          <div className={styles.pickerSearchWrap}>
            <svg
              width="15"
              height="15"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
              className={styles.pickerSearchIcon}
            >
              <circle cx="7.25" cy="7.25" r="4.75" stroke="currentColor" strokeWidth="1.4" />
              <path
                d="M10.75 10.75 13.75 13.75"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
            <TextField
              label={searchingSamples ? translate(locale, "instant.searchLabel") : installedSearch}
              labelClassName={styles.srOnly}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={Boolean(selected)}
              aria-controls={selected ? listId : undefined}
              aria-activedescendant={
                selected ? `${listId}-${encodeURIComponent(selected.id)}` : undefined
              }
              value={query}
              placeholder={
                searchingSamples
                  ? translate(locale, "studio.sourcesSearchPlaceholder")
                  : installedSearch
              }
              onChange={(event) => setQuery(event.target.value)}
              className={styles.pickerSearchField}
              inputClassName={styles.pickerSearchInput}
            />
          </div>

          <div className={styles.pickerSeg} role="tablist" aria-label={tx("picker.themeSource")}>
            <Button
              variant="ghost"
              size="sm"
              role="tab"
              tabIndex={tab === "installed" ? 0 : -1}
              aria-selected={tab === "installed"}
              className={`${styles.pickerSegBtn} ${
                tab === "installed" ? styles.pickerSegBtnActive : ""
              }`}
              onClick={() => {
                setTab("installed");
                setHighlightedId(null);
                onRequestThemes();
              }}
            >
              <span>{tx("picker.installedShort")}</span>
              {status === "ready" || themes.length > 0 ? (
                <span className={styles.pickerTabCount}>{themes.length}</span>
              ) : null}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              role="tab"
              tabIndex={tab === "samples" ? 0 : -1}
              aria-selected={tab === "samples"}
              className={`${styles.pickerSegBtn} ${
                tab === "samples" ? styles.pickerSegBtnActive : ""
              }`}
              onClick={() => {
                setTab("samples");
                setHighlightedId(null);
              }}
            >
              {tx("picker.samplesShort")}
            </Button>
          </div>
        </div>

        <div className={styles.pickerSplit}>
          <div
            id={listId}
            className={styles.pickerLeftPane}
            role={ordered.length ? "listbox" : undefined}
            aria-label={
              ordered.length
                ? tab === "installed"
                  ? tx("picker.installedTab", {
                      count: themes.length,
                    })
                  : tx("picker.samplesTab")
                : undefined
            }
          >
            {ordered.length === 0 ? (
              tab === "installed" && status === "loading" ? (
                <p role="status" className={styles.pickerEmpty}>
                  {tx("picker.loadingInstalled")}
                </p>
              ) : tab === "installed" && status === "error" && themes.length === 0 ? (
                <div className={styles.pickerEmpty}>
                  <p role="status">{tx("picker.failedInstalled")}</p>
                  <Button variant="ghost" size="sm" onClick={onRequestThemes}>
                    {tx("action.retry")}
                  </Button>
                </div>
              ) : (
                <p className={styles.pickerEmpty}>
                  {tx(tab === "installed" ? "picker.emptyInstalled" : "picker.emptySamples")}
                </p>
              )
            ) : (
              <>
                {dark.length > 0 ? (
                  <div className={styles.pickerGroup}>
                    <span className={styles.pickerGroupLabel}>{darkLabel}</span>
                    {dark.map(renderPickerRow)}
                  </div>
                ) : null}
                {light.length > 0 ? (
                  <div className={styles.pickerGroup}>
                    <span className={styles.pickerGroupLabel}>{lightLabel}</span>
                    {light.map(renderPickerRow)}
                  </div>
                ) : null}
              </>
            )}
          </div>

          <div className={pv.pickerRightPane}>
            {selected ? (
              <>
                <div className={pv.pickerPreviewHead}>
                  <strong>{selected.label}</strong>
                  <span className={pv.pickerPreviewKicker}>{tx("picker.previewLabel")}</span>
                </div>

                {!palette?.rolesFound ? (
                  <p className={styles.pickerEmpty}>{tx("picker.previewUnavailable")}</p>
                ) : (
                  <>
                    <div className={pv.pickerCodeCard} style={previewCardStyle}>
                      <pre className={pv.pickerCodePre}>
                        <code>
                          <span className={pv.pvKw}>const</span>{" "}
                          <span className={pv.pvVar}>WINDOW_MS</span>{" "}
                          <span className={pv.pvOp}>=</span>{" "}
                          <span className={pv.pvNum}>60_000</span>;{"\n"}
                          <span className={pv.pvKw}>const</span>{" "}
                          <span className={pv.pvVar}>MAX_REQUESTS</span>{" "}
                          <span className={pv.pvOp}>=</span> <span className={pv.pvNum}>120</span>;
                          {"\n"}
                          <span className={pv.pvKw}>const</span>{" "}
                          <span className={pv.pvVar}>buckets</span>{" "}
                          <span className={pv.pvOp}>=</span> <span className={pv.pvKw}>new</span>{" "}
                          <span className={pv.pvType}>Map</span>&lt;
                          <span className={pv.pvType}>string</span>,{" "}
                          <span className={pv.pvType}>number</span>[]&gt;();
                          {"\n\n"}
                          {"  "}
                          <span className={pv.pvKw}>if</span> (<span className={pv.pvOp}>!</span>
                          <span className={pv.pvVar}>clientKey</span>.
                          <span className={pv.pvFn}>trim</span>()) {"{\n"}
                          {"    "}
                          <span className={pv.pvKw}>throw new</span>{" "}
                          <span className={pv.pvErr}>RangeError</span>(
                          <span className={pv.pvStr}>&quot;clientKey must be non-empty&quot;</span>
                          );{"\n"}
                          {"  }"}
                        </code>
                      </pre>
                    </div>

                    <div className={pv.pickerPaletteStrip} aria-hidden="true">
                      {selectedPaletteStrip.map((color, index) => (
                        <span
                          key={`strip-${index}`}
                          className={pv.pickerPaletteCell}
                          style={{ "--swatch-color": color } as CSSProperties}
                        />
                      ))}
                    </div>
                  </>
                )}

                <dl className={pv.pickerMetaList}>
                  <div className={pv.pickerMetaRow}>
                    <dt>{tx("picker.metaExtension")}</dt>
                    <dd>{selected.extensionDisplay}</dd>
                  </div>
                  <div className={pv.pickerMetaRow}>
                    <dt>{tx("picker.metaKind")}</dt>
                    <dd>{selected.kind === "light" ? lightLabel : darkLabel}</dd>
                  </div>
                  <div className={pv.pickerMetaRow}>
                    <dt>{tx("picker.metaRoles")}</dt>
                    <dd data-roles-found={palette?.rolesFound ?? 0}>
                      {palette?.rolesFound ?? 0} / 14
                    </dd>
                  </div>
                </dl>
              </>
            ) : null}
          </div>
        </div>

        <div className={styles.pickerFooter}>
          {stale ? (
            <span role="status" className={styles.pickerFooterNote}>
              {tx("picker.staleInstalled")}
            </span>
          ) : (
            <span className={styles.pickerFooterNote}>
              {searchingSamples ? tx("picker.samplesTab") : tx("picker.footerNote")}
            </span>
          )}
          <div className={styles.pickerFooterActions}>
            {stale ? (
              <Button variant="ghost" size="sm" onClick={onRequestThemes}>
                {tx("action.retry")}
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              className={styles.pickerGhostAction}
              onClick={onUseActive}
            >
              {tx("picker.useActiveTheme")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              className={styles.pickerUseAction}
              disabled={!selected}
              onClick={() => selected && onCommit(selected)}
            >
              <span>{tx("picker.useAsSource")}</span>
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
