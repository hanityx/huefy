import { MAX_HISTORY_COUNT } from "@/shared/model/models";

export type EditHistory<T> = {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
  readonly previewFrom?: T;
};

export const startHistory = <T>(present: T, previous?: T | null): EditHistory<T> => ({
  past: previous !== undefined && previous !== null ? [previous] : [],
  present,
  future: [],
});

const record = <T>(past: readonly T[], before: T, present: T): EditHistory<T> => ({
  past: [...past, before].slice(-MAX_HISTORY_COUNT),
  present,
  future: [],
});

export const createEditHistory = <T>(same: (left: T, right: T) => boolean) => {
  const preview = (history: EditHistory<T>, present: T): EditHistory<T> =>
    same(history.present, present)
      ? history
      : {
          ...history,
          present,
          previewFrom: history.previewFrom !== undefined ? history.previewFrom : history.present,
        };

  const commit = (history: EditHistory<T>): EditHistory<T> => {
    if (history.previewFrom === undefined) return history;
    const { previewFrom, ...settled } = history;
    return same(previewFrom, settled.present)
      ? settled
      : record(settled.past, previewFrom, settled.present);
  };

  const edit = (history: EditHistory<T>, present: T): EditHistory<T> => {
    const settled = commit(history);
    return same(settled.present, present)
      ? settled
      : record(settled.past, settled.present, present);
  };

  const undo = (history: EditHistory<T>): EditHistory<T> => {
    const settled = commit(history);
    if (settled.past.length === 0) return settled;
    const previous = settled.past[settled.past.length - 1];
    return {
      past: settled.past.slice(0, -1),
      present: previous,
      future: [settled.present, ...settled.future].slice(0, MAX_HISTORY_COUNT),
    };
  };

  const redo = (history: EditHistory<T>): EditHistory<T> => {
    const settled = commit(history);
    if (settled.future.length === 0) return settled;
    const [next, ...rest] = settled.future;
    return {
      past: [...settled.past, settled.present].slice(-MAX_HISTORY_COUNT),
      present: next,
      future: rest,
    };
  };

  return { preview, commit, edit, undo, redo };
};
