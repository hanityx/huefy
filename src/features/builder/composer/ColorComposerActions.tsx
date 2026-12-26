import { type MessageKey } from "@/shared/model/i18n";
import { Button } from "@/shared/ui";
import { composerClass } from "@/features/builder/composer/colorComposerStyles";

type ColorComposerActionsProps = {
  show: boolean;
  validationIntentSubmitted: boolean;
  vscodeHref: string;
  vscodeLabel: string;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
  onShareRecipe: () => void;
  onCopyPalette: () => void;
  onMarkUsable: () => void;
  onPublish?: () => void;
};

export function ColorComposerActions({
  show,
  validationIntentSubmitted,
  vscodeHref,
  vscodeLabel,
  t,
  onShareRecipe,
  onCopyPalette,
  onMarkUsable,
  onPublish,
}: ColorComposerActionsProps) {
  if (!show) return null;

  return (
    <div className={composerClass("composer-showcase-actions")}>
      <Button size="sm" variant="secondary" onClick={onShareRecipe}>
        {t("composer.shareRecipe")}
      </Button>
      <Button size="sm" variant="secondary" href={vscodeHref}>
        {vscodeLabel}
      </Button>
      <Button size="sm" variant="secondary" onClick={onCopyPalette}>
        {t("composer.copyPalette")}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        aria-pressed={validationIntentSubmitted}
        onClick={onMarkUsable}
      >
        {t("composer.markUsable")}
      </Button>
      {onPublish && (
        <Button size="sm" variant="primary" onClick={onPublish}>
          {t("composer.publishToFeed")}
        </Button>
      )}
    </div>
  );
}
