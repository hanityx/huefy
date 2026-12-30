import type { ReactNode } from "react";
import { Button, SliderField } from "@/shared/ui";
import type { RecipeRole } from "@/shared/domain/themeRecipe";
import type { MessageKey } from "@/shared/model/i18n";
import {
  chipActionKey,
  chipAriaState,
  isChipActivationKey,
  isForceToggleLock,
} from "@/features/builder/composer/colorComposerChips";
import { composerClass, composerClasses } from "@/features/builder/composer/colorComposerStyles";
import type { useComposerPalette } from "@/features/builder/composer/useComposerPalette";
import type { ComposerRoleState } from "./composerDerivedState";
import type { ComposerWheelControl } from "./useComposerWheelControl";

type DeckItem = ReturnType<typeof useComposerPalette>["deck"][number];
type Translator = (key: MessageKey, params?: Record<string, string | number>) => string;
type SwatchRenderer = (color: string, key?: string) => ReactNode;

type ComposerCandidateDeckProps = {
  deck: readonly DeckItem[];
  role: Pick<ComposerRoleState, "displayDeckIndex" | "candidateCaption" | "allLocked">;
  t: Translator;
  renderSwatch: SwatchRenderer;
  onShuffle: () => void;
  onSelectCandidate: (item: DeckItem) => void;
};

export function ComposerCandidateDeck({
  deck,
  role: { displayDeckIndex, candidateCaption, allLocked },
  t,
  renderSwatch,
  onShuffle,
  onSelectCandidate,
}: ComposerCandidateDeckProps) {
  return (
    <div className={composerClass("composer-seed-deck")}>
      <div className={composerClass("composer-seed-deck-head")}>
        <span>{t("composer.candidates")}</span>
        <Button
          variant="ghost"
          size="sm"
          className={composerClass("composer-seed-surprise")}
          disabled={allLocked}
          onClick={onShuffle}
          aria-label={t("composer.generateCandidates")}
          title={`${t("composer.shuffle")} (Space)`}
        >
          <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden>
            <path
              d="M2 2h2.5L10 10M10 2H7.5M10 2v2.5M2 10h2.5L10 2"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </svg>
          {t("composer.shuffle")}
        </Button>
      </div>
      <div className={composerClass("composer-seed-row")}>
        {deck.map((item, index) => (
          <Button
            key={item.seed}
            variant="ghost"
            size="sm"
            className={composerClasses(
              "composer-seed",
              index === displayDeckIndex && "composer-seed-active",
            )}
            onClick={() => onSelectCandidate(item)}
            disabled={allLocked}
            title={t("composer.optionTitle", { index: index + 1 })}
            aria-label={t("composer.applyOption", { index: index + 1 })}
          >
            <span className={composerClass("composer-seed-swatches")}>
              {[
                item.palette.keyword,
                item.palette.string,
                item.palette.function,
                item.palette.foreground,
              ].map((color, swatchIndex) => renderSwatch(color, `${item.seed}-${swatchIndex}`))}
            </span>
          </Button>
        ))}
      </div>
      {candidateCaption ? (
        <span className={composerClass("composer-seed-caption")}>{candidateCaption}</span>
      ) : null}
    </div>
  );
}

type ComposerTuneSlidersProps = {
  role: Pick<ComposerRoleState, "activeRoleLabel" | "activeRoleLocked">;
  wheel: Pick<
    ComposerWheelControl,
    | "lightnessValue"
    | "chromaValue"
    | "chromaMaxValue"
    | "startSliderDrag"
    | "stepLightness"
    | "stepChroma"
    | "commitRangePreview"
    | "clearEditingRange"
  >;
  t: Translator;
};

