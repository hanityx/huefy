/**
 * Viewport placement for the portaled VS Code font menu.
 *
 * The menu renders in a body-level fixed layer so the editor shell's `overflow: hidden`
 * and the tab bar's stacking context can never put it underneath the floating dock rail.
 * Its height is capped to the space that is actually visible below the trigger (and stays
 * above the bottom floating dock rail whenever comfortable room exists above it), so the
 * footer action (Restore original) always stays inside the viewport and clickable.
 */

export const FONT_MENU_WIDTH = 248;
export const FONT_MENU_GAP = 6;
export const FONT_MENU_VIEWPORT_MARGIN = 8;
/** Below this much room under the trigger, open upward when there is more room above. */
export const FONT_MENU_MIN_COMFORT_HEIGHT = 160;
/** Minimum height needed above a bottom dock rail to cap the menu cleanly above it. */
export const FONT_MENU_MIN_ABOVE_OBSTRUCTION_HEIGHT = 180;

export type FontMenuPlacement = {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
};

type TriggerRect = Pick<DOMRect, "top" | "bottom" | "right">;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max));

export const computeFontMenuPlacement = (
  trigger: TriggerRect,
  viewportWidth: number,
  viewportHeight: number,
  options?: { avoidBottomTop?: number | null },
): FontMenuPlacement => {
  const width = Math.max(
    0,
    Math.min(FONT_MENU_WIDTH, viewportWidth - FONT_MENU_VIEWPORT_MARGIN * 2),
  );
  // Right-align with the trigger, then keep the whole menu inside the viewport.
  const left = clamp(
    trigger.right - width,
    FONT_MENU_VIEWPORT_MARGIN,
    viewportWidth - FONT_MENU_VIEWPORT_MARGIN - width,
  );

  const spaceBelowViewport =
    viewportHeight - trigger.bottom - FONT_MENU_GAP - FONT_MENU_VIEWPORT_MARGIN;
  const spaceAbove = trigger.top - FONT_MENU_GAP - FONT_MENU_VIEWPORT_MARGIN;

  if (spaceBelowViewport < FONT_MENU_MIN_COMFORT_HEIGHT && spaceAbove > spaceBelowViewport) {
    return {
      left,
      width,
      bottom: viewportHeight - trigger.top + FONT_MENU_GAP,
      maxHeight: Math.max(0, Math.floor(spaceAbove)),
    };
  }

  let availableBelow = spaceBelowViewport;
  const avoidBottomTop = options?.avoidBottomTop;
  if (typeof avoidBottomTop === "number" && Number.isFinite(avoidBottomTop)) {
    const spaceAboveObstruction =
      avoidBottomTop - trigger.bottom - FONT_MENU_GAP - FONT_MENU_VIEWPORT_MARGIN;
    if (
      spaceAboveObstruction >= FONT_MENU_MIN_ABOVE_OBSTRUCTION_HEIGHT &&
      spaceAboveObstruction < availableBelow
    ) {
      availableBelow = spaceAboveObstruction;
    }
  }

  return {
    left,
    width,
    top: trigger.bottom + FONT_MENU_GAP,
    maxHeight: Math.max(0, Math.floor(availableBelow)),
  };
};
