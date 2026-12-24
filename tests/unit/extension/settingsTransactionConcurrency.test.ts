import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { open, utimes } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  withProfileFileLock,
  writeFileAtomic,
} from "../../../extensions/vscode/src/host/atomicFile";
import { createStudioDraftStorage } from "../../../extensions/vscode/src/host/studioDraftStorage";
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
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";

const tempDirs: string[] = [];
const makeTempDir = (prefix: string) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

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

describe("Settings transaction durability and cross-window safety", () => {
  it("preserves concurrent unrelated workbench edits made while awaiting journal persistence", async () => {
    const settings = new Map<string, unknown>([
      ["workbench.colorCustomizations", { "editor.background": "#101010" }],
    ]);
    let journal: AppliedState | null = null;
    let injectedConcurrentEdit = false;

    const settingsStore: SettingsStore = {
      inspectGlobal: (key): GlobalInspection =>
        settings.has(key)
          ? { existed: true, value: deepClone(settings.get(key)) }
          : { existed: false },
      updateGlobal: async (key, value) => {
        if (value === undefined) settings.delete(key);
        else settings.set(key, deepClone(value));
      },
    };

    const journalStore: JournalStore = {
      read: () => (journal ? deepClone(journal) : null),
      write: async (next) => {
        if (!injectedConcurrentEdit && next) {
          injectedConcurrentEdit = true;
          // External edit lands while awaiting journal persistence.
          settings.set("workbench.colorCustomizations", {
            "editor.background": "#101010",
            "statusBar.background": "#0055aa",
          });
        }
        journal = next ? deepClone(next) : null;
      },
    };

    const manager = createSettingsTransactionManager({ settingsStore, journalStore });
    await manager.applyOverlay(
      {
        ...EMPTY_PAYLOAD,
        "workbench.colorCustomizations": { "editor.background": "#222222" },
      },
      { colorsOnly: true },
    );

    expect(settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#222222",
      "statusBar.background": "#0055aa",
    });

    await manager.revert();
    expect(settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#101010",
      "statusBar.background": "#0055aa",
    });
  });

  it("coordinates two already-open hosts via shared lock and reloads journal so Revert restores original #101010", async () => {
    const dir = makeTempDir("huefy-lock-");
    const lockPath = path.join(dir, "applied-state.lock");
    const settings = new Map<string, unknown>([
      ["workbench.colorCustomizations", { "editor.background": "#101010" }],
    ]);
    let sharedJournal: AppliedState | null = null;

    const makeHost = () =>
      createSettingsTransactionManager({
        settingsStore: {
          inspectGlobal: (key) =>
            settings.has(key)
              ? { existed: true, value: deepClone(settings.get(key)) }
              : { existed: false },
          updateGlobal: async (key, value) => {
            if (value === undefined) settings.delete(key);
            else settings.set(key, deepClone(value));
          },
        },
        journalStore: {
          read: () => (sharedJournal ? deepClone(sharedJournal) : null),
          write: async (next) => {
            sharedJournal = next ? deepClone(next) : null;
          },
        },
        withLock: (op) => withProfileFileLock(lockPath, op),
      });

    // Both windows are open before any apply happens.
    const hostA = makeHost();
    const hostB = makeHost();

    await hostA.applyLive({
      ...EMPTY_PAYLOAD,
      "workbench.colorCustomizations": { "editor.background": "#222222" },
    });
    await hostB.applyLive({
      ...EMPTY_PAYLOAD,
      "workbench.colorCustomizations": { "editor.background": "#333333" },
    });

    expect(settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#333333",
    });

    // A stale window must not erase a newer preview without another decision.
    await expect(hostA.revert()).rejects.toThrow(/another window/i);
    expect(settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#333333",
    });
    expect(hostA.getAppliedState()).toEqual(sharedJournal);

    // After restart, Revert must restore original #101010, NOT #222222.
    const restartedHost = makeHost();
    await restartedHost.revert();
    expect(settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#101010",
    });
    expect(sharedJournal).toBeNull();
  });

  it("reconciles last-committed vs pending applied values after interrupted second apply", async () => {
    const settings = new Map<string, unknown>([
      ["workbench.colorCustomizations", { "editor.background": "#101010" }],
    ]);
    let globalStateJournal: AppliedState | null = null;
    let failSecondMirror = false;

    const settingsStore: SettingsStore = {
      inspectGlobal: (key) =>
        settings.has(key)
          ? { existed: true, value: deepClone(settings.get(key)) }
          : { existed: false },
      updateGlobal: async (key, value) => {
        if (value === undefined) settings.delete(key);
        else settings.set(key, deepClone(value));
      },
    };

    const journalStore: JournalStore = {
      read: () => (globalStateJournal ? deepClone(globalStateJournal) : null),
      write: async (next) => {
        // Simulate partial persistence where globalState advanced to prepared state
        // before mirror rename threw.
        globalStateJournal = next ? deepClone(next) : null;
        if (failSecondMirror) {
          throw new Error("EPERM: simulated mirror rename failure");
        }
      },
    };

    const manager = createSettingsTransactionManager({ settingsStore, journalStore });
    await manager.applyLive({
      ...EMPTY_PAYLOAD,
      "workbench.colorCustomizations": { "editor.background": "#222222" },
    });

    failSecondMirror = true;
    await expect(
      manager.applyLive({
        ...EMPTY_PAYLOAD,
        "workbench.colorCustomizations": { "editor.background": "#333333" },
      }),
    ).rejects.toThrow("simulated mirror rename failure");

    // Settings stayed at #222222 while prepared journal carries both appliedValue (#222222) and pending (#333333).
    expect(settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#222222",
    });

    // After restart, Revert must recognize #222222 and restore #101010.
    failSecondMirror = false;
    const restarted = createSettingsTransactionManager({ settingsStore, journalStore });
    await restarted.revert();
    expect(settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#101010",
    });
    expect(globalStateJournal).toBeNull();
  });

  it("retries transient Windows EPERM rename failures in writeFileAtomic and cleans up temp files on terminal failure", async () => {
    const dir = makeTempDir("huefy-atomic-");
    const target = path.join(dir, "state.json");
    let attempts = 0;

    await writeFileAtomic(target, '{"ok":true}\n', {
      retryDelaysMs: [1, 1, 1],
      renameFn: async (from, to) => {
        attempts += 1;
        if (attempts < 3) {
          const err = new Error("busy") as NodeJS.ErrnoException;
          err.code = "EPERM";
          throw err;
        }
        const { rename } = await import("node:fs/promises");
        await rename(from, to);
      },
    });
    expect(attempts).toBe(3);
    expect(readFileSync(target, "utf8")).toBe('{"ok":true}\n');

    await expect(
      writeFileAtomic(path.join(dir, "fail.json"), '{"bad":true}\n', {
        retryDelaysMs: [1],
        renameFn: async () => {
          const err = new Error("fatal") as NodeJS.ErrnoException;
          err.code = "EROFS";
          throw err;
        },
      }),
    ).rejects.toThrow("fatal");
    expect(existsSync(path.join(dir, "fail.json"))).toBe(false);
  });

  it("replanning a second drifted root preserves already-completed workbench backup and survives a second concurrent edit", async () => {
    const settings = new Map<string, unknown>([
      ["workbench.colorCustomizations", { "editor.background": "#101010" }],
      ["editor.tokenColorCustomizations", { comments: "#555555" }],
    ]);
    let journal: AppliedState | null = null;
    let journalWrites = 0;

    const settingsStore: SettingsStore = {
      inspectGlobal: (key): GlobalInspection =>
        settings.has(key)
          ? { existed: true, value: deepClone(settings.get(key)) }
          : { existed: false },
      updateGlobal: async (key, value) => {
        if (value === undefined) settings.delete(key);
        else settings.set(key, deepClone(value));
        // After workbench write lands, inject a concurrent unrelated edit on token root.
        if (
          key === "workbench.colorCustomizations" &&
          (value as Record<string, unknown>)?.["editor.background"] === "#222222"
        ) {
          settings.set("editor.tokenColorCustomizations", {
            comments: "#666666",
            strings: "#99aa88",
          });
        }
      },
    };

    const journalStore: JournalStore = {
      read: () => (journal ? deepClone(journal) : null),
      write: async (next) => {
        journalWrites += 1;
        // On the replanning journal write for token root, inject a second concurrent edit.
        if (journalWrites === 2) {
          settings.set("editor.tokenColorCustomizations", {
            comments: "#666666",
            strings: "#99aa88",
            numbers: "#ffaa00",
          });
        }
        journal = next ? deepClone(next) : null;
      },
    };

    const manager = createSettingsTransactionManager({ settingsStore, journalStore });
    await manager.applyOverlay(
      {
        ...EMPTY_PAYLOAD,
        "workbench.colorCustomizations": { "editor.background": "#222222" },
        "editor.tokenColorCustomizations": { comments: "#334455" },
      },
      { colorsOnly: true },
    );

    // Concurrent edits (strings, numbers) were preserved and workbench backup stayed #101010.
    expect(settings.get("editor.tokenColorCustomizations")).toEqual({
      comments: "#334455",
      strings: "#99aa88",
      numbers: "#ffaa00",
    });

    await manager.revert();
    expect(settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#101010",
    });
    expect(settings.get("editor.tokenColorCustomizations")).toEqual({
      comments: "#666666",
      strings: "#99aa88",
      numbers: "#ffaa00",
    });
  });

  it("reconciles pending applied values across consecutive interrupted transactions so Revert restores original #101010", async () => {
    const settings = new Map<string, unknown>([
      ["workbench.colorCustomizations", { "editor.background": "#101010" }],
    ]);
    let journal: AppliedState | null = null;
    let failOnJournalWriteCount: number | null = null;
    let journalWriteCalls = 0;

    const settingsStore: SettingsStore = {
      inspectGlobal: (key) =>
        settings.has(key)
          ? { existed: true, value: deepClone(settings.get(key)) }
          : { existed: false },
      updateGlobal: async (key, value) => {
        if (value === undefined) settings.delete(key);
        else settings.set(key, deepClone(value));
      },
    };

    const journalStore: JournalStore = {
      read: () => (journal ? deepClone(journal) : null),
      write: async (next) => {
        journalWriteCalls += 1;
        if (failOnJournalWriteCount === journalWriteCalls) {
          throw new Error("simulated journal failure");
        }
        journal = next ? deepClone(next) : null;
      },
    };

    const manager = createSettingsTransactionManager({ settingsStore, journalStore });
    // Step 1: commit #222222 (journal calls 1 & 2).
    await manager.applyLive({
      ...EMPTY_PAYLOAD,
      "workbench.colorCustomizations": { "editor.background": "#222222" },
    });

    // Step 2: apply #333333 succeeds in settings, but final commit journal write (call 4) fails.
    failOnJournalWriteCount = journalWriteCalls + 2;
    await manager.applyLive({
      ...EMPTY_PAYLOAD,
      "workbench.colorCustomizations": { "editor.background": "#333333" },
    });
    expect(settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#333333",
    });

    // Step 3: apply #444444 fails during prepare (call 5) before writing #444444.
    failOnJournalWriteCount = journalWriteCalls + 1;
    await expect(
      manager.applyLive({
        ...EMPTY_PAYLOAD,
        "workbench.colorCustomizations": { "editor.background": "#444444" },
      }),
    ).rejects.toThrow("simulated journal failure");
    expect(settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#333333",
    });

    // Step 4: restart and Revert MUST restore original #101010.
    failOnJournalWriteCount = null;
    const restarted = createSettingsTransactionManager({ settingsStore, journalStore });
    await restarted.revert();
    expect(settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#101010",
    });
    expect(journal).toBeNull();
  });

  it("drops unlanded pending-only backup entry so later Revert preserves external background edit", async () => {
    const settings = new Map<string, unknown>([
      ["workbench.colorCustomizations", { "editor.background": "#101010" }],
      ["editor.tokenColorCustomizations", { keywords: "#444444" }],
    ]);
    // Simulate a crashed first apply where prepare wrote pendingAppliedValue #222222
    // for editor.background (original #101010), before settings write ever landed.
    let journal: AppliedState | null = {
      workbench: {
        "editor.background": {
          existed: true,
          value: "#101010",
          pendingAppliedValue: "#222222",
        },
      },
      token: {},
      semantic: {},
      settings: {},
      colorTheme: null,
    };

    // User externally edits editor.background to #abcdef before restarting Huefy.
    settings.set("workbench.colorCustomizations", { "editor.background": "#abcdef" });

    const settingsStore: SettingsStore = {
      inspectGlobal: (key): GlobalInspection =>
        settings.has(key)
          ? { existed: true, value: deepClone(settings.get(key)) }
          : { existed: false },
      updateGlobal: async (key, value) => {
        if (value === undefined) settings.delete(key);
        else settings.set(key, deepClone(value));
      },
    };
    const journalStore: JournalStore = {
      read: () => (journal ? deepClone(journal) : null),
      write: async (next) => {
        journal = next ? deepClone(next) : null;
      },
    };

    const manager = createSettingsTransactionManager({ settingsStore, journalStore });

    // Apply an unrelated token color (keywords).
    await manager.applyOverlay(
      {
        ...EMPTY_PAYLOAD,
        "editor.tokenColorCustomizations": { keywords: "#ff00aa" },
      },
      { colorsOnly: true },
    );
    expect(settings.get("editor.tokenColorCustomizations")).toEqual({ keywords: "#ff00aa" });
    expect(settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#abcdef",
    });

    // Revert must restore keywords to #444444 and leave external #abcdef untouched.
    await manager.revert();
    expect(settings.get("editor.tokenColorCustomizations")).toEqual({ keywords: "#444444" });
    expect(settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#abcdef",
    });
    expect(journal).toBeNull();
  });
});