export function ComposerTuneSliders({
  role: { activeRoleLabel, activeRoleLocked },
  wheel,
  t,
}: ComposerTuneSlidersProps) {
  const lockedTitle = activeRoleLocked
    ? t("composer.wheelLocked", { role: activeRoleLabel })
    : undefined;

  return (
    <div className={composerClass("composer-tune")} onBlur={wheel.clearEditingRange}>
      <SliderField
        label={t("composer.lightness")}
        displayValue={wheel.lightnessValue.toFixed(2)}
        className={composerClass("composer-tune-row")}
        aria-label={t("composer.lightness")}
        title={lockedTitle}
        min={0}
        max={1}
        step={0.01}
        value={wheel.lightnessValue}
        onPointerDown={() => wheel.startSliderDrag("lightness")}
        disabled={activeRoleLocked}
        onValueChange={wheel.stepLightness}
        onCommit={wheel.commitRangePreview}
      />
      <SliderField
        label={t("composer.chroma")}
        displayValue={`${wheel.chromaValue.toFixed(3)} / ${wheel.chromaMaxValue.toFixed(3)}`}
        className={composerClass("composer-tune-row")}
        aria-label={t("composer.chroma")}
        title={lockedTitle}
        min={0}
        max={wheel.chromaMaxValue}
        step={0.001}
        value={wheel.chromaValue}
        onPointerDown={() => wheel.startSliderDrag("chroma")}
        disabled={activeRoleLocked || wheel.chromaMaxValue === 0}
        onValueChange={wheel.stepChroma}
        onCommit={wheel.commitRangePreview}
      />
    </div>
  );
}

type ComposerRoleChipsProps = {
  role: Pick<ComposerRoleState, "colorChips" | "allRoles" | "allLocked" | "rolesCaption">;
  lockedColors: Partial<Record<RecipeRole, string>>;
  selectedRole: RecipeRole | null;
  t: Translator;
  renderSwatch: SwatchRenderer;
  onSelectRole?: (role: RecipeRole | null) => void;
  onActivateChip: (role: RecipeRole, forceToggleLock: boolean) => void;
};

export function ComposerRoleChips({
  role: { colorChips, allRoles, allLocked, rolesCaption },
  lockedColors,
  selectedRole,
  t,
  renderSwatch,
  onSelectRole,
  onActivateChip,
}: ComposerRoleChipsProps) {
  return (
    <div className={composerClass("composer-roles-group")}>
      <div className={composerClass("composer-roles-head")}>
        <span>{t("composer.rolesHeading")}</span>
        {onSelectRole && (
          <Button
            variant="ghost"
            size="sm"
            className={composerClass("composer-all-roles")}
            aria-pressed={allRoles}
            disabled={allLocked}
            onClick={() => onSelectRole(null)}
          >
            {t("composer.allRoles")}
          </Button>
        )}
      </div>
      <div className={composerClass("composer-tokens")}>
        {colorChips.map((chip) => {
          const hex = chip.color.toString().toUpperCase();
          const roleKey = chip.key;
          const locked = Boolean(lockedColors[roleKey]);
          const isActiveRole = roleKey === selectedRole;
          const chipContext = {
            selectable: Boolean(onSelectRole),
            isActive: isActiveRole,
            locked,
          };
          const action = t(chipActionKey(chipContext));
          return (
            <span
              key={chip.key}
              role="button"
              tabIndex={0}
              {...chipAriaState(chipContext)}
              data-active={isActiveRole || undefined}
              data-locked={locked || undefined}
              title={t("composer.chipTitle", { label: chip.label, hex, action })}
              aria-label={t("composer.chipAria", { label: chip.label, hex, action })}
              onClick={(event) => onActivateChip(roleKey, isForceToggleLock(event))}
              onKeyDown={(event) => {
                if (!isChipActivationKey(event.key)) return;
                event.preventDefault();
                if (event.repeat) return;
                onActivateChip(roleKey, isForceToggleLock(event));
              }}
            >
              {renderSwatch(chip.color)}
              <b>
                {chip.label}
                {locked ? t("composer.lockedSuffix") : ""}
              </b>
            </span>
          );
        })}
      </div>
      <span className={composerClass("composer-roles-caption")}>{rolesCaption}</span>
    </div>
  );
}
