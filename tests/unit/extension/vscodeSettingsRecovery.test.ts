import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildFineTuneSettingsPatch, buildSettingsPayload } from "../../../src/shared/infra/vscode";
import { cloneTheme, defaultTheme, scopeMap } from "../../../src/shared/model/models";
import {
  parseAppliedJournal,
  sanitizeThemePayload,
} from "../../../extensions/vscode/src/protocol/stateGuards";
import type {
  AppliedState,
  ThemePayload,
} from "../../../extensions/vscode/src/protocol/stateGuards";
import {
  createSettingsTransactionManager,
  type GlobalInspection,
  type JournalStore,
  type SettingsStore,
} from "../../../extensions/vscode/src/themeArtifacts/settingsTransaction";
import { deepClone } from "../../../extensions/vscode/src/themeArtifacts/themeApply";

const EMPTY_PAYLOAD: ThemePayload = {
  "workbench.colorCustomizations": {},
  "editor.tokenColorCustomizations": {},
  "editor.semanticTokenColorCustomizations": {},
  "editor.fontFamily": undefined,
  "editor.fontSize": undefined,
  "editor.lineHeight": undefined,
  "editor.fontLigatures": undefined,
  "terminal.integrated.fontFamily": undefined,
  "terminal.integrated.fontSize": undefined,
  "terminal.integrated.lineHeight": undefined,
};

const createMemoryHarness = (initialSettings: Record<string, unknown> = {}) => {
  const settings = new Map<string, unknown>(
    Object.entries(initialSettings).map(([k, v]) => [k, deepClone(v)]),
  );
  let journal: AppliedState | null = null;
  const writeLog: Array<{ kind: "journal" | "setting"; key: string; value: unknown }> = [];

  let failJournalWrite: ((state: AppliedState | null) => Error | null) | null = null;
  let onSettingUpdate: ((key: string, value: unknown, callIndex: number) => void) | null = null;
  let settingUpdateCount = 0;

  const settingsStore: SettingsStore = {
    inspectGlobal: (key: string): GlobalInspection => {
      if (settings.has(key)) {
        return { existed: true, value: deepClone(settings.get(key)) };
      }
      return { existed: false };
    },
    updateGlobal: async (key: string, value: unknown) => {
      settingUpdateCount += 1;
      onSettingUpdate?.(key, value, settingUpdateCount);
      writeLog.push({ kind: "setting", key, value: deepClone(value) });
      if (value === undefined) {
        settings.delete(key);
      } else {
        settings.set(key, deepClone(value));
      }
    },
  };

  const journalStore: JournalStore = {
    read: () => {
      const parsed = parseAppliedJournal(journal ?? undefined);
      if (typeof parsed === "string") throw new Error(parsed);
      return parsed;
    },
    write: async (next) => {
      const err = failJournalWrite?.(next);
      if (err) throw err;
      writeLog.push({ kind: "journal", key: "huefy.appliedState.v1", value: deepClone(next) });
      journal = next ? deepClone(next) : null;
    },
  };

  const manager = createSettingsTransactionManager({
    settingsStore,
    journalStore,
  });

  return {
    settings,
    restart: () => createSettingsTransactionManager({ settingsStore, journalStore }),
    writeLog,
    manager,
    getJournal: () => (journal ? deepClone(journal) : null),
    setFailJournalWrite: (fn: typeof failJournalWrite) => {
      failJournalWrite = fn;
    },
    setOnSettingUpdate: (fn: typeof onSettingUpdate) => {
      onSettingUpdate = fn;
    },
  };
};

