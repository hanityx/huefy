import { useId, useLayoutEffect, useState } from "react";
import { Button, FileField, TextField } from "@/shared/ui";
import { getPortableSourceMeta } from "@/features/builder/builderThemeImport";
import {
  usePortableSourceReconnect,
  type PortableSourceReconnect,
} from "./usePortableSourceReconnect";
import type { MessageKey, MessageParams } from "@/shared/model/i18n";
import type { PortableSourceRole } from "@/shared/model/models";
import type { PortableSourceEditor } from "./BuilderPanel.types";
import styles from "./PortableSourceControls.module.css";

const roles = ["background", "selection", "comment"] as const;
const roleKeys = {
  background: "quick.background",
  selection: "uiBase.selection",
  comment: "token.comment",
} as const satisfies Record<PortableSourceRole, MessageKey>;

function RoleInput({
  label,
  value,
  disabled,
  commit,
  invalidMessage,
}: {
  invalidMessage: string;
  label: string;
  value: string;
  disabled: boolean;
  commit: (next: string) => boolean;
}) {
  const [entry, setEntry] = useState<{ previous: string; text: string; invalid?: boolean } | null>(
    null,
  );
  // Only keep an uncommitted edit. Returning to an earlier RGB via Undo must
  // not resurrect the old draft and commit it a second time on blur.
  if (entry && entry.previous !== value) setEntry(null);
  const draft = entry?.text ?? value;
  const save = () =>
    setEntry(commit(draft) ? null : { previous: value, text: draft, invalid: true });
  return (
    <>
      <TextField
        label={label}
        aria-label={label}
        value={draft}
        disabled={disabled}
        aria-invalid={entry?.invalid}
        inputMode="text"
        spellCheck={false}
        onChange={(event) => setEntry({ previous: value, text: event.target.value })}
        onBlur={() => {
          if (!disabled && draft !== value) save();
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          event.stopPropagation();
          save();
        }}
      />
      {entry?.invalid && draft !== value ? <small role="alert">{invalidMessage}</small> : null}
    </>
  );
}

export function PortableSourceControls({
  source,
  onDownloadEditedPalette,
  reconnect,
  canUndo,
  onRestoreOriginalEdits,
  t: tx,
}: {
  source: PortableSourceEditor;
  reconnect?: PortableSourceReconnect;
  t: (key: MessageKey, params?: MessageParams) => string;
  onDownloadEditedPalette?: () => void;
  canUndo?: boolean;
  onRestoreOriginalEdits?: () => boolean | void;
}) {
  if (!source.active) return null;
  const meta = getPortableSourceMeta(source);
  const effectiveCanUndo = canUndo ?? meta?.canUndoDivergence ?? true;
  const restoreOriginal = onRestoreOriginalEdits ?? meta?.restoreOriginalEdits;
  const downloadEditedPalette = source.baselineUnavailable ? onDownloadEditedPalette : undefined;
  const showReconnectControl = source.resumeUnavailable && !source.baselineUnavailable;
  const title = tx("studio.portable.title");

  return (
    <section className={styles.section} aria-label={title}>
      <strong>
        {title}
        {source.sourceName ? " · " + source.sourceName : ""}
      </strong>
      <p>{tx("studio.portable.intro")}</p>
      {source.resumeUnavailable ? (
        <p role="status">
          {source.baselineUnavailable
            ? tx(
                downloadEditedPalette
                  ? "studio.portableBaselineUnavailableWithDownload"
                  : "studio.portableBaselineUnavailable",
              )
            : tx("studio.portable.resume")}
        </p>
      ) : null}
      {showReconnectControl &&
        (reconnect ? (
          <ReconnectForm reconnect={reconnect} source={source} t={tx} />
        ) : (
          <StandaloneReconnectForm source={source} t={tx} />
        ))}
      {downloadEditedPalette ? (
        <Button variant="secondary" size="sm" type="button" onClick={downloadEditedPalette}>
          {tx("studio.portableDownloadEditedPalette")}
        </Button>
      ) : null}
      {source.storageIssue ? <p role="status">{tx("studio.portable.storage")}</p> : null}
      {source.diverged ? (
        <>
          <p role="status">
            {tx(effectiveCanUndo ? "studio.portable.diverged" : "studio.portableDivergedNoUndo")}
          </p>
          {!effectiveCanUndo && restoreOriginal ? (
            <Button
              variant="secondary"
              size="sm"
              type="button"
              onClick={() => {
                restoreOriginal();
              }}
            >
              {tx("studio.portableRestoreOriginalEdits")}
            </Button>
          ) : null}
        </>
      ) : null}
      {source.editable
        ? roles.map((role) => {
            const ability = source.editable![role];
            const label = tx(roleKeys[role]);
            if ("reason" in ability)
              return (
                <p key={role} role="status">
                  {label}:{" "}
                  {ability.reason === "compound"
                    ? tx("studio.portable.mixed")
                    : tx("studio.portable.missing")}
                </p>
              );
            const rgb = source.edits[role] ?? ability.rgb;
            return (
              <div key={role} className={styles.role}>
                <RoleInput
                  invalidMessage={tx("studio.portable.invalid")}
                  label={tx("studio.portable.rgb", { role: label })}
                  value={rgb}
                  disabled={source.diverged}
                  commit={(next) => source.editOriginal(role, next)}
                />
                <small>
                  {ability.multiple
                    ? tx("studio.portable.opacity")
                    : tx("studio.portable.alpha", { alpha: ability.alpha.toUpperCase() || "FF" })}
                </small>
              </div>
            );
          })
        : null}
      <Button
        variant="secondary"
        size="sm"
        type="button"
        disabled={source.resumeUnavailable || source.diverged}
        onClick={() => source.downloadOriginal()}
      >
        {tx("studio.portable.download")}
      </Button>
      <small>{tx("studio.portable.note")}</small>
    </section>
  );
}

type ReconnectFormProps = {
  source: PortableSourceEditor;
  t: (key: MessageKey, params?: MessageParams) => string;
};

function StandaloneReconnectForm(props: ReconnectFormProps) {
  const reconnect = usePortableSourceReconnect(props.source);
  return <ReconnectForm {...props} reconnect={reconnect} />;
}

function ReconnectForm({
  reconnect,
  source,
  t,
}: ReconnectFormProps & { reconnect: PortableSourceReconnect }) {
  const { feedback, selectFile, dismiss, importAsNew, abandon } = reconnect;
  const owner = useId();
  useLayoutEffect(() => () => abandon(owner), [abandon, owner]);
  return (
    <>
      <FileField
        label={t("studio.portableReconnectLabel")}
        accept=".json,.jsonc,application/json,application/jsonc"
        onChange={(event) => {
          void selectFile(event.currentTarget.files?.[0] ?? null, owner);
          event.currentTarget.value = "";
        }}
      />
      {feedback &&
        ("error" in feedback ? (
          <p role="alert">{t(feedback.error)}</p>
        ) : (
          <div role="alert">
            <p>
              {t("studio.portableReconnectMismatch", {
                name: source.sourceName ?? t("studio.portable.title"),
              })}
            </p>
            <div>
              <Button variant="secondary" size="sm" type="button" onClick={importAsNew}>
                {t("studio.portableImportAsNew")}
              </Button>
              <Button variant="ghost" size="sm" type="button" onClick={dismiss}>
                {t("studio.portableKeepDraft")}
              </Button>
            </div>
          </div>
        ))}
    </>
  );
}