describe("Profile file lock ownership, deadlines, and stale takeover", () => {
  it("recovers a fresh lock left by a terminated host, but never takes one from a live host", async () => {
    const lockPath = path.join(makeTempDir("huefy-restart-"), "applied-state.lock");
    const child = spawnSync(process.execPath, ["--version"]);
    expect(child.status).toBe(0);
    const seed = (pid: number) =>
      writeFileSync(
        lockPath,
        JSON.stringify({ token: `${pid}-test`, pid, acquiredAt: Date.now() }),
      );
    const options = { timeoutMs: 300, staleMs: 15_000 };
    seed(child.pid);
    await expect(withProfileFileLock(lockPath, async () => "recovered", options)).resolves.toBe(
      "recovered",
    );
    seed(process.pid);
    await expect(withProfileFileLock(lockPath, async () => "never", options)).rejects.toThrow(
      "Timed out",
    );
    expect(JSON.parse(readFileSync(lockPath, "utf8")).pid).toBe(process.pid);
  });

  it("enforces deadline on repeated EPERM lock attempts and prevents stale holder from unlinking a new owner's lock", async () => {
    const dir = makeTempDir("huefy-lock-eperm-");
    const lockPath = path.join(dir, "applied-state.lock");

    // 1. Repeated EPERM must respect timeoutMs strictly.
    let fakeTime = 1000;
    await expect(
      withProfileFileLock(lockPath, async () => "never", {
        timeoutMs: 80,
        pollMs: 10,
        now: () => {
          fakeTime += 25;
          return fakeTime;
        },
        openFn: (async () => {
          const err = new Error("EPERM") as NodeJS.ErrnoException;
          err.code = "EPERM";
          throw err;
        }) as never,
      }),
    ).rejects.toThrow(/Timed out waiting for profile lock/);

    // 2. Ownership-verified release: if lock file was replaced by another token, original holder does NOT delete it.
    let holderBToken = "";
    await withProfileFileLock(
      lockPath,
      async () => {
        holderBToken = "other-holder-token";
        writeFileSync(
          lockPath,
          `${JSON.stringify({ token: holderBToken, pid: 99999, acquiredAt: Date.now() })}\n`,
          "utf8",
        );
      },
      { timeoutMs: 500, staleMs: 5000, heartbeatMs: 0 },
    );
    expect(existsSync(lockPath)).toBe(true);
    expect(JSON.parse(readFileSync(lockPath, "utf8")).token).toBe(holderBToken);
  });

  it("serializes stale lock takeover so exactly one winner runs at a time with no overlap", async () => {
    const dir = makeTempDir("huefy-lock-takeover-");
    const lockPath = path.join(dir, "profile.lock");

    // Seed an old stale lock file.
    writeFileSync(
      lockPath,
      JSON.stringify({ token: "crashed-owner", pid: 99999, acquiredAt: Date.now() - 60_000 }),
      "utf8",
    );
    const oldTime = new Date(Date.now() - 60_000);
    await utimes(lockPath, oldTime, oldTime);

    let activeCount = 0;
    let maxActive = 0;
    const order: string[] = [];

    const run = (label: string) =>
      withProfileFileLock(
        lockPath,
        async () => {
          activeCount += 1;
          maxActive = Math.max(maxActive, activeCount);
          order.push(`${label}:start`);
          await new Promise((resolve) => setTimeout(resolve, 40));
          order.push(`${label}:end`);
          activeCount -= 1;
        },
        { staleMs: 500, timeoutMs: 3000, pollMs: 10 },
      );

    await Promise.all([run("A"), run("B"), run("C")]);

    expect(maxActive).toBe(1);
    expect(order).toHaveLength(6);
    expect(existsSync(lockPath)).toBe(false);
    expect(existsSync(`${lockPath}.evict.guard`)).toBe(false);
  });

  it("releases a late lock acquired past deadline and rejects without running operation", async () => {
    const dir = makeTempDir("huefy-lock-deadline-");
    const lockPath = path.join(dir, "profile.lock");
    let nowMs = 1_000;
    let enteredOperation = false;

    const slowOpen: typeof open = async (target, flags, mode) => {
      const handle = await open(target, flags, mode);
      // Advance clock past deadline while acquisition is in progress.
      nowMs += 500;
      return handle;
    };

    await expect(
      withProfileFileLock(
        lockPath,
        async () => {
          enteredOperation = true;
          return "should-not-run";
        },
        {
          timeoutMs: 100,
          now: () => nowMs,
          openFn: slowOpen,
        },
      ),
    ).rejects.toThrow("Timed out waiting for profile lock");

    expect(enteredOperation).toBe(false);
    expect(existsSync(lockPath)).toBe(false);
  });

  it("aborts suspended StudioDraftStorage writer with conflict instead of overwriting rev 2", async () => {
    const dir = makeTempDir("huefy-lock-expiry-");
    let fakeNow = 100_000;
    const sharedState = new Map<string, unknown>();

    const makeTheme = (strColor: string) => {
      const t = cloneTheme(defaultTheme);
      t.tokens.string.color = strColor;
      return t;
    };

    // Seed rev 1
    const seeder = createStudioDraftStorage({
      getStore: () => ({
        get: (k) => sharedState.get(k),
        update: async (k, v) => {
          if (v === undefined) sharedState.delete(k);
          else sharedState.set(k, v);
        },
      }),
      getMirrorDir: () => dir,
      now: () => fakeNow,
      lockOptions: { staleMs: 15_000, timeoutMs: 2_000, heartbeatMs: 0, now: () => fakeNow },
    });
    const r1 = await seeder.saveDraft({
      version: 1,
      sourceTheme: defaultTheme,
      editingTheme: defaultTheme,
      updatedAt: fakeNow,
    });
    expect(r1.ok && r1.revision === 1).toBe(true);

    let writerBSaved = false;
    let releaseWriterA: (() => void) | null = null;
    const writerAPaused = new Promise<void>((resolve) => {
      releaseWriterA = resolve;
    });

    const writerB = createStudioDraftStorage({
      getStore: () => ({
        get: (k) => sharedState.get(k),
        update: async (k, v) => {
          if (v === undefined) sharedState.delete(k);
          else sharedState.set(k, v);
        },
      }),
      getMirrorDir: () => dir,
      now: () => fakeNow,
      lockOptions: { staleMs: 15_000, timeoutMs: 2_000, heartbeatMs: 0, now: () => fakeNow },
    });

    const lockPath = path.join(dir, "studio-draft.lock");
    const writerA = createStudioDraftStorage({
      getStore: () => ({
        get: (k) => sharedState.get(k),
        update: async (k, v) => {
          if (v === undefined) sharedState.delete(k);
          else sharedState.set(k, v);
        },
      }),
      getMirrorDir: () => dir,
      now: () => fakeNow,
      lockOptions: { staleMs: 15_000, timeoutMs: 2_000, heartbeatMs: 0, now: () => fakeNow },
    });

    // Directly verify lock lease ownership aborts suspended A once B evicts expired lock and saves rev 2.
    const suspendedResult = await withProfileFileLock(
      lockPath,
      async (leaseA) => {
        fakeNow += 15_125;
        const rB = await writerB.saveDraft({
          version: 1,
          sourceTheme: defaultTheme,
          editingTheme: makeTheme("#445566"),
          updatedAt: fakeNow,
          baseRevision: 1,
        });
        expect(rB.ok && rB.revision === 2).toBe(true);
        writerBSaved = true;
        releaseWriterA?.();
        await writerAPaused;
        return leaseA.isStillOwned();
      },
      { staleMs: 15_000, timeoutMs: 2_000, heartbeatMs: 0, now: () => fakeNow },
    );

    expect(writerBSaved).toBe(true);
    expect(suspendedResult).toBe(false);

    // If A now tries to save with stale baseRevision=1, it conflicts and B's #445566 remains intact.
    const rA = await writerA.saveDraft({
      version: 1,
      sourceTheme: defaultTheme,
      editingTheme: makeTheme("#999999"),
      updatedAt: fakeNow,
      baseRevision: 1,
    });
    expect(rA.ok).toBe(false);
    expect(!rA.ok && rA.conflict).toBe(true);

    const readBack = await writerB.readDraft();
    expect(readBack.ok && readBack.draft?.revision).toBe(2);
    expect(readBack.ok && readBack.draft?.editingTheme.tokens.string.color).toBe("#445566");
  });
});
