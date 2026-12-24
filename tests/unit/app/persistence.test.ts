import { describe, expect, it } from "vitest";
import { planThemeSave } from "../../../src/app/persistence/persistence";
import { cloneTheme, defaultTheme, withPaletteBase } from "../../../src/shared/model/models";

describe("concurrent two-tab theme persistence", () => {
  it("preserves disjoint edits across tabs (Tab A background + Tab B keyword)", () => {
    const base = cloneTheme(defaultTheme);
    base.ui.background = "#324550";
    base.tokens.keyword.color = "#7cd4c6";

    const storedByTabA = cloneTheme(base);
    storedByTabA.ui.background = "#283e5a";
    storedByTabA.typography.editorFontSize = 16;
    storedByTabA.meta.updatedAt = 2000;

    const editedInTabB = cloneTheme(base);
    editedInTabB.tokens.keyword.color = "#e3b960";
    editedInTabB.tokens.keyword.locked = true;
    editedInTabB.meta.updatedAt = 2100;

    const merged = planThemeSave(base, editedInTabB, storedByTabA);

    if (merged.kind !== "merge") throw new Error("Expected merged draft");
    expect(merged.theme.ui.background).toBe("#283e5a");
    expect(merged.theme.typography.editorFontSize).toBe(16);
    expect(merged.theme.tokens.keyword.color).toBe("#e3b960");
    expect(merged.theme.tokens.keyword.locked).toBe(true);
    expect(merged.theme.meta.updatedAt).toBe(2100);
  });

  it("keeps the original comparison on the first save of a pre-baseline draft", () => {
    const legacy = cloneTheme(defaultTheme);
    const loaded = withPaletteBase(legacy);
    const edited = cloneTheme(loaded);
    edited.tokens.comment.color = "#e68c52";

    const saved = planThemeSave(loaded, edited, legacy);
    if (saved.kind !== "merge") throw new Error("Expected merged draft");
    expect(saved.theme.tokens.comment.color).toBe("#e68c52");
    expect(saved.theme.meta.paletteBase?.tokens.comment.color).toBe(legacy.tokens.comment.color);
  });

  it("merges disjoint portable source role edits for the same original id", () => {
    const sharedId = "a".repeat(64);
    const base = cloneTheme(defaultTheme);
    base.meta.portableSource = { id: sharedId, edits: {} };

    const storedByTabA = cloneTheme(base);
    storedByTabA.ui.background = "#283e5a";
    storedByTabA.meta.portableSource = { id: sharedId, edits: { background: "#283e5a" } };

    const editedInTabB = cloneTheme(base);
    editedInTabB.tokens.comment.color = "#9aa5b1";
    editedInTabB.meta.portableSource = { id: sharedId, edits: { comment: "#9aa5b1" } };

    const merged = planThemeSave(base, editedInTabB, storedByTabA);
    if (merged.kind !== "merge") throw new Error("Expected merged draft");
    expect(merged.theme.ui.background).toBe("#283e5a");
    expect(merged.theme.tokens.comment.color).toBe("#9aa5b1");
    expect(merged.theme.meta.portableSource).toEqual({
      id: sharedId,
      edits: { background: "#283e5a", comment: "#9aa5b1" },
    });
  });

  it("keeps two snapshots for a same-role conflict or a different source generation", () => {
    const base = withPaletteBase(defaultTheme);
    const local = cloneTheme(base);
    local.tokens.comment.color = "#eeeeee";
    const stored = cloneTheme(base);
    stored.tokens.comment.color = "#bbbbbb";
    expect(planThemeSave(base, local, stored)).toEqual({ kind: "recover" });
    expect(planThemeSave(base, local, { ...base, sourceRevision: 2 })).toEqual({ kind: "recover" });
    expect(stored.tokens.comment.color).toBe("#bbbbbb");
  });

  it("does not combine two source IDs even when their comparison palettes match", () => {
    const base = withPaletteBase(defaultTheme);
    base.meta.portableSource = { id: "a".repeat(64), edits: {} };
    const local = cloneTheme(base);
    local.tokens.comment.color = "#eeeeee";
    const stored = cloneTheme(base);
    stored.meta.portableSource = { id: "b".repeat(64), edits: {} };
    expect(planThemeSave(base, local, stored)).toEqual({ kind: "recover" });
    const newer = { ...local, revision: 2 };
    expect(planThemeSave(base, stored, newer)).toEqual({
      kind: "replace",
      theme: stored,
      backup: newer,
    });
  });

  it("applies an explicit pin as a whole instead of merging sibling edits into it", () => {
    const base = withPaletteBase(defaultTheme);
    const pin = cloneTheme(base);
    pin.meta.pinId = "pin-1";
    const stored = cloneTheme(base);
    stored.ui.background = "#333333";
    expect(planThemeSave(base, pin, stored)).toMatchObject({ kind: "replace", theme: pin });
  });
});