describe("VS Code settings transaction recovery", () => {
  it("persists recovery journal BEFORE any settings write and aborts on journal write failure", async () => {
    const harness = createMemoryHarness({
      "workbench.colorCustomizations": { "editor.background": "#111111" },
    });

    harness.setFailJournalWrite(() => new Error("globalState disk full"));

    await expect(
      harness.manager.applyOverlay(
        {
          ...EMPTY_PAYLOAD,
          "workbench.colorCustomizations": { "editor.background": "#222222" },
        },
        { colorsOnly: true },
      ),
    ).rejects.toThrow("globalState disk full");

    // Zero settings were modified when journal preparation failed.
    expect(harness.settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#111111",
    });
    expect(harness.getJournal()).toBeNull();
    expect(harness.writeLog).toHaveLength(0);

    // Retry succeeds after storage recovers, persisting journal strictly before setting write.
    harness.setFailJournalWrite(null);
    await harness.manager.applyOverlay(
      {
        ...EMPTY_PAYLOAD,
        "workbench.colorCustomizations": { "editor.background": "#222222" },
      },
      { colorsOnly: true },
    );

    expect(harness.writeLog[0]?.kind).toBe("journal");
    expect(harness.writeLog[1]?.kind).toBe("setting");
    expect(harness.settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#222222",
    });
  });

  it("rolls back partial writes cleanly on failure and allows a later retry to succeed", async () => {
    const harness = createMemoryHarness({
      "workbench.colorCustomizations": { "editor.background": "#111111" },
    });

    let failSemanticOnce = true;
    harness.setOnSettingUpdate((key) => {
      if (key === "editor.semanticTokenColorCustomizations" && failSemanticOnce) {
        failSemanticOnce = false;
        throw new Error("settings.json busy");
      }
    });

    const payload: ThemePayload = {
      ...EMPTY_PAYLOAD,
      "workbench.colorCustomizations": { "editor.background": "#222222" },
      "editor.semanticTokenColorCustomizations": {
        enabled: true,
        rules: { keyword: { foreground: "#ff0000" } },
      },
    };

    await expect(harness.manager.applyOverlay(payload, { colorsOnly: true })).rejects.toThrow(
      "settings.json busy",
    );

    // First write rolled back cleanly and journal restored to previous empty state.
    expect(harness.settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#111111",
    });
    expect(harness.settings.has("editor.semanticTokenColorCustomizations")).toBe(false);
    expect(harness.getJournal()).toBeNull();

    // Retry succeeds completely.
    await harness.manager.applyOverlay(payload, { colorsOnly: true });
    expect(harness.settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#222222",
    });
    expect(harness.settings.get("editor.semanticTokenColorCustomizations")).toEqual({
      enabled: true,
      rules: { keyword: { foreground: "#ff0000" } },
    });
  });

  it("preserves an outside edit made between partial write and rollback", async () => {
    const harness = createMemoryHarness({
      "workbench.colorCustomizations": { "editor.background": "#111111" },
    });

    harness.setOnSettingUpdate((key) => {
      if (key === "editor.semanticTokenColorCustomizations") {
        // Simulate external actor modifying editor.background and adding sideBar.background.
        harness.settings.set("workbench.colorCustomizations", {
          "editor.background": "#abcdef",
          "sideBar.background": "#334455",
        });
        throw new Error("second write failed");
      }
    });

    await expect(
      harness.manager.applyOverlay(
        {
          ...EMPTY_PAYLOAD,
          "workbench.colorCustomizations": {
            "editor.background": "#222222",
            "editor.foreground": "#eeeeee",
          },
          "editor.semanticTokenColorCustomizations": {
            enabled: true,
            rules: { string: { foreground: "#00ff00" } },
          },
        },
        { colorsOnly: true },
      ),
    ).rejects.toThrow("second write failed");

    // Outside edit (#abcdef) and outside addition (sideBar.background) MUST be preserved.
    expect(harness.settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#abcdef",
      "sideBar.background": "#334455",
    });
  });

  it("retains recovery journal when rollback itself fails so a subsequent revert can recover", async () => {
    const harness = createMemoryHarness({
      "workbench.colorCustomizations": { "editor.background": "#111111" },
    });

    let workbenchWrites = 0;
    let shouldFailRollback = true;
    harness.setOnSettingUpdate((key) => {
      if (key === "workbench.colorCustomizations") {
        workbenchWrites += 1;
        if (workbenchWrites === 2 && shouldFailRollback) {
          throw new Error("rollback write blocked");
        }
      }
      if (key === "editor.tokenColorCustomizations") {
        throw new Error("token write failed");
      }
    });

    await expect(
      harness.manager.applyOverlay(
        {
          ...EMPTY_PAYLOAD,
          "workbench.colorCustomizations": { "editor.background": "#222222" },
          "editor.tokenColorCustomizations": {
            textMateRules: [{ scope: ["keyword"], settings: { foreground: "#ff0000" } }],
          },
        },
        { colorsOnly: true },
      ),
    ).rejects.toThrow("token write failed");

    // Because rollback was incomplete, recovery journal MUST remain persisted.
    expect(harness.getJournal()).not.toBeNull();
    expect(harness.manager.hasAppliedState()).toBe(true);
    expect(harness.settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#222222",
    });

    // Later explicit revert uses retained recovery journal to restore original setting.
    shouldFailRollback = false;
    harness.setOnSettingUpdate(null);
    await harness.manager.revert();

    expect(harness.settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#111111",
    });
    expect(harness.getJournal()).toBeNull();
  });

  it("skips unchanged settings writes as no-ops and serializes concurrent operations", async () => {
    const harness = createMemoryHarness({
      "workbench.colorCustomizations": { "editor.background": "#111111" },
    });

    // Apply same value twice: second write should not issue redundant setting updates.
    await harness.manager.applyLive({
      ...EMPTY_PAYLOAD,
      "workbench.colorCustomizations": { "editor.background": "#222222" },
    });
    const writesAfterFirst = harness.writeLog.length;

    await harness.manager.applyLive({
      ...EMPTY_PAYLOAD,
      "workbench.colorCustomizations": { "editor.background": "#222222" },
    });
    expect(harness.writeLog.length).toBe(writesAfterFirst);

    // Concurrent live key addition + revert must run strictly serially.
    const order: string[] = [];
    const p1 = harness.manager.runExclusive(async () => {
      order.push("start-1");
      await new Promise((resolve) => setTimeout(resolve, 10));
      order.push("end-1");
    });
    const p2 = harness.manager.runExclusive(async () => {
      order.push("start-2");
      order.push("end-2");
    });

    await Promise.all([p1, p2]);
    expect(order).toEqual(["start-1", "end-1", "start-2", "end-2"]);
  });

  it.each([false, true])("restores Live → Apply edits (manual color: %s)", async (manual) => {
    const key = "editor.semanticTokenColorCustomizations";
    const original = {
      rules: { keyword: "#569cd6", comment: { foreground: "#777777", italic: true } },
    };
    const harness = createMemoryHarness({ [key]: original });
    const patch = (foreground: string) => ({
      ...EMPTY_PAYLOAD,
      [key]: { enabled: true, rules: { keyword: { foreground }, comment: { foreground } } },
    });
    await harness.manager.applyLive(patch("#cc5500"));
    await harness.manager.applyLive(patch("#009966"));
    await harness.manager.applyOverlay(patch("#8833ee"), { colorsOnly: true });
    harness.manager.reloadJournal();
    const current = harness.settings.get(key) as typeof original;
    expect(current.rules.keyword).toEqual({ foreground: "#8833ee" });
    current.rules.comment.italic = false; // a user edit that Huefy must leave alone
    if (manual) Object.assign(current.rules.keyword, { foreground: "#cc5500", italic: true });
    // VS Code refuses configuration writes while the user's settings buffer is dirty.
    harness.setOnSettingUpdate(() => {
      throw new Error("unsaved changes");
    });
    await expect(harness.manager.revert()).rejects.toThrow("unsaved changes");
    expect(harness.getJournal()).not.toBeNull();
    harness.setOnSettingUpdate(null);
    harness.manager.reloadJournal();
    await harness.manager.revert();
    expect(harness.settings.get(key)).toEqual({
      rules: {
        keyword: manual ? { foreground: "#cc5500", italic: true } : original.rules.keyword,
        comment: { ...original.rules.comment, italic: false },
      },
    });
    expect(harness.getJournal()).toBeNull();
  });

  it("keeps a manual semantic color across reapplying the old color and a new one", async () => {
    const key = "editor.semanticTokenColorCustomizations";
    const harness = createMemoryHarness({ [key]: { rules: { keyword: "#569cd6" } } });
    const rules = (foreground: string) => ({ rules: { keyword: { foreground } } });
    const apply = (color: string) =>
      harness.manager.applyLive({ ...EMPTY_PAYLOAD, [key]: rules(color) });
    await apply("#cc5500");
    harness.settings.set(key, rules("#abcdef"));
    await apply("#cc5500");
    await apply("#8833ee");
    await harness.restart().revert();
    expect(harness.settings.get(key)).toEqual(rules("#abcdef"));
  });

  it("restores a manual shorthand that replaced an earlier object rule", async () => {
    const key = "editor.semanticTokenColorCustomizations";
    const harness = createMemoryHarness();
    const apply = (foreground: string) =>
      harness.manager.applyLive({
        ...EMPTY_PAYLOAD,
        [key]: { rules: { keyword: { foreground } } },
      });
    await apply("#aaaaaa");
    const manual = { rules: { keyword: "#222222" } };
    harness.settings.set(key, manual);
    await apply("#bbbbbb");
    await apply("#cccccc");
    await harness.restart().revert();
    expect(harness.settings.get(key)).toEqual(manual);
  });

  it("undo restores only our foreground across equivalent rule formats and user edits", async () => {
    const key = "editor.semanticTokenColorCustomizations";
    const actions = fc.array(fc.constantFrom("live", "apply"), { minLength: 1, maxLength: 5 });
    await fc.assert(
      fc.asyncProperty(
        actions,
        fc.boolean(),
        fc.constantFrom("italic", "bold", "underline"),
        async (steps, interrupted, style) => {
          const original = "#569cd6";
          for (const keyword of [original, { foreground: original }]) {
            for (const replaceColor of [false, true]) {
              const harness = createMemoryHarness({ [key]: { rules: { keyword } } });
              if (interrupted) {
                // Only the prepared journal survives a crash after the settings write.
                harness.setFailJournalWrite((state) =>
                  state?.semanticEntries?.some(
                    (entry) => entry.pendingAppliedValue !== undefined,
                  ) || !state
                    ? null
                    : new Error("lost final journal write"),
                );
              }
              for (const step of steps) {
                const foreground = step === "live" ? "#009966" : "#cc5500";
                const patch = { ...EMPTY_PAYLOAD, [key]: { rules: { keyword: { foreground } } } };
                if (step === "live") await harness.manager.applyLive(patch);
                else await harness.manager.applyOverlay(patch, { colorsOnly: true });
                expect(harness.settings.get(key)).toEqual(patch[key]);
              }
              const current = harness.settings.get(key) as {
                rules: { keyword: Record<string, unknown> };
              };
              current.rules.keyword[style] = true;
              if (replaceColor) current.rules.keyword.foreground = "#abcdef";
              harness.manager.reloadJournal();
              await harness.manager.revert();
              expect(harness.settings.get(key)).toEqual({
                rules: {
                  keyword: { foreground: replaceColor ? "#abcdef" : original, [style]: true },
                },
              });
              expect(harness.getJournal()).toBeNull();
            }
          }
        },
      ),
      {
        examples: [
          [["apply"], false, "italic"],
          [["live", "apply"], true, "bold"],
        ],
      },
    );
  });

  it("replaces a full preview with only the new active-theme edits, leaving external colors intact", async () => {
    const workbench = "workbench.colorCustomizations";
    const tokens = "editor.tokenColorCustomizations";
    const userRule = { scope: "comment", settings: { fontStyle: "italic" } };
    const harness = createMemoryHarness({
      [workbench]: { "editor.background": "#111222" },
      [tokens]: { textMateRules: [userRule] },
    });
    await harness.manager.applyOverlay(
      {
        ...EMPTY_PAYLOAD,
        [workbench]: { "editor.background": "#333444", "editor.foreground": "#eeeeee" },
        [tokens]: { textMateRules: [{ scope: "keyword", settings: { foreground: "#ddeeff" } }] },
      },
      { colorsOnly: true },
    );
    const external = harness.settings.get(workbench) as Record<string, string>;
    external["editor.foreground"] = "#123456";
    const edit = { ...EMPTY_PAYLOAD, [workbench]: { "editor.selectionBackground": "#112233" } };
    await harness.manager.applyLive(edit, { replaceColors: true });
    const baseline = { "editor.background": "#111222", "editor.foreground": "#123456" };
    expect(harness.settings.get(workbench)).toEqual({ ...baseline, ...edit[workbench] });
    expect(harness.settings.get(tokens)).toEqual({ textMateRules: [userRule] });
    const writes = harness.writeLog.length;
    await harness.manager.applyOverlay(edit, { colorsOnly: true, replaceColors: true });
    expect(harness.writeLog).toHaveLength(writes);
    await harness.manager.revert();
    expect(harness.settings.get(workbench)).toEqual(baseline);
  });

  it.each([
    "workbench.colorCustomizations",
    "editor.tokenColorCustomizations",
    "editor.semanticTokenColorCustomizations",
  ])(
    "keeps the last preview when replacing a Pack with one role fails at %s",
    async (failedRoot) => {
      const original = {
        "editor.fontSize": 19,
        "editor.tokenColorCustomizations": {
          textMateRules: [{ scope: "comment", settings: { fontStyle: "italic" } }],
        },
        "editor.semanticTokenColorCustomizations": { enabled: false },
      };
      const harness = createMemoryHarness(original);
      await harness.manager.applyOverlay(sanitizeThemePayload(buildSettingsPayload(defaultTheme)), {
        colorsOnly: true,
      });
      const before = deepClone(Object.fromEntries(harness.settings));
      const journal = harness.getJournal();
      const edit = cloneTheme(defaultTheme);
      edit.tokens.comment.color = "#abcded";
      const patch = sanitizeThemePayload(buildFineTuneSettingsPatch(defaultTheme, edit));
      harness.setOnSettingUpdate((key) => {
        if (key === failedRoot) throw new Error("write failed");
      });
      await expect(harness.manager.applyLive(patch, { replaceColors: true })).rejects.toThrow(
        "write failed",
      );
      expect(Object.fromEntries(harness.settings)).toEqual(before);
      expect(harness.getJournal()).toEqual(journal);
      harness.setOnSettingUpdate(null);
      const reopened = harness.restart();
      await reopened.applyLive(patch, { replaceColors: true });
      expect(harness.settings.has("workbench.colorCustomizations")).toBe(false);
      expect(harness.settings.get("editor.tokenColorCustomizations")).toEqual({
        textMateRules: [
          ...original["editor.tokenColorCustomizations"].textMateRules,
          { scope: [...scopeMap.comment], settings: { foreground: "#abcded" } },
        ],
      });
      expect(await harness.restart().revert()).toEqual({ reverted: true });
      expect(Object.fromEntries(harness.settings)).toEqual(original);
    },
  );

  it("restores removed keys around a concurrent edit when a narrower preview fails", async () => {
    const key = "workbench.colorCustomizations";
    const harness = createMemoryHarness();
    const full = { "editor.background": "#123456", "editor.foreground": "#777777" };
    await harness.manager.applyLive({ ...EMPTY_PAYLOAD, [key]: full });
    harness.setOnSettingUpdate((root) => {
      if (root !== "editor.semanticTokenColorCustomizations") return;
      harness.settings.set(key, { "editor.foreground": "#999999" });
      throw new Error("write failed");
    });
    await expect(
      harness.manager.applyLive(
        {
          ...EMPTY_PAYLOAD,
          "editor.semanticTokenColorCustomizations": { enabled: true },
        },
        { replaceColors: true },
      ),
    ).rejects.toThrow("write failed");
    expect(harness.settings.get(key)).toEqual({ ...full, "editor.foreground": "#999999" });
    await harness.restart().revert();
    expect(harness.settings.get(key)).toEqual({ "editor.foreground": "#999999" });
  });

  it.each(["revert", "narrow", "reapply"])(
    "preserves duplicate user rules after a manual change and %s",
    async (action) => {
      const key = "editor.tokenColorCustomizations";
      const rule = (foreground: string) => ({ scope: "comment", settings: { foreground } });
      const original = rule("#aaaaaa");
      const harness = createMemoryHarness({ [key]: { textMateRules: [original] } });
      const apply = (foreground: string) =>
        harness.manager.applyLive({
          ...EMPTY_PAYLOAD,
          [key]: { textMateRules: [rule(foreground)] },
        });
      await apply("#aaaaaa");
      expect(harness.settings.get(key)).toEqual({ textMateRules: [original, original] });
      const manual = { textMateRules: [original, rule("#bbbbbb")] };
      harness.settings.set(key, manual);
      if (action === "narrow")
        await harness.manager.applyLive(
          {
            ...EMPTY_PAYLOAD,
            "workbench.colorCustomizations": { "editor.background": "#cccccc" },
          },
          { replaceColors: true },
        );
      if (action === "reapply") await apply("#cccccc");
      await harness.restart().revert();
      expect(harness.settings.get(key)).toEqual(manual);
      expect(harness.getJournal()).toBeNull();
    },
  );

  it.each(["#111111", "#333333"])(
    "restores a manual shorthand after an interrupted narrower apply of %s",
    async (foreground) => {
      const key = "editor.semanticTokenColorCustomizations";
      const harness = createMemoryHarness();
      await harness.manager.applyLive({
        ...EMPTY_PAYLOAD,
        [key]: {
          rules: {
            keyword: { foreground: "#111111" },
            comment: { foreground: "#444444" },
          },
        },
      });
      harness.settings.set(key, {
        rules: { keyword: "#222222", comment: { foreground: "#444444" } },
      });
      let writes = 0;
      harness.setFailJournalWrite(() => (++writes === 2 ? new Error("commit unavailable") : null));
      await harness.manager.applyLive(
        { ...EMPTY_PAYLOAD, [key]: { rules: { keyword: { foreground } } } },
        { replaceColors: true },
      );
      expect(harness.settings.get(key)).toEqual({ rules: { keyword: { foreground } } });
      await harness.restart().revert();
      expect(harness.settings.get(key)).toEqual({ rules: { keyword: "#222222" } });
    },
  );

  it("keeps dropped semantic paths and counts duplicate rules in the prepared journal across restart", async () => {
    const token = "editor.tokenColorCustomizations";
    const semantic = "editor.semanticTokenColorCustomizations";
    const rule = { scope: "keyword", settings: { foreground: "#11aabb" } };
    const original = {
      [token]: { textMateRules: [rule] },
      [semantic]: { rules: { keyword: { foreground: "#555555", italic: true } } },
    };
    const harness = createMemoryHarness(original);
    await harness.manager.applyLive({
      ...EMPTY_PAYLOAD,
      [token]: original[token],
      [semantic]: { rules: { keyword: { foreground: "#11aabb" } } },
    });
    let writes = 0;
    harness.setFailJournalWrite(() => (++writes > 1 ? new Error("commit unavailable") : null));
    await harness.manager.applyLive(
      {
        ...EMPTY_PAYLOAD,
        "workbench.colorCustomizations": { "editor.background": "#123456" },
      },
      { replaceColors: true },
    );
    expect(harness.getJournal()?.semanticEntries?.[0].path).toEqual([
      "rules",
      "keyword",
      "foreground",
    ]);
    harness.setFailJournalWrite(null);
    await harness.restart().revert();
    expect(Object.fromEntries(harness.settings)).toEqual(original);
  });

  it("does not claim to have reverted a color already replaced outside Studio", async () => {
    const key = "workbench.colorCustomizations";
    const harness = createMemoryHarness();
    await harness.manager.applyLive({
      ...EMPTY_PAYLOAD,
      [key]: { "editor.background": "#222233" },
    });
    const replacement = { "editor.background": "#554433" };
    harness.settings.set(key, replacement);
    expect(await harness.manager.revert()).toEqual({ reverted: false });
    expect(harness.settings.get(key)).toEqual(replacement);
    expect(harness.getJournal()).toBeNull();
  });

  it("updates persisted journal on every later live key addition so restart recovery restores all keys", async () => {
    const harness = createMemoryHarness({
      "workbench.colorCustomizations": { "editor.background": "#111111" },
    });

    await harness.manager.applyLive({
      ...EMPTY_PAYLOAD,
      "workbench.colorCustomizations": { "editor.background": "#222222" },
    });
    await harness.manager.applyLive({
      ...EMPTY_PAYLOAD,
      "workbench.colorCustomizations": { "editor.selectionBackground": "#334455" },
    });

    const persistedJournal = harness.getJournal();
    expect(persistedJournal?.workbench["editor.background"]).toEqual({
      existed: true,
      value: "#111111",
      appliedValue: "#222222",
    });
    expect(persistedJournal?.workbench["editor.selectionBackground"]).toEqual({
      existed: false,
      appliedValue: "#334455",
    });

    // Simulate second host process loading from persisted journal.
    const secondHostManager = createSettingsTransactionManager({
      settingsStore: {
        inspectGlobal: (key) =>
          harness.settings.has(key)
            ? { existed: true, value: deepClone(harness.settings.get(key)) }
            : { existed: false },
        updateGlobal: async (key, value) => {
          if (value === undefined) harness.settings.delete(key);
          else harness.settings.set(key, deepClone(value));
        },
      },
      journalStore: {
        read: () => persistedJournal,
        write: async () => undefined,
      },
    });

    await secondHostManager.revert();
    expect(harness.settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#111111",
    });
  });

  it("removes only the staged TextMate rule when a failed token-only apply is later saved and retried", async () => {
    const key = "editor.tokenColorCustomizations";
    const original = { textMateRules: [{ scope: "comment", settings: { fontStyle: "italic" } }] };
    const harness = createMemoryHarness({ [key]: original });
    const payload = {
      ...EMPTY_PAYLOAD,
      [key]: {
        textMateRules: [
          { scope: ["keyword", "keyword.control"], settings: { foreground: "#69ce8c" } },
        ],
      },
    };
    let staged: unknown;
    harness.setOnSettingUpdate((root, value) => {
      if (staged) throw new Error("unsaved changes");
      expect(root).toBe(key);
      staged = value;
      throw new Error("EACCES");
    });
    const apply = () =>
      harness.manager.applyOverlay(payload, { colorsOnly: true, replaceColors: true });
    await expect(apply()).rejects.toThrow("EACCES");
    await expect(apply()).rejects.toThrow("unsaved changes");
    harness.settings.set(key, staged);
    harness.setOnSettingUpdate(null);
    await apply();
    expect(harness.settings.get(key)).toEqual(staged);
    await harness.restart().revert();
    expect(harness.settings.get(key)).toEqual(original);
  });

  it.each(["save", "discard", "discard and retry", "discard first"])(
    "keeps the user's rule on %s",
    async (decision) => {
      const key = "editor.tokenColorCustomizations";
      const rules = (foreground: string) => ({
        textMateRules: [{ scope: ["keyword"], settings: { foreground } }],
      });
      const original = rules(decision === "save" ? "#111111" : "#222222");
      const harness = createMemoryHarness({ [key]: original });
      const apply = (color: string) =>
        harness.manager.applyLive({ ...EMPTY_PAYLOAD, [key]: rules(color) });
      if (decision !== "discard first") await apply("#111111");
      let staged: unknown;
      harness.setOnSettingUpdate((_root, value) => {
        staged = value;
        throw new Error("EACCES");
      });
      await expect(apply("#222222")).rejects.toThrow("EACCES");
      if (decision === "save") harness.settings.set(key, staged);
      harness.setOnSettingUpdate(null);
      if (decision === "discard and retry") await apply("#333333");
      await harness.restart().revert();
      expect(harness.settings.get(key)).toEqual(original);
    },
  );

  it("recovers Pack chrome when a narrower settings write is discarded", async () => {
    const key = "workbench.colorCustomizations";
    const original = { "editor.background": "#111111", "sideBar.background": "#222222" };
    const harness = createMemoryHarness({ [key]: original });
    await harness.manager.applyLive({
      ...EMPTY_PAYLOAD,
      [key]: { "editor.background": "#aaaaaa", "sideBar.background": "#bbbbbb" },
    });
    harness.setOnSettingUpdate(() => {
      throw new Error("EACCES");
    });
    await expect(
      harness.manager.applyOverlay(
        { ...EMPTY_PAYLOAD, [key]: { "editor.background": "#cccccc" } },
        { colorsOnly: true },
      ),
    ).rejects.toThrow("EACCES");
    harness.setOnSettingUpdate(null);
    await harness.restart().revert();
    expect(harness.settings.get(key)).toEqual(original);
  });

  it("restores the last user colors after dirty settings, retries, manual edits and restarts", async () => {
    const action = fc.constantFrom(
      "deny",
      "same",
      "save",
      "discard",
      "apply",
      "live",
      "manual",
      "restart",
      "revert",
    );
    await fc.assert(
      fc.asyncProperty(fc.array(action, { minLength: 2, maxLength: 24 }), async (actions) => {
        const key = "workbench.colorCustomizations";
        const original = { "editor.background": "#202936", focusBorder: "#339f85" };
        const harness = createMemoryHarness({ [key]: original });
        let manager = harness.manager;
        let staged: Record<string, string> | undefined;
        let expected = original;
        let saved = original;
        let deny = false;
        harness.setOnSettingUpdate((root, value) => {
          expect(root).toBe(key);
          if (staged) throw new Error("unsaved changes");
          if (deny) {
            staged = value as Record<string, string>;
            throw new Error("EACCES");
          }
        });

        for (const step of actions) {
          if (step === "restart") manager = harness.restart();
          if (step === "same" && staged) {
            const disk = harness.settings.get(key) as Record<string, string>;
            await manager.applyLive({ ...EMPTY_PAYLOAD, [key]: disk });
          }
          if (step === "save" && staged) {
            harness.settings.set(key, staged);
            saved = expected;
            staged = undefined;
          }
          if (step === "discard") {
            staged = undefined;
            expected = saved;
          }
          if (step === "manual") {
            const edit = { "editor.background": "#abcdef", "sideBar.background": "#445566" };
            expected = { ...expected, ...edit };
            if (staged) Object.assign(staged, edit);
            else {
              Object.assign(harness.settings.get(key) as object, edit);
              saved = expected;
            }
          }
          if (step === "revert" && !staged) {
            await manager.revert();
            expect(harness.settings.get(key)).toEqual(expected);
          }
          if (step === "deny" || step === "apply" || step === "live") {
            deny = step === "deny";
            const payload = {
              ...EMPTY_PAYLOAD,
              [key]:
                step === "live"
                  ? { "editor.background": "#334455" }
                  : { "editor.background": "#121418", "editor.foreground": "#e6edf3" },
            };
            try {
              if (step === "live") await manager.applyLive(payload, { replaceColors: true });
              else await manager.applyOverlay(payload, { colorsOnly: true, replaceColors: true });
            } catch (error) {
              expect(String(error)).toMatch(/EACCES|unsaved changes/);
            } finally {
              deny = false;
            }
          }
        }
        if (staged) harness.settings.set(key, staged);
        staged = undefined;
        await harness.restart().revert();
        expect(harness.settings.get(key)).toEqual(expected);
        expect(harness.getJournal()).toBeNull();
      }),
      {
        numRuns: 400,
        examples: [
          [["deny", "same", "save", "restart", "revert"]],
          [["apply", "manual", "deny", "same"]],
          [["deny", "apply", "save", "restart", "apply", "revert"]],
          [["deny", "live", "manual", "save", "revert"]],
          [["deny", "discard", "apply", "manual", "live", "revert"]],
        ],
      },
    );
  });
});
