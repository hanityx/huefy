import { describe, expect, it, vi } from "vitest";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";
import {
  attachMonacoFontRemeasure,
  createMonacoLivePreviewController,
  createMonacoTelemetry,
  getOrCreateMonacoTelemetry,
  type MonacoFontSetLike,
} from "../../../src/features/editor/monacoLivePreview";

const setup = () => {
  const initialTheme = cloneTheme(defaultTheme);
  const paintTheme = vi.fn();
  const telemetry = createMonacoTelemetry();
  const controller = createMonacoLivePreviewController({ initialTheme, paintTheme, telemetry });
  return { initialTheme, paintTheme, telemetry, controller };
};

describe("monacoLivePreview", () => {
  it("paints each distinct drag palette once, then commits without repainting it", () => {
    const { controller, initialTheme, paintTheme, telemetry } = setup();
    let last = initialTheme;
    for (let i = 0; i < 20; i++) {
      last = cloneTheme(initialTheme);
      last.ui.background = "#" + (0x102030 + i).toString(16);
      controller.updateLiveTheme(last);
      controller.updateLiveTheme(cloneTheme(last));
      expect(paintTheme).toHaveBeenCalledTimes(i + 1);
      expect(paintTheme).toHaveBeenLastCalledWith(last);
      expect(telemetry.livePreviewActive).toBe(true);
      expect(telemetry.commitsTotal).toBe(0);
    }

    controller.commitTheme(last);
    controller.commitTheme(cloneTheme(last));
    expect(paintTheme).toHaveBeenCalledTimes(20);
    expect(telemetry.paintsTotal).toBe(20);
    expect(telemetry.commitsTotal).toBe(1);
    expect(telemetry.livePreviewActive).toBe(false);
  });

  it("paints the last pointer position even if it arrived only on release", () => {
    const { controller, initialTheme, paintTheme, telemetry } = setup();
    const mid = cloneTheme(initialTheme);
    mid.ui.selection = "#349891";
    controller.updateLiveTheme(mid);
    const end = cloneTheme(mid);
    end.ui.activeLine = "#991234";
    controller.commitTheme(end);
    expect(paintTheme.mock.calls).toEqual([[mid], [end]]);
    expect(telemetry.commitsTotal).toBe(1);
  });

  it("restores the original display without committing a drag back to its origin", () => {
    const { controller, initialTheme, paintTheme, telemetry } = setup();
    const mid = cloneTheme(initialTheme);
    mid.tokens.string.color = "#112233";
    controller.updateLiveTheme(mid);
    controller.commitTheme(initialTheme);
    expect(paintTheme.mock.calls).toEqual([[mid], [initialTheme]]);
    expect(telemetry.livePreviewActive).toBe(false);
    expect(telemetry.commitsTotal).toBe(0);
  });

  it("does not repaint on metadata-only changes or HEX case changes", () => {
    const { controller, initialTheme, paintTheme, telemetry } = setup();
    const renamed = cloneTheme(initialTheme);
    renamed.name = "New name";
    renamed.tokens.keyword.color = renamed.tokens.keyword.color.toUpperCase();
    controller.commitTheme(renamed);
    expect(paintTheme).not.toHaveBeenCalled();
    expect(telemetry.commitsTotal).toBe(0);
  });

  it("drops the live flag if the editor closes during a drag", () => {
    const { controller, initialTheme, telemetry } = setup();
    controller.updateLiveTheme(initialTheme);
    controller.dispose();
    expect(telemetry.livePreviewActive).toBe(false);
    expect(telemetry.commitsTotal).toBe(0);
  });

  it("shares telemetry on the target global", () => {
    const target = {} as typeof globalThis;
    const first = getOrCreateMonacoTelemetry(target);
    const second = getOrCreateMonacoTelemetry(target);
    expect(first).toBe(second);
    expect(first).not.toBe(getOrCreateMonacoTelemetry({} as typeof globalThis));
  });

  it("runs remeasureFonts on document.fonts.ready and loadingdone and cleans up on dispose", async () => {
    let resolveReady: (() => void) | null = null;
    const readyPromise = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const listeners = new Map<string, Set<() => void>>();
    const fontSet: MonacoFontSetLike = {
      ready: readyPromise,
      addEventListener(type, listener) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(listener);
      },
      removeEventListener(type, listener) {
        listeners.get(type)?.delete(listener);
      },
    };

    const remeasureFonts = vi.fn();
    const dispose = attachMonacoFontRemeasure(fontSet, remeasureFonts);

    expect(remeasureFonts).toHaveBeenCalledTimes(0);

    resolveReady?.();
    await readyPromise;
    await Promise.resolve();
    expect(remeasureFonts).toHaveBeenCalledTimes(1);

    listeners.get("loadingdone")?.forEach((fn) => fn());
    expect(remeasureFonts).toHaveBeenCalledTimes(2);

    dispose();
    expect(listeners.get("loadingdone")?.size ?? 0).toBe(0);

    // Late ready resolution after dispose must not invoke remeasureFonts.
    let resolveLate: (() => void) | null = null;
    const lateReady = new Promise<void>((resolve) => {
      resolveLate = resolve;
    });
    const lateRemeasure = vi.fn();
    const disposeLate = attachMonacoFontRemeasure({ ready: lateReady }, lateRemeasure);
    disposeLate();
    resolveLate?.();
    await lateReady;
    await Promise.resolve();
    expect(lateRemeasure).toHaveBeenCalledTimes(0);
  });
});
