import type { ReactNode } from "react";
import { Button } from "@/shared/ui";
import type { MessageKey } from "@/shared/model/i18n";
import type { ThemeAppearance } from "@/shared/model/models";
import { composerClass } from "@/features/builder/composer/colorComposerStyles";

type ComposerHeaderProps = {
  title: ReactNode;
  subtitle?: string;
  appearance: ThemeAppearance;
  backgroundLocked: boolean;
  variant: "default" | "extension";
  hasDiscardTarget: boolean;
  floatingControlsOpen: boolean;
  toggleButtonLabel: string;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
  onApplyAppearance: (appearance: ThemeAppearance) => void;
  onDiscard: () => void;
  onToggleFullControls: () => void;
};

export function ComposerHeader({
  title,
  subtitle,
  appearance,
  backgroundLocked,
  variant,
  hasDiscardTarget,
  floatingControlsOpen,
  toggleButtonLabel,
  t,
  onApplyAppearance,
  onDiscard,
  onToggleFullControls,
}: ComposerHeaderProps) {
  return (
    <div className={composerClass("color-composer-head")}>
      <div className={composerClass("color-composer-title")}>
        {title}
        {subtitle ? (
          <small className={composerClass("color-composer-subtitle")}>{subtitle}</small>
        ) : null}
      </div>
      <div
        className={composerClass("composer-appearance")}
        role="group"
        aria-label={t("composer.appearance")}
      >
        {(["dark", "light"] as const).map((item) => (
          <Button
            key={item}
            variant="ghost"
            size="sm"
            data-active={appearance === item || undefined}
            aria-pressed={appearance === item}
            disabled={backgroundLocked && appearance !== item}
            title={
              backgroundLocked
                ? t("composer.lockToast", { role: t("quick.background") })
                : undefined
            }
            onClick={() => onApplyAppearance(item)}
          >
            {item === "dark" ? t("composer.appearanceDark") : t("composer.appearanceLight")}
          </Button>
        ))}
      </div>
      {variant !== "extension" && (
        <Button
          variant="ghost"
          size="sm"
          className={composerClass("color-composer-reset")}
          data-empty={!hasDiscardTarget || undefined}
          disabled={!hasDiscardTarget}
          aria-hidden={!hasDiscardTarget || undefined}
          tabIndex={hasDiscardTarget ? 0 : -1}
          onClick={onDiscard}
          aria-label={t("composer.discardChanges")}
          title={t("composer.discardTitle")}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
            <path
              d="M3 6.5a3.5 3.5 0 1 0 1-2.5M3 2v2.5h2.5"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </svg>
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        className={composerClass("color-composer-toggle")}
        onClick={onToggleFullControls}
        aria-expanded={floatingControlsOpen}
        aria-label={toggleButtonLabel}
        title={toggleButtonLabel}
      >
        {floatingControlsOpen ? (
          <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden>
            <rect
              x="1.75"
              y="2.25"
              width="10.5"
              height="9.5"
              rx="1.75"
              stroke="currentColor"
              strokeWidth="1.35"
              fill="none"
            />
            <rect x="3.5" y="8.25" width="7" height="1.75" rx="0.6" fill="currentColor" />
          </svg>
        ) : (
          <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden>
            <path
              d="M2 6V2h4M12 8v4H8"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </svg>
        )}
      </Button>
    </div>
  );
}
