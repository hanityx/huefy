import dockStyles from "./BuilderStudioDock.module.css";
import styles from "./BuilderSourcesSheet.module.css";
import { famousThemes, filterFamousThemes } from "@/shared/model/famousThemes";
import { previewPresets, resolvePreviewPresetId } from "@/shared/model/preview";
import { Button, FileField, SelectField, TextAreaField, TextField } from "@/shared/ui";
import type { BuilderPanelProps } from "./BuilderPanel.types";
import type { BuilderSources } from "./useBuilderSources";

type Props = Pick<BuilderPanelProps, "t" | "samples"> & { sources: BuilderSources };

export function BuilderSourcesSheet({ t, sources, samples }: Props) {
  return (
    <div className={styles["dock-theme-panel"]}>
      <SampleThemes t={t} sources={sources} />
      <ThemeImport t={t} sources={sources} />
      <section className={styles["dock-panel-section"]}>
        <SavedPins t={t} sources={sources} />
        <CodeSamples t={t} samples={samples} />
      </section>
    </div>
  );
}

function SampleThemes({ t, sources }: Omit<Props, "samples">) {
  const { query, setQuery, appearance, setAppearance, toItem } = sources;
  const items = filterFamousThemes(famousThemes, query, appearance).map(toItem);
  const isFiltered = query.trim().length > 0 || appearance !== "all";
  const total = famousThemes.length;
  return (
    <section className={styles["dock-panel-section"]}>
      <div className={styles["dock-sources-head"]}>
        <div className={dockStyles["dock-panel-kicker"]}>
          {`${t("reference.popularThemes")} · ${isFiltered ? `${items.length} / ${total}` : total}`}
        </div>
        <div
          className={styles["dock-sources-filter"]}
          role="group"
          aria-label={t("composer.appearance")}
        >
          {(
            [
              ["all", t("studio.sourcesFilterAll")],
              ["dark", t("composer.appearanceDark")],
              ["light", t("composer.appearanceLight")],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              variant="ghost"
              size="sm"
              className={`${styles["dock-sources-filter-btn"]} ${
                appearance === value ? styles["dock-sources-filter-btn-active"] : ""
              }`}
              aria-pressed={appearance === value}
              onClick={() => setAppearance(value)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      <div className={styles["dock-theme-search"]}>
        <TextField
          type="search"
          label={t("instant.searchLabel")}
          hideLabel
          aria-label={t("instant.searchLabel")}
          placeholder={t("studio.sourcesSearchPlaceholder")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className={styles["dock-theme-search-field"]}
          inputClassName={styles["dock-theme-search-input"]}
        />
      </div>
      <div className={styles["dock-theme-list"]}>
        {items.length === 0 ? (
          <p className={`${dockStyles["dock-panel-copy"]} ${styles["dock-theme-empty"]}`}>
            {t("instant.empty")}
          </p>
        ) : (
          items.map((item) => (
            <Button
              key={item.key}
              variant="ghost"
              size="sm"
              className={`${styles["dock-theme-item"]} ${
                item.active ? styles["dock-theme-item-active"] : ""
              }`}
              aria-current={item.active ? "true" : undefined}
              onClick={item.apply}
            >
              <span className={styles["dock-theme-item-copy"]}>
                <strong>{item.label}</strong>
                <small title={item.detail}>{item.detail}</small>
              </span>
              <span className={styles["dock-theme-swatches"]}>
                {item.swatches.map((color, index) => (
                  <span key={`${item.key}-${color}-${index}`} style={{ background: color }} />
                ))}
              </span>
            </Button>
          ))
        )}
      </div>
    </section>
  );
}

function ThemeImport({ t, sources: { themeImport } }: Omit<Props, "samples">) {
  return (
    <section className={styles["dock-panel-section"]}>
      <div className={dockStyles["dock-panel-kicker"]}>{t("studio.importHeading")}</div>
      <FileField
        label={t("studio.importFileLabel")}
        hideLabel
        accept=".json,.jsonc,application/json,application/jsonc"
        onChange={(event) => {
          void themeImport.importThemeFile(event.target.files?.[0] ?? null);
          event.currentTarget.value = "";
        }}
      />
      <TextAreaField
        label={t("studio.importPasteLabel")}
        hideLabel
        rows={3}
        placeholder={t("studio.importPlaceholder")}
        value={themeImport.jsonPaste}
        onChange={(event) => themeImport.updateJsonPaste(event.target.value)}
      />
      {themeImport.jsonImportError ? (
        <p className={dockStyles["dock-error-copy"]} role="alert">
          {t(themeImport.jsonImportError)}
        </p>
      ) : null}
      <Button
        variant="secondary"
        size="sm"
        className={styles["dock-import-apply"]}
        onClick={() => void themeImport.importPastedTheme("Imported Theme")}
        disabled={!themeImport.jsonPaste.trim()}
      >
        {t("studio.importApply")}
      </Button>
    </section>
  );
}

function SavedPins({ t, sources: { pins } }: Omit<Props, "samples">) {
  const count = pins.items.length;
  return (
    <div className={styles["dock-pins-section"]}>
      <div className={dockStyles["dock-panel-kicker"]}>
        {count > 0 ? `${t("browserExplorer.pins")} · ${count}` : t("browserExplorer.pins")}
      </div>
      {count === 0 ? (
        <p className={dockStyles["dock-panel-copy"]}>{t("browserExplorer.noPins")}</p>
      ) : (
        <div className={styles["dock-pin-list"]}>
          {pins.items.map((pin, index) => (
            <div
              key={`${pin.name}-${pin.meta.updatedAt}-${index}`}
              className={styles["dock-pin-row"]}
            >
              <Button
                variant="ghost"
                size="sm"
                className={styles["dock-pin-name"]}
                onClick={() => pins.applyPin(index)}
              >
                {pin.name}
              </Button>
              <div className={styles["dock-pin-actions"]}>
                <Button
                  variant="ghost"
                  size="sm"
                  className={styles["dock-pin-delete"]}
                  onClick={() => pins.removePin(index)}
                >
                  {t("action.deletePin")}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CodeSamples({ t, samples }: Omit<Props, "sources">) {
  return (
    <div className={styles["dock-samples-section"]}>
      <div className={dockStyles["dock-panel-kicker"]}>{t("browserExplorer.samples")}</div>
      <div className={styles["dock-samples-controls"]}>
        <SelectField
          label={t("browserExplorer.samples")}
          hideLabel
          className={styles["dock-select-row"]}
          aria-label={t("browserExplorer.samples")}
          value={samples.previewPresetId}
          onChange={(event) =>
            samples.switchPreviewPreset(resolvePreviewPresetId(event.target.value))
          }
        >
          {previewPresets.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.fileName}
            </option>
          ))}
        </SelectField>
        <Button
          variant="ghost"
          size="sm"
          className={`${styles["dock-secondary-action"]} ${styles["dock-samples-reset"]}`}
          onClick={samples.resetPreviewText}
        >
          {t("browserExplorer.resetSnippet")}
        </Button>
      </div>
    </div>
  );
}
