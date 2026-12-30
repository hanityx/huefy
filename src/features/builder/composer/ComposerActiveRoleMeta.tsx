import type { ReactNode } from "react";
import { Button, SelectField, TextField } from "@/shared/ui";
import type { RecipeRole } from "@/shared/domain/themeRecipe";
import type { MessageKey } from "@/shared/model/i18n";
import { composerClass, composerClasses } from "@/features/builder/composer/colorComposerStyles";
import type { ComposerRoleState } from "./composerDerivedState";
import type { ComposerWheelControl } from "./useComposerWheelControl";

export function ComposerLockIcon({ locked }: { locked: boolean }) {
  return locked ? (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <rect x="2.5" y="5.5" width="7" height="5" rx="1.2" fill="currentColor" />
      <path
        d="M4.2 5.5V4a1.8 1.8 0 0 1 3.6 0v1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  ) : (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <rect
        x="2.5"
        y="5.5"
        width="7"
        height="5"
        rx="1.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <path
        d="M4.2 5.5V4a1.8 1.8 0 0 1 3.4-.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ComposerCopyIcon({ copied }: { copied: boolean }) {
  return copied ? (
    <svg width="11" height="11" viewBox="0 0 12 12">
      <path
        d="M2.2 6.3 4.8 8.9 9.8 3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ) : (
    <svg width="11" height="11" viewBox="0 0 12 12">
      <rect
        x="4"
        y="4"
        width="6"
        height="6"
        rx="1.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <path
        d="M8 4V2.8A1.2 1.2 0 0 0 6.8 1.6H2.8A1.2 1.2 0 0 0 1.6 2.8v4A1.2 1.2 0 0 0 2.8 8H4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      />
    </svg>
  );
}

function ComposerMetaMetrics({
  originalHex,
  wheel,
  contrastLabel,
  wcagLevel,
  wcagPulse,
  t,
}: {
  originalHex?: string;
  wheel: Pick<ComposerWheelControl, "hueLabel" | "chromaReadout" | "lightnessReadout">;
  contrastLabel: string;
  wcagLevel: string;
  wcagPulse: boolean;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
}) {
  return (
    <>
      {originalHex ? (
        <small className={composerClass("composer-original")}>
          {t("studio.original")} {originalHex.toUpperCase()}
        </small>
      ) : (
        <div className={composerClass("composer-meta-oklch")} aria-hidden="true">
          <span>
            <small>H</small>
            <em>{wheel.hueLabel}°</em>
          </span>
          <span>
            <small>C</small>
            <em>{wheel.chromaReadout.toFixed(2)}</em>
          </span>
          <span>
            <small>L</small>
            <em>{wheel.lightnessReadout.toFixed(2)}</em>
          </span>
        </div>
      )}
      <span
        className={composerClass("composer-meta-wcag")}
        data-wcag={wcagLevel.toLowerCase()}
        data-wcag-ratio={contrastLabel}
      >
        <var data-wcag={wcagLevel.toLowerCase()}>{contrastLabel}:1</var>
        <b
          className={composerClasses(
            "composer-wcag-badge",
            wcagPulse && "composer-wcag-badge-pulse",
          )}
          data-wcag={wcagLevel.toLowerCase()}
          data-milestone-pulse={wcagPulse ? "true" : "false"}
        >
          {wcagLevel}
        </b>
      </span>
    </>
  );
}

type ComposerActiveRoleMetaProps = {
  variant: "default" | "extension";
  role: ComposerRoleState;
  wheel: Pick<ComposerWheelControl, "hueLabel" | "chromaReadout" | "lightnessReadout">;
  lockedColors: Partial<Record<RecipeRole, string>>;
  wcagPulse: boolean;
  isActiveHexCopied: boolean;
  hexDraft: string | null;
  lockButton: ReactNode;
  swatchDot: ReactNode;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
  onSelectRole?: (role: RecipeRole | null) => void;
  onHexDraftChange: (value: string | null) => void;
  onCommitActiveHex: (input: HTMLInputElement) => void;
  onCopyActiveHex: () => void;
};

export function ComposerActiveRoleMeta({
  variant,
  role,
  wheel,
  lockedColors,
  wcagPulse,
  isActiveHexCopied,
  hexDraft,
  lockButton,
  swatchDot,
  t,
  onSelectRole,
  onHexDraftChange,
  onCommitActiveHex,
  onCopyActiveHex,
}: ComposerActiveRoleMetaProps) {
  const {
    allRoles,
    allLocked,
    activeRoleKey,
    activeRoleLabel,
    activeRoleHex,
    activeRoleLocked,
    originalHex,
    scopeLabel,
    colorChips,
    contrastLabel,
    wcagLevel,
  } = role;

  return (
    <div className={composerClass("composer-meta")}>
      <div className={composerClass("composer-meta-head")}>
        {variant === "extension" && onSelectRole && (
          <SelectField
            className={composerClass("composer-role-picker")}
            label={t("composer.rolesHeading")}
            hideLabel
            value={allRoles ? "" : activeRoleKey}
            onChange={(event) => {
              const value = event.currentTarget.value;
              onSelectRole(colorChips.find(({ key }) => key === value)?.key ?? null);
            }}
          >
            <option value="" disabled={allLocked}>
              {t("composer.allRoles")}
            </option>
            {colorChips.map(({ key, label }) => (
              <option key={key} value={key}>
                {label}
                {lockedColors[key] ? t("composer.lockedSuffix") : ""}
              </option>
            ))}
          </SelectField>
        )}
        <span className={composerClass("composer-meta-kicker")}>
          {allRoles && `${scopeLabel} · `}
          {activeRoleLabel}
          {originalHex && ` · ${t("studio.edited")}`}
        </span>
        {lockButton}
      </div>
      <div className={composerClass("composer-hex-row")}>
        {swatchDot}
        <TextField
          hideLabel
          value={hexDraft ?? activeRoleHex}
          onChange={(event) => onHexDraftChange(event.currentTarget.value)}
          readOnly={activeRoleLocked}
          label={`HEX · ${activeRoleLabel}`}
          title={
            activeRoleLocked ? t("composer.wheelLocked", { role: activeRoleLabel }) : undefined
          }
          spellCheck={false}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={(event) => onCommitActiveHex(event.currentTarget)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            if (event.key === "Escape") onHexDraftChange(null);
            else onCommitActiveHex(event.currentTarget);
          }}
        />
        <Button
          variant="ghost"
          size="sm"
          className={composerClasses(
            "composer-meta-hex",
            isActiveHexCopied && "composer-meta-hex-copied",
          )}
          data-copied={isActiveHexCopied ? "true" : "false"}
          data-hex={activeRoleHex}
          aria-label={t("composer.copyHex", { role: activeRoleLabel, hex: activeRoleHex })}
          title={
            isActiveHexCopied
              ? t("composer.hexCopied", { hex: activeRoleHex })
              : t("composer.copyHex", { role: activeRoleLabel, hex: activeRoleHex })
          }
          onClick={onCopyActiveHex}
        >
          <span className={composerClass("composer-meta-copy-icon")} aria-hidden="true">
            <ComposerCopyIcon copied={isActiveHexCopied} />
          </span>
        </Button>
      </div>
      <ComposerMetaMetrics
        originalHex={originalHex}
        wheel={wheel}
        contrastLabel={contrastLabel}
        wcagLevel={wcagLevel}
        wcagPulse={wcagPulse}
        t={t}
      />
    </div>
  );
}
