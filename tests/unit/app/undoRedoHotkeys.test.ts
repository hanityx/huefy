import { describe, expect, it } from "vitest";
import {
  isMacPlatform,
  isTextEditingTarget,
  resolveHistoryHotkeyAction,
} from "../../../src/shared/ui/useUndoRedoHotkeys";

describe("isTextEditingTarget", () => {
  it("detects input-like elements", () => {
    expect(isTextEditingTarget({ tagName: "input" } as EventTarget)).toBe(true);
    expect(isTextEditingTarget({ tagName: "TEXTAREA" } as EventTarget)).toBe(true);
    expect(isTextEditingTarget({ tagName: "select" } as EventTarget)).toBe(true);
  });

  it("detects contenteditable elements", () => {
    expect(isTextEditingTarget({ tagName: "div", isContentEditable: true } as EventTarget)).toBe(
      true,
    );
  });

  it("detects descendants inside contenteditable containers", () => {
    expect(
      isTextEditingTarget({
        tagName: "SPAN",
        isContentEditable: false,
        closest: (selector: string) => (selector.includes('[contenteditable="true"]') ? {} : null),
      } as EventTarget),
    ).toBe(true);
  });

  it("returns false for non-editable targets", () => {
    expect(isTextEditingTarget({ tagName: "button" } as EventTarget)).toBe(false);
    expect(isTextEditingTarget(null)).toBe(false);
  });
});

describe("isMacPlatform", () => {
  it("detects mac from userAgentData platform hint", () => {
    expect(isMacPlatform("macOS", "Windows NT")).toBe(true);
  });

  it("falls back to userAgent when platform hint is missing", () => {
    expect(isMacPlatform(undefined, "Mozilla/5.0 (Macintosh; Intel Mac OS X)")).toBe(true);
  });

  it("falls back to userAgent when platform hint is blank", () => {
    expect(isMacPlatform("   ", "Mozilla/5.0 (Macintosh; Intel Mac OS X)")).toBe(true);
  });

  it("returns false for non-mac platforms", () => {
    expect(isMacPlatform("Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe(false);
  });
});

describe("resolveHistoryHotkeyAction", () => {
  it("maps mac command shortcuts", () => {
    expect(
      resolveHistoryHotkeyAction({
        key: "z",
        shiftKey: false,
        ctrlKey: false,
        metaKey: true,
        altKey: false,
        isComposing: false,
        isMac: true,
      }),
    ).toBe("undo");

    expect(
      resolveHistoryHotkeyAction({
        key: "z",
        shiftKey: true,
        ctrlKey: false,
        metaKey: true,
        altKey: false,
        isComposing: false,
        isMac: true,
      }),
    ).toBe("redo");
  });

  it("maps windows control shortcuts", () => {
    expect(
      resolveHistoryHotkeyAction({
        key: "z",
        shiftKey: false,
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        isComposing: false,
        isMac: false,
      }),
    ).toBe("undo");

    expect(
      resolveHistoryHotkeyAction({
        key: "y",
        shiftKey: false,
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        isComposing: false,
        isMac: false,
      }),
    ).toBe("redo");
  });

  it("ignores composing input and invalid combos", () => {
    expect(
      resolveHistoryHotkeyAction({
        key: "z",
        shiftKey: false,
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        isComposing: true,
        isMac: false,
      }),
    ).toBeNull();

    expect(
      resolveHistoryHotkeyAction({
        key: "z",
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        isComposing: false,
        isMac: false,
      }),
    ).toBeNull();
  });

  it("does not treat ctrl+y as redo on mac without meta key", () => {
    expect(
      resolveHistoryHotkeyAction({
        key: "y",
        shiftKey: false,
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        isComposing: false,
        isMac: true,
      }),
    ).toBeNull();
  });

  it("does not trigger redo for shift+z without modifier key", () => {
    expect(
      resolveHistoryHotkeyAction({
        key: "z",
        shiftKey: true,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        isComposing: false,
        isMac: false,
      }),
    ).toBeNull();
  });

  it("ignores ctrl+alt combinations to avoid altgr conflicts", () => {
    expect(
      resolveHistoryHotkeyAction({
        key: "z",
        shiftKey: false,
        ctrlKey: true,
        metaKey: false,
        altKey: true,
        isComposing: false,
        isMac: false,
      }),
    ).toBeNull();

    expect(
      resolveHistoryHotkeyAction({
        key: "y",
        shiftKey: false,
        ctrlKey: true,
        metaKey: false,
        altKey: true,
        isComposing: false,
        isMac: false,
      }),
    ).toBeNull();
  });
});
