import type { ReactNode } from "react";
import { Button } from "@/shared/ui";
import type { MessageKey } from "@/shared/model/i18n";
import { composerClass } from "@/features/builder/composer/colorComposerStyles";

type ComposerInlineControlsProps = {
  customActionsSlot?: ReactNode;
  dockPinsSlot?: ReactNode;
  showShowcaseActions: boolean;
  onPinCurrent?: () => void;
  pinDisabled: boolean;
  publishLabel?: string;
  onPublish?: () => void;
  vscodeDeeplinkHref: string;
  vscodeApplyLabel: string;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
};

export function ComposerInlineControls({
  customActionsSlot,
  dockPinsSlot,
  showShowcaseActions,
  onPinCurrent,
  pinDisabled,
  publishLabel,
  onPublish,
  vscodeDeeplinkHref,
  vscodeApplyLabel,
  t,
}: ComposerInlineControlsProps) {
  if (customActionsSlot) {
    return <div className={composerClass("composer-ext-actions")}>{customActionsSlot}</div>;
  }
  if (!showShowcaseActions) return null;
  return (
    <div className={composerClass("composer-inline-column")}>
      {dockPinsSlot}
      <div className={composerClass("composer-inline-actions")}>
        {onPinCurrent && (
          <Button
            variant="secondary"
            size="sm"
            className={composerClass("composer-inline-pin")}
            onClick={onPinCurrent}
            disabled={pinDisabled}
            aria-label={t("quick.pinCurrent")}
            title={pinDisabled ? t("toast.pinLimit") : t("quick.pinCurrent")}
          >
            <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
              <path
                d="M5 2.5h4l-.6 3.2L10 7.5v1H7.6v3.2L7 12.5l-.6-.8V8.5H4v-1l1.6-1.8L5 2.5Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
            </svg>
            {t("instant.pin")}
          </Button>
        )}
        {publishLabel && onPublish && (
          <Button
            variant="secondary"
            size="sm"
            className={composerClass("composer-inline-publish")}
            onClick={onPublish}
            aria-label={publishLabel}
          >
            {t("composer.publishToFeed")}
          </Button>
        )}
        <a href={vscodeDeeplinkHref} className={composerClass("composer-inline-vscode")}>
          <span>{vscodeApplyLabel}</span>
        </a>
      </div>
    </div>
  );
}
