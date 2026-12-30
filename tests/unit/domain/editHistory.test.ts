import { describe, expect, it } from "vitest";
import { createEditHistory, startHistory } from "../../../src/shared/domain/editHistory";
import { MAX_HISTORY_COUNT } from "../../../src/shared/model/models";

type Entry = { value: string; source: string; stamp?: number };

const sameEntry = (left: Entry, right: Entry) =>
  left.value === right.value && left.source === right.source;

const historyApi = createEditHistory<Entry>(sameEntry);

describe("editHistory", () => {
  it("starts with empty stacks or a single previous entry", () => {
    const initial: Entry = { value: "#111111", source: "base" };
    const previous: Entry = { value: "#000000", source: "prev" };

    expect(startHistory(initial)).toEqual({ past: [], present: initial, future: [] });
    expect(startHistory(initial, null)).toEqual({ past: [], present: initial, future: [] });
    expect(startHistory(initial, previous)).toEqual({
      past: [previous],
      present: initial,
      future: [],
    });

    expect(startHistory(1, 0)).toEqual({ past: [0], present: 1, future: [] });
  });

  it("records edits, ignores no-op edits, and clears future on divergent edits", () => {
    const s0: Entry = { value: "#101010", source: "a", stamp: 1 };
    const s1: Entry = { value: "#202020", source: "a", stamp: 2 };
    const s2: Entry = { value: "#303030", source: "b", stamp: 3 };

    let history = startHistory(s0);
    history = historyApi.edit(history, { ...s0, stamp: 99 });
    expect(history).toEqual({ past: [], present: s0, future: [] });

    history = historyApi.edit(history, s1);
    history = historyApi.edit(history, s2);
    expect(history).toEqual({ past: [s0, s1], present: s2, future: [] });

    history = historyApi.undo(history);
    expect(history).toEqual({ past: [s0], present: s1, future: [s2] });

    const noOp = historyApi.edit(history, { ...s1, stamp: 100 });
    expect(noOp).toBe(history);
    expect(noOp.future).toEqual([s2]);

    const branched: Entry = { value: "#404040", source: "c" };
    history = historyApi.edit(history, branched);
    expect(history).toEqual({ past: [s0, s1], present: branched, future: [] });
  });

  it("coalesces preview frames into one entry on commit and keeps future on no-op previews", () => {
    const s0: Entry = { value: "#101010", source: "a" };
    const s1: Entry = { value: "#202020", source: "a" };
    const s2: Entry = { value: "#303030", source: "a" };

    let history = historyApi.edit(startHistory(s0), s1);
    history = historyApi.undo(history);
    expect(history.future).toEqual([s1]);

    const samePreview = historyApi.preview(history, { ...s0, stamp: 5 });
    expect(samePreview).toBe(history);

    history = historyApi.preview(history, s2);
    expect(history).toEqual({
      past: [],
      present: s2,
      future: [s1],
      previewFrom: s0,
    });

    history = historyApi.preview(history, { ...s0, stamp: 6 });
    history = historyApi.commit(history);
    expect(history.previewFrom).toBeUndefined();
    expect(history.past).toEqual([]);
    expect(history.future).toEqual([s1]);

    const alreadySettled = historyApi.commit(history);
    expect(alreadySettled).toBe(history);

    history = historyApi.preview(history, { value: "#252525", source: "a" });
    history = historyApi.preview(history, s2);
    history = historyApi.commit(history);
    expect(history.previewFrom).toBeUndefined();
    expect(history.past).toEqual([{ ...s0, stamp: 6 }]);
    expect(history.present).toEqual(s2);
    expect(history.future).toEqual([]);
  });

  it("settles an active preview before edit, undo, and redo", () => {
    const s0: Entry = { value: "#101010", source: "a" };
    const s1: Entry = { value: "#202020", source: "a" };
    const s2: Entry = { value: "#303030", source: "b" };

    let history = startHistory(s0);
    expect(historyApi.undo(history)).toBe(history);
    expect(historyApi.redo(history)).toBe(history);

    history = historyApi.preview(history, s1);
    history = historyApi.undo(history);
    expect(history).toEqual({ past: [], present: s0, future: [s1] });

    history = historyApi.redo(history);
    expect(history).toEqual({ past: [s0], present: s1, future: [] });

    history = historyApi.preview(history, { value: "#252525", source: "a" });
    history = historyApi.edit(history, s2);
    expect(history).toEqual({
      past: [s0, s1, { value: "#252525", source: "a" }],
      present: s2,
      future: [],
    });

    const withFuture = historyApi.undo(history);
    const dragged = historyApi.preview(withFuture, { value: "#999999", source: "a" });
    const afterRedo = historyApi.redo(dragged);
    expect(afterRedo).toEqual({
      past: [s0, s1, { value: "#252525", source: "a" }],
      present: { value: "#999999", source: "a" },
      future: [],
    });
  });

  it("caps past history at MAX_HISTORY_COUNT by dropping the oldest entries", () => {
    const numberHistory = createEditHistory<number>((left, right) => left === right);
    let history = startHistory(0);
    const total = MAX_HISTORY_COUNT + 25;

    for (let step = 1; step <= total; step += 1) {
      history = numberHistory.edit(history, step);
    }

    expect(history.present).toBe(total);
    expect(history.past).toHaveLength(MAX_HISTORY_COUNT);
    expect(history.past[0]).toBe(25);
    expect(history.past[history.past.length - 1]).toBe(total - 1);
  });
});
