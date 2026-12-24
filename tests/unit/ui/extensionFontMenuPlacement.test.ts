import { describe, expect, it } from "vitest";
import {
  FONT_MENU_GAP,
  FONT_MENU_VIEWPORT_MARGIN,
  FONT_MENU_WIDTH,
  computeFontMenuPlacement,
} from "../../../src/product/components/extensionFontMenuPlacement";

describe("ExtensionFontSwitcher menu placement and stacking", () => {
  it("caps the dropdown cleanly above the floating dock rail at 421x673", () => {
    const placement = computeFontMenuPlacement({ top: 120, bottom: 144, right: 400 }, 421, 673, {
      avoidBottomTop: 467,
    });

    expect(placement.width).toBe(FONT_MENU_WIDTH);
    expect(placement.left).toBe(400 - FONT_MENU_WIDTH);
    expect(placement.top).toBe(144 + FONT_MENU_GAP);
    expect(placement.bottom).toBeUndefined();
    expect(placement.top! + placement.maxHeight).toBeLessThanOrEqual(
      467 - FONT_MENU_VIEWPORT_MARGIN,
    );
    expect(placement.maxHeight).toBe(467 - 144 - FONT_MENU_GAP - FONT_MENU_VIEWPORT_MARGIN);
  });

  it("falls back to full viewport height below the trigger on very short panes while staying inside the viewport", () => {
    const placement = computeFontMenuPlacement({ top: 120, bottom: 144, right: 400 }, 421, 360, {
      avoidBottomTop: 186,
    });

    expect(placement.top).toBe(144 + FONT_MENU_GAP);
    expect(placement.bottom).toBeUndefined();
    expect(placement.maxHeight).toBe(360 - 144 - FONT_MENU_GAP - FONT_MENU_VIEWPORT_MARGIN);
    expect(placement.top! + placement.maxHeight).toBeLessThanOrEqual(
      360 - FONT_MENU_VIEWPORT_MARGIN,
    );
  });

  it("flips upward when space below the trigger is tighter than space above", () => {
    const placement = computeFontMenuPlacement({ top: 240, bottom: 264, right: 400 }, 421, 320);

    expect(placement.top).toBeUndefined();
    expect(placement.bottom).toBe(320 - 240 + FONT_MENU_GAP);
    expect(placement.maxHeight).toBe(240 - FONT_MENU_GAP - FONT_MENU_VIEWPORT_MARGIN);
  });

  it("clamps width and horizontal position inside narrow split panes", () => {
    const placement = computeFontMenuPlacement({ top: 100, bottom: 124, right: 200 }, 240, 600);

    expect(placement.width).toBe(240 - FONT_MENU_VIEWPORT_MARGIN * 2);
    expect(placement.left).toBe(FONT_MENU_VIEWPORT_MARGIN);
    expect(placement.left + placement.width).toBeLessThanOrEqual(240 - FONT_MENU_VIEWPORT_MARGIN);
  });
});
