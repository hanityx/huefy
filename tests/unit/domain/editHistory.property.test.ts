import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createEditHistory, startHistory } from "../../../src/shared/domain/editHistory";

type Snapshot = { color: number; source: number };

type Action =
  | { kind: "edit"; color: number }
  | { kind: "open"; source: number; color: number }
  | { kind: "drag"; color: number }
  | { kind: "release" }
  | { kind: "undo" }
  | { kind: "redo" };

const sameSnapshot = (left: Snapshot, right: Snapshot) =>
  left.color === right.color && left.source === right.source;

const historyApi = createEditHistory<Snapshot>(sameSnapshot);

const colorArb = fc.integer({ min: 0, max: 4 });
const sourceArb = fc.integer({ min: 0, max: 3 });

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  colorArb.map((color): Action => ({ kind: "edit", color })),
  fc.tuple(sourceArb, colorArb).map(([source, color]): Action => ({ kind: "open", source, color })),
  colorArb.map((color): Action => ({ kind: "drag", color })),
  fc.constant<Action>({ kind: "release" }),
  fc.constant<Action>({ kind: "undo" }),
  fc.constant<Action>({ kind: "redo" }),
);

describe("editHistory property tests", () => {
  it("matches a cursor-based oracle across arbitrary edit, open, drag, release, undo, and redo sequences", () => {
    fc.assert(
      fc.property(
        sourceArb,
        colorArb,
        fc.array(actionArb, { maxLength: 30 }),
        (initialSource, initialColor, actions) => {
          const initial: Snapshot = { source: initialSource, color: initialColor };
          let history = startHistory(initial);

          let entries: Snapshot[] = [initial];
          let cursor = 0;
          let draft: Snapshot | null = null;

          const settleOracle = () => {
            if (draft === null) return;
            if (!sameSnapshot(entries[cursor], draft)) {
              entries = [...entries.slice(0, cursor + 1), draft];
              cursor = entries.length - 1;
            }
            draft = null;
          };

          for (const action of actions) {
            switch (action.kind) {
              case "edit": {
                settleOracle();
                const next: Snapshot = { source: entries[cursor].source, color: action.color };
                if (!sameSnapshot(entries[cursor], next)) {
                  entries = [...entries.slice(0, cursor + 1), next];
                  cursor = entries.length - 1;
                }
                history = historyApi.edit(history, {
                  source: history.present.source,
                  color: action.color,
                });
                break;
              }
              case "open": {
                settleOracle();
                const next: Snapshot = { source: action.source, color: action.color };
                if (!sameSnapshot(entries[cursor], next)) {
                  entries = [...entries.slice(0, cursor + 1), next];
                  cursor = entries.length - 1;
                }
                history = historyApi.edit(history, next);
                break;
              }
              case "drag": {
                const visible = draft ?? entries[cursor];
                const next: Snapshot = { source: visible.source, color: action.color };
                if (!sameSnapshot(visible, next)) {
                  draft = next;
                }
                history = historyApi.preview(history, {
                  source: history.present.source,
                  color: action.color,
                });
                break;
              }
              case "release": {
                settleOracle();
                history = historyApi.commit(history);
                break;
              }
              case "undo": {
                settleOracle();
                if (cursor > 0) cursor -= 1;
                history = historyApi.undo(history);
                break;
              }
              case "redo": {
                settleOracle();
                if (cursor < entries.length - 1) cursor += 1;
                history = historyApi.redo(history);
                break;
              }
            }

            expect(history.present).toEqual(draft ?? entries[cursor]);
            expect([history.past.length, history.future.length]).toEqual([
              cursor,
              entries.length - 1 - cursor,
            ]);
          }
        },
      ),
      { seed: 20261225, numRuns: 200 },
    );
  });
});
