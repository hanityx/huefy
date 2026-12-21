import { Button } from "@/shared/ui";
import type { MessageKey } from "@/shared/model/i18n";

type HistoryButtonsProps = {
  t: (key: MessageKey) => string;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  className: string;
};

export function HistoryButtons({
  t,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  className,
}: HistoryButtonsProps) {
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className={className}
        disabled={!canUndo}
        onClick={onUndo}
        aria-label={t("action.undo")}
        title={t("action.undo")}
      >
        <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
          <path
            d="M4.5 4.2 2 6.7l2.5 2.5M2.4 6.7h6.1a3.2 3.2 0 1 1 0 6.4H6.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className={className}
        disabled={!canRedo}
        onClick={onRedo}
        aria-label={t("action.redo")}
        title={t("action.redo")}
      >
        <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
          <path
            d="M9.5 4.2 12 6.7 9.5 9.2M11.6 6.7H5.5a3.2 3.2 0 1 0 0 6.4h2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </Button>
    </>
  );
}
