import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isThemeSnapshotEqual } from "../../../src/app/history/history";
import { buildPreviewPaletteThemePatch } from "../../../src/app/preview/previewThemePatch";
import { themeToComposerPalette } from "../../../src/shared/domain/composerPalette";
import { createEditHistory, startHistory } from "../../../src/shared/domain/editHistory";
import {
  cloneTheme,
  defaultTheme,
  isTokenRole,
  lockedRolesOf,
  sameLocks,
  themeRoles,
  withLockedRoles,
  withPaletteBase,
  type Theme,
  type ThemeRole,
} from "../../../src/shared/model/models";
import { sanitizeTheme } from "../../../src/shared/model/sanitize";

type Action =
  | { kind: "editColor"; role: ThemeRole; hex: string }
  | { kind: "toggleLock"; role: ThemeRole }
  | { kind: "candidate"; colors: readonly string[] }
  | { kind: "switchTheme"; name: string; colors: readonly string[] }
  | { kind: "undo" }
  | { kind: "redo" };

const hexArb = fc
  .integer({ min: 0, max: 0xffffff })
  .map((value) => `#${value.toString(16).padStart(6, "0")}`);

const roleArb = fc.constantFrom<ThemeRole>(...themeRoles);

const paletteColorsArb = fc.array(hexArb, {
  minLength: themeRoles.length,
  maxLength: themeRoles.length,
});

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  fc.record({ kind: fc.constant("editColor" as const), role: roleArb, hex: hexArb }),
  fc.record({ kind: fc.constant("toggleLock" as const), role: roleArb }),
  fc.record({ kind: fc.constant("candidate" as const), colors: paletteColorsArb }),
  fc.record({
    kind: fc.constant("switchTheme" as const),
    name: fc.constantFrom("Nord", "Dracula", "Tokyo Night", "One Dark"),
    colors: paletteColorsArb,
  }),
  fc.constant<Action>({ kind: "undo" }),
  fc.constant<Action>({ kind: "redo" }),
);

const readRoleColor = (theme: Theme, role: ThemeRole): string =>
  isTokenRole(role) ? theme.tokens[role].color : theme.ui[role];

const setRoleColor = (theme: Theme, role: ThemeRole, hex: string): Theme => {
  const next = cloneTheme(theme);
  if (isTokenRole(role)) next.tokens[role] = { color: hex };
  else next.ui[role] = hex;
  return next;
};

const paletteFromColors = (colors: readonly string[]) => {
  const palette = themeToComposerPalette(defaultTheme);
  themeRoles.forEach((role, index) => {
    palette[role] = colors[index];
  });
  return palette;
};

const historyApi = createEditHistory<Theme>(isThemeSnapshotEqual);

describe("lock + edit history property tests", () => {
  it("preserves locked colors across candidate generation, clears locks on theme switch, and restores colors + locks via Undo/Redo and sanitizeTheme", () => {
    fc.assert(
      fc.property(fc.array(actionArb, { maxLength: 35 }), (actions) => {
        const initial = withPaletteBase(cloneTheme(defaultTheme));
        let history = startHistory(initial);
        let oracleEntries: Theme[] = [cloneTheme(initial)];
        let cursor = 0;

        for (const action of actions) {
          switch (action.kind) {
            case "editColor": {
              const next = setRoleColor(history.present, action.role, action.hex);
              history = historyApi.edit(history, next);
              if (!isThemeSnapshotEqual(oracleEntries[cursor], next)) {
                oracleEntries = [...oracleEntries.slice(0, cursor + 1), cloneTheme(next)];
                cursor = oracleEntries.length - 1;
              }
              break;
            }
            case "toggleLock": {
              const current = lockedRolesOf(history.present);
              const nextRoles = current.includes(action.role)
                ? current.filter((role) => role !== action.role)
                : [...current, action.role];
              const next = withLockedRoles(history.present, nextRoles);
              history = historyApi.edit(history, next);
              if (!isThemeSnapshotEqual(oracleEntries[cursor], next)) {
                oracleEntries = [...oracleEntries.slice(0, cursor + 1), cloneTheme(next)];
                cursor = oracleEntries.length - 1;
              }
              break;
            }
            case "candidate": {
              const before = cloneTheme(history.present);
              const locksBefore = lockedRolesOf(before);
              const candidatePalette = paletteFromColors(action.colors);
              const next = buildPreviewPaletteThemePatch(before, candidatePalette);

              // Locked roles must never change when applying a candidate palette.
              for (const role of locksBefore) {
                expect(readRoleColor(next, role)).toBe(readRoleColor(before, role));
              }
              expect(sameLocks(before, next)).toBe(true);

              history = historyApi.edit(history, next);
              if (!isThemeSnapshotEqual(oracleEntries[cursor], next)) {
                oracleEntries = [...oracleEntries.slice(0, cursor + 1), cloneTheme(next)];
                cursor = oracleEntries.length - 1;
              }
              break;
            }
            case "switchTheme": {
              const switchedBase = withLockedRoles(cloneTheme(defaultTheme), []);
              switchedBase.name = action.name;
              const switched = withPaletteBase(
                buildPreviewPaletteThemePatch(switchedBase, paletteFromColors(action.colors)),
              );
              expect(lockedRolesOf(switched)).toEqual([]);

              history = historyApi.edit(history, switched);
              if (!isThemeSnapshotEqual(oracleEntries[cursor], switched)) {
                oracleEntries = [...oracleEntries.slice(0, cursor + 1), cloneTheme(switched)];
                cursor = oracleEntries.length - 1;
              }
              break;
            }
            case "undo": {
              if (cursor > 0) cursor -= 1;
              history = historyApi.undo(history);
              break;
            }
            case "redo": {
              if (cursor < oracleEntries.length - 1) cursor += 1;
              history = historyApi.redo(history);
              break;
            }
          }

          const expected = oracleEntries[cursor];
          expect(isThemeSnapshotEqual(history.present, expected)).toBe(true);
          expect(lockedRolesOf(history.present)).toEqual(lockedRolesOf(expected));
          for (const role of themeRoles) {
            expect(readRoleColor(history.present, role)).toBe(readRoleColor(expected, role));
          }

          // sanitizeTheme round-trip must preserve meta.lockedRoles with no token-level locked flag.
          const roundTripped = sanitizeTheme(
            JSON.parse(JSON.stringify(history.present)),
            defaultTheme,
          );
          expect(lockedRolesOf(roundTripped)).toEqual(lockedRolesOf(history.present));
          expect(sameLocks(roundTripped, history.present)).toBe(true);
          for (const role of themeRoles) {
            if (isTokenRole(role)) {
              expect("locked" in roundTripped.tokens[role]).toBe(false);
            }
          }
        }
      }),
      { seed: 20261225, numRuns: 150 },
    );
  });
});
