import type { MessageKey } from "@/shared/model/i18n";

/** What activating a role swatch does. Pointer and keyboard share this decision. */
export type ChipActivation = "select" | "toggleLock";

export type ChipContext = {
  /** True when the composer exposes role selection (`onSelectRole` is wired). */
  selectable: boolean;
  /** True when this swatch is the currently selected role. */
  isActive: boolean;
  /** True when this swatch's color is locked. */
  locked: boolean;
};

type ChipModifiers = { shiftKey: boolean; altKey: boolean };

/**
 * Single source of truth for swatch activation.
 * - Selectable composer: an inactive swatch is selected; the active swatch toggles its lock.
 * - Shift/Alt toggles the lock directly without moving the selection.
 * - Standalone composer (no role selection): every activation toggles the lock.
 */
export const resolveChipActivation = (
  { selectable, isActive }: Pick<ChipContext, "selectable" | "isActive">,
  forceToggleLock: boolean,
): ChipActivation => (forceToggleLock || !selectable || isActive ? "toggleLock" : "select");

/** Shift or Alt requests a direct lock toggle, for both clicks and key presses. */
export const isForceToggleLock = ({ shiftKey, altKey }: ChipModifiers): boolean =>
  shiftKey || altKey;

/** Enter and Space activate a `role="button"` swatch, mirroring native buttons. */
export const isChipActivationKey = (key: string): boolean => key === "Enter" || key === " ";

/** The action a plain activation performs, as shown in the tooltip and accessible name. */
export const chipActionKey = (context: ChipContext): MessageKey => {
  if (resolveChipActivation(context, false) === "select") {
    return context.locked ? "composer.actionSelectLocked" : "composer.actionSelect";
  }
  return context.locked ? "composer.actionUnlock" : "composer.actionLock";
};

/** ARIA state kept separate: `aria-current` marks the selected role, `aria-pressed` only the lock. */
export const chipAriaState = ({ selectable, isActive, locked }: ChipContext) => ({
  "aria-current": selectable && isActive ? ("true" as const) : undefined,
  "aria-pressed": locked,
});
