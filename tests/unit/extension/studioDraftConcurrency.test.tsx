import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioDraftStorage } from "../../../extensions/vscode/src/host/studioDraftStorage";
import { createWebviewMessageHandler } from "../../../extensions/vscode/src/host/messageHandler";
import { ExtensionStudio } from "../../../src/extension/ExtensionStudio";
import {
  createStudioDraftStore,
  MAX_STUDIO_SAVED_VARIANTS,
  type StudioDraftPayload,
  type StudioDraftTransport,
  type StudioDraftVariant,
} from "../../../src/extension/drafts/studioDraftStore";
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

const createMockDraftHarness = () => {
  let cached: unknown = null;
  const savedCalls: Array<{ draft: StudioDraftPayload; requestId: string }> = [];
  const restoreCalls: string[] = [];
  const snapshotCalls: string[] = [];
  let draftStateHandler: ((msg: unknown) => void) | null = null;
  let resultHandler: ((msg: unknown) => void) | null = null;
  let snapshotHandler: ((msg: unknown) => void) | null = null;

  const transport: StudioDraftTransport = {
    isAvailable: () => true,
    readCachedDraft: () => cached,
    writeCachedDraft: (draft) => {
      cached = draft === undefined ? null : JSON.parse(JSON.stringify(draft));
      return true;
    },
    requestStudioDraft: (requestId) => {
      restoreCalls.push(requestId);
      return true;
    },
    saveStudioDraft: (draft, requestId) => {
      savedCalls.push({
        draft: JSON.parse(JSON.stringify(draft)) as StudioDraftPayload,
        requestId,
      });
      return true;
    },
    clearStudioDraft: () => true,
    postApplyFineTune: () => true,
    postRevertTheme: () => true,
    postClearLiveApplyQueue: () => true,
    requestCurrentThemeSnapshot: (requestId) => {
      snapshotCalls.push(requestId);
      return true;
    },
    listInstalledThemes: () => true,
    loadInstalledTheme: () => true,
    subscribeResults: (handler) => {
      resultHandler = handler as (msg: unknown) => void;
      return () => undefined;
    },
    subscribeDraftState: (handler) => {
      draftStateHandler = handler as (msg: unknown) => void;
      return () => undefined;
    },
    subscribeSnapshot: (handler) => {
      snapshotHandler = handler as (msg: unknown) => void;
      return () => undefined;
    },
    subscribeInstalledThemes: () => () => undefined,
  };

  return {
    transport,
    getCached: () => cached,
    setCached: (next: unknown) => {
      cached = next;
    },
    savedCalls,
    restoreCalls,
    snapshotCalls,
    emitDraftState: (msg: unknown) => draftStateHandler?.(msg),
    emitResult: (msg: unknown) => resultHandler?.(msg),
    emitSnapshot: (msg: unknown) => snapshotHandler?.(msg),
  };
};

describe("Studio draft revision checks, pre-restore merge, and dirty-only pagehide", () => {
  const sampleDraft = {
    version: 1 as const,
    sourceTheme: cloneTheme(defaultTheme),
    editingTheme: cloneTheme(defaultTheme),
    savedVariants: [
      {
        id: "host-variant-1",
        name: "Host Variant",
        theme: cloneTheme(defaultTheme),
        updatedAt: 1000,
      },
    ],
    updatedAt: 1000,
  };

  it("assigns monotonic revisions and rejects stale baseRevision writes in studioDraftStorage", async () => {
    const dir = makeTempDir("huefy-draft-");
    const backing = new Map<string, unknown>();
    const storage = createStudioDraftStorage({
      getStore: () => ({
        get: (k) => backing.get(k),
        update: async (k, v) => {
          if (v === undefined) backing.delete(k);
          else backing.set(k, v);
        },
      }),
      getMirrorDir: () => dir,
    });

    const first = await storage.saveDraft({ ...sampleDraft, baseRevision: 0 });
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error("expected ok");
    expect(first.revision).toBe(1);

    const second = await storage.saveDraft({ ...sampleDraft, updatedAt: 2000, baseRevision: 1 });
    expect(second.ok).toBe(true);
    if (!second.ok) throw new Error("expected ok");
    expect(second.revision).toBe(2);

    // Stale window still holding revision 1 must be rejected without clobbering revision 2.
    const stale = await storage.saveDraft({
      ...sampleDraft,
      savedVariants: [],
      updatedAt: 1500,
      baseRevision: 1,
    });
    expect(stale.ok).toBe(false);
    if (stale.ok) throw new Error("expected conflict");
    expect(stale.conflict).toBe(true);
    expect(stale.currentRevision).toBe(2);

    const readBack = await storage.readDraft();
    expect(readBack.ok).toBe(true);
    if (readBack.ok) {
      expect(readBack.draft?.revision).toBe(2);
      expect(readBack.draft?.savedVariants).toHaveLength(1);
    }
  });

  it("retains cleared tombstone revision on studioDraftStorage", async () => {
    const dir = makeTempDir("huefy-draft-rev-");
    const backing = new Map<string, unknown>();
    const storage = createStudioDraftStorage({
      getStore: () => ({
        get: (k) => backing.get(k),
        update: async (k, v) => {
          if (v === undefined) backing.delete(k);
          else backing.set(k, v);
        },
      }),
      getMirrorDir: () => dir,
    });

    const draft = {
      version: 1 as const,
      sourceTheme: cloneTheme(defaultTheme),
      editingTheme: cloneTheme(defaultTheme),
      updatedAt: 1000,
    };
    const r1 = await storage.saveDraft({ ...draft, baseRevision: 0 });
    expect(r1.ok && r1.revision).toBe(1);
    const cleared = await storage.clearDraft();
    expect(cleared.ok && cleared.revision).toBe(2);

    // Stale baseRevision 0 must be rejected; baseRevision 2 succeeds at revision 3.
    const stale = await storage.saveDraft({ ...draft, baseRevision: 0 });
    expect(stale.ok).toBe(false);
    const fresh = await storage.saveDraft({ ...draft, baseRevision: 2 });
    expect(fresh.ok && fresh.revision).toBe(3);
  });

  it("merges restored host variants when user edits before restore completes and skips clean pagehide flush", () => {
    const h = createMockDraftHarness();
    const store = createStudioDraftStore({ transport: h.transport });
    store.start();

    // User edits before restore arrives.
    const edited = cloneTheme(defaultTheme);
    edited.tokens.keyword.color = "#123456";
    store.setEditingTheme(edited);

    // Host restore arrives with revision 3 and an existing saved variant.
    h.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: { ...sampleDraft, revision: 3 },
      hasAppliedState: false,
    });

    // Restored variant was merged instead of wiped, and save carries baseRevision=3.
    expect(store.getState().savedVariants.map((v) => v.id)).toContain("host-variant-1");
    expect(h.savedCalls).toHaveLength(1);
    expect((h.savedCalls[0].draft as { baseRevision?: number }).baseRevision).toBe(3);

    // Acknowledge save -> draft is now clean; pagehide must NOT send a redundant stale flush.
    h.emitResult({
      type: "studio-draft-result",
      requestId: h.savedCalls[0].requestId,
      ok: true,
      savedAt: 5000,
      revision: 4,
    });
    expect(store.persistDraftOnPageHide()).toBe(false);
    expect(h.savedCalls).toHaveLength(1);
  });

  it("replays only locally touched roles onto full restored host draft, coalesces rapid saves, and never flushes stale body on conflict", () => {
    const h = createMockDraftHarness();
    const store = createStudioDraftStore({ transport: h.transport });
    store.start();

    // User edits ONLY keyword before host restore arrives.
    const preRestoreEdit = cloneTheme(defaultTheme);
    preRestoreEdit.tokens.keyword.color = "#123456";
    store.setEditingTheme(preRestoreEdit);

    // Host restores a custom saved base with untouched string color #445566.
    const savedSource = cloneTheme(defaultTheme);
    savedSource.name = "My Saved Base";
    const savedEditing = cloneTheme(savedSource);
    savedEditing.tokens.string.color = "#445566";

    h.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: h.restoreCalls[0],
      draft: {
        version: 1,
        sourceLabel: "My Saved Base",
        sourceTheme: savedSource,
        editingTheme: savedEditing,
        savedVariants: [{ id: "v-host", name: "Host V", theme: savedEditing, updatedAt: 1000 }],
        updatedAt: 1000,
        revision: 3,
      },
      hasAppliedState: false,
    });

    // Restored source name and untouched string color #445566 are preserved, keyword edit is replayed.
    const snap = store.getState();
    expect(snap.source.label).toBe("My Saved Base");
    expect(snap.editing.theme.tokens.string.color).toBe("#445566");
    expect(snap.editing.theme.tokens.keyword.color).toBe("#123456");
    expect(h.savedCalls).toHaveLength(1);

    // Rapid edit while save is in-flight is coalesced (not dispatched concurrently with stale baseRevision=3).
    const rapidEdit = cloneTheme(store.getState().editing.theme);
    rapidEdit.tokens.function.color = "#654321";
    store.setEditingTheme(rapidEdit);
    expect(h.savedCalls).toHaveLength(1);

    // Host rejects save #1 with conflict (another window wrote revision 4).
    h.emitResult({
      type: "studio-draft-result",
      requestId: h.savedCalls[0].requestId,
      ok: false,
      conflict: true,
      currentRevision: 4,
      error: "Stale studio draft revision",
    });

    // Store must request a fresh reload (not blindly adopt rev 4) and pagehide must not overwrite rev 4.
    expect(h.restoreCalls.length).toBe(2);
    store.persistDraftOnPageHide();
    expect(h.savedCalls).toHaveLength(1);
  });
});

describe("Studio draft delta tracking, conflict reconciliation, and crash-safe cache", () => {
  it("preserves pre-hydration edit across failed restore followed by retryPersistence()", () => {
    const h = createMockDraftHarness();
    const store = createStudioDraftStore({ transport: h.transport });
    store.start();

    store.setTokenColor("keyword", "#123456");
    expect(store.getState().editing.theme.tokens.keyword.color).toBe("#123456");

    h.emitDraftState({
      type: "studio-draft-state",
      ok: false,
      requestId: h.restoreCalls[0],
      error: "host disk busy",
    });
    expect(store.getState().draftPersistence.failedAction).toBe("restore");

    store.retryPersistence();
    const hostSource = cloneTheme(defaultTheme);
    hostSource.name = "Host Base";
    const hostEditing = cloneTheme(hostSource);
    hostEditing.tokens.string.color = "#445566";

    h.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: h.restoreCalls[1],
      draft: {
        version: 1,
        sourceLabel: "Host Base",
        sourceTheme: hostSource,
        editingTheme: hostEditing,
        updatedAt: 2000,
        revision: 2,
      },
      hasAppliedState: false,
    });

    expect(store.getState().editing.theme.tokens.keyword.color).toBe("#123456");
    expect(store.getState().editing.theme.tokens.string.color).toBe("#445566");
    expect(h.savedCalls).toHaveLength(1);
    expect(h.savedCalls[0].draft.editingTheme.tokens.keyword.color).toBe("#123456");
  });

  it("preserves other window's color edits on variant-only conflict and preserves source replacement across conflict", () => {
    const h = createMockDraftHarness();
    const store = createStudioDraftStore({ transport: h.transport });
    store.start();

    const baseTheme = cloneTheme(defaultTheme);
    h.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: h.restoreCalls[0],
      draft: {
        version: 1,
        sourceLabel: "Base",
        sourceTheme: baseTheme,
        editingTheme: baseTheme,
        updatedAt: 1000,
        revision: 1,
      },
      hasAppliedState: false,
    });

    // Step 1: Window A edits string to #111111 and gets ACK.
    store.setTokenColor("string", "#111111");
    h.emitResult({
      type: "studio-draft-result",
      ok: true,
      requestId: h.savedCalls[0].requestId,
      revision: 2,
      savedAt: 1100,
    });

    // Step 2: Window A saves ONLY a variant (no new color edit).
    const savedV = store.saveVariant("My Variant A");
    expect(h.savedCalls).toHaveLength(2);

    // Host rejects with conflict because Window B changed string to #999999 at rev 3.
    h.emitResult({
      type: "studio-draft-result",
      ok: false,
      conflict: true,
      requestId: h.savedCalls[1].requestId,
      error: "revision mismatch",
    });

    const hostRev3 = cloneTheme(baseTheme);
    hostRev3.tokens.string.color = "#999999";
    h.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: h.restoreCalls[1],
      draft: {
        version: 1,
        sourceLabel: "Base",
        sourceTheme: baseTheme,
        editingTheme: hostRev3,
        updatedAt: 1200,
        revision: 3,
      },
      hasAppliedState: false,
    });

    expect(store.getState().editing.theme.tokens.string.color).toBe("#999999");
    expect(store.getState().savedVariants.map((v) => v.id)).toContain(savedV.id);

    h.emitResult({
      type: "studio-draft-result",
      ok: true,
      requestId: h.savedCalls[2].requestId,
      revision: 4,
      savedAt: 1300,
    });

    // Step 3: Window A imports a brand-new source via snapshot, then hits conflict.
    store.requestActiveThemeSnapshot();
    h.emitSnapshot({
      type: "current-theme-snapshot",
      requestId: h.snapshotCalls[0],
      themeId: "imported-fresh",
      payload: {
        name: "Fresh Imported",
        colors: { "editor.background": "#0a0b0c", "editor.foreground": "#f0f1f2" },
      },
    });
    expect(h.savedCalls).toHaveLength(4);

    h.emitResult({
      type: "studio-draft-result",
      ok: false,
      conflict: true,
      requestId: h.savedCalls[3].requestId,
      error: "revision mismatch",
    });
    h.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: h.restoreCalls[2],
      draft: {
        version: 1,
        sourceLabel: "Base",
        sourceTheme: baseTheme,
        editingTheme: hostRev3,
        updatedAt: 1400,
        revision: 5,
      },
      hasAppliedState: false,
    });

    expect(store.getState().source.label).toBe("Fresh Imported");
    expect(store.getState().source.theme.ui.background).toBe("#0a0b0c");
  });

  it("preserves other window's replacement at 10-variant cap and never resurrects deleted variants", () => {
    const h = createMockDraftHarness();
    const store = createStudioDraftStore({ transport: h.transport });
    store.start();

    const makeVariant = (id: string, name: string): StudioDraftVariant => ({
      id,
      name,
      theme: cloneTheme(defaultTheme),
      updatedAt: 1000,
    });

    const initialTen = Array.from({ length: MAX_STUDIO_SAVED_VARIANTS }, (_, idx) =>
      makeVariant(`v-${idx + 1}`, `Variant ${idx + 1}`),
    );

    h.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: h.restoreCalls[0],
      draft: {
        version: 1,
        sourceTheme: cloneTheme(defaultTheme),
        editingTheme: cloneTheme(defaultTheme),
        savedVariants: initialTen,
        updatedAt: 1000,
        revision: 1,
      },
      hasAppliedState: false,
    });

    // Window A edits ONLY keyword (no variant changes).
    store.setTokenColor("keyword", "#abcdef");
    h.emitResult({
      type: "studio-draft-result",
      ok: false,
      conflict: true,
      requestId: h.savedCalls[0].requestId,
    });

    // Meanwhile Window B deleted v-10 and added v-new-from-B (still 10 variants on host).
    const hostVariantsAfterB = [
      makeVariant("v-new-from-B", "New From B"),
      ...initialTen.slice(0, MAX_STUDIO_SAVED_VARIANTS - 1),
    ];

    h.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: h.restoreCalls[1],
      draft: {
        version: 1,
        sourceTheme: cloneTheme(defaultTheme),
        editingTheme: cloneTheme(defaultTheme),
        savedVariants: hostVariantsAfterB,
        updatedAt: 2000,
        revision: 2,
      },
      hasAppliedState: false,
    });

    const ids = store.getState().savedVariants.map((v) => v.id);
    expect(ids).toHaveLength(MAX_STUDIO_SAVED_VARIANTS);
    expect(ids).toContain("v-new-from-B");
    expect(ids).not.toContain("v-10");
    expect(store.getState().editing.theme.tokens.keyword.color).toBe("#abcdef");
  });

  it("recovers coalesced edits cached during in-flight save across panel close and reopen", () => {
    const h1 = createMockDraftHarness();
    const store1 = createStudioDraftStore({ transport: h1.transport });
    store1.start();

    h1.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: h1.restoreCalls[0],
      draft: {
        version: 1,
        sourceTheme: cloneTheme(defaultTheme),
        editingTheme: cloneTheme(defaultTheme),
        updatedAt: 1000,
        revision: 1,
      },
      hasAppliedState: false,
    });

    // Save 1 is dispatched and stays in-flight (keyword = #112233).
    store1.setTokenColor("keyword", "#112233");
    expect(h1.savedCalls).toHaveLength(1);
    const save1Body = h1.savedCalls[0].draft;

    // Edit 2 (string = #445566) is coalesced into webview cache while Save 1 is in-flight.
    store1.setTokenColor("string", "#445566");
    expect(h1.savedCalls).toHaveLength(1);

    // Panel closes (pagehide) before Save 1 ACK reaches store1; Save 1 landed on host.
    store1.persistDraftOnPageHide();
    const persistedCache = h1.getCached();
    store1.dispose();

    // New panel opens reading the same webview cache.
    const h2 = createMockDraftHarness();
    h2.setCached(persistedCache);
    const store2 = createStudioDraftStore({ transport: h2.transport });
    store2.start();

    // Host returns Save 1 (which has keyword=#112233, but NOT string=#445566).
    h2.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: h2.restoreCalls[0],
      draft: {
        ...save1Body,
        revision: 2,
      },
      hasAppliedState: false,
    });

    expect(store2.getState().editing.theme.tokens.keyword.color).toBe("#112233");
    expect(store2.getState().editing.theme.tokens.string.color).toBe("#445566");
    expect(h2.savedCalls).toHaveLength(1);
    expect(h2.savedCalls[0].draft.editingTheme.tokens.string.color).toBe("#445566");
    // Host save payload must never leak internal __pendingDelta metadata.
    expect("__pendingDelta" in (h2.savedCalls[0].draft as Record<string, unknown>)).toBe(false);
  });

  it("preserves all 10 persisted variants and surfaces capacity conflict instead of dropping oldest variant", () => {
    const h = createMockDraftHarness();
    const makeV = (id: string, name: string): StudioDraftVariant => ({
      id,
      name,
      theme: cloneTheme(defaultTheme),
      updatedAt: 1000,
    });
    const initialNine = Array.from({ length: MAX_STUDIO_SAVED_VARIANTS - 1 }, (_, i) =>
      makeV(`v-${i + 1}`, `Variant ${i + 1}`),
    );

    const store = createStudioDraftStore({ transport: h.transport });
    store.start();
    h.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: h.restoreCalls[0],
      draft: {
        version: 1,
        sourceTheme: cloneTheme(defaultTheme),
        editingTheme: cloneTheme(defaultTheme),
        savedVariants: initialNine,
        updatedAt: 1000,
        revision: 1,
      },
      hasAppliedState: false,
    });

    // Window A adds a 10th variant locally, but Window B beat it to rev 2 with its own 10th variant.
    store.saveVariant("Window A Variant");
    expect(h.savedCalls).toHaveLength(1);

    h.emitResult({
      type: "studio-draft-result",
      ok: false,
      conflict: true,
      requestId: h.savedCalls[0].requestId,
    });

    const hostRev2Variants = [makeV("v-from-B", "Window B Variant"), ...initialNine];
    h.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: h.restoreCalls[1],
      draft: {
        version: 1,
        sourceTheme: cloneTheme(defaultTheme),
        editingTheme: cloneTheme(defaultTheme),
        savedVariants: hostRev2Variants,
        updatedAt: 2000,
        revision: 2,
      },
      hasAppliedState: false,
    });

    const ids = store.getState().savedVariants.map((v) => v.id);
    expect(ids).toHaveLength(MAX_STUDIO_SAVED_VARIANTS);
    expect(ids).toContain("v-9");
    expect(ids).toContain("v-from-B");
    expect(store.getState().draftPersistence.status).toBe("error");
    expect(store.getState().draftPersistence.lastError).toMatch(/maximum of 10 saved variants/i);
    expect(h.savedCalls).toHaveLength(1);
  });

  it("ignores live-sync snapshots while explicit import save is in-flight and preserves imported source on conflict", () => {
    const h = createMockDraftHarness();
    const store = createStudioDraftStore({ transport: h.transport });
    store.start();
    h.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: h.restoreCalls[0],
      draft: {
        version: 1,
        sourceTheme: cloneTheme(defaultTheme),
        editingTheme: cloneTheme(defaultTheme),
        updatedAt: 1000,
        revision: 1,
      },
      hasAppliedState: false,
    });

    // User triggers explicit import (#0a0b0c) -> save starts (still in-flight).
    store.requestActiveThemeSnapshot();
    h.emitSnapshot({
      type: "current-theme-snapshot",
      requestId: h.snapshotCalls[0],
      themeId: "explicit-import",
      payload: {
        name: "Explicit Import",
        colors: { "editor.background": "#0a0b0c", "editor.foreground": "#f0f1f2" },
      },
    });
    expect(store.getState().source.theme.ui.background).toBe("#0a0b0c");

    // Incoming live-sync (#111122) arrives while explicit import save is still in-flight.
    h.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 5,
      themeId: "active-live",
      payload: {
        name: "Active Live Theme",
        colors: { "editor.background": "#111122", "editor.foreground": "#e0e0e0" },
      },
    });

    expect(store.getState().source.theme.ui.background).toBe("#0a0b0c");

    // Even if the import save hits a conflict and reconciles, #0a0b0c still wins.
    h.emitResult({
      type: "studio-draft-result",
      ok: false,
      conflict: true,
      requestId: h.savedCalls[0].requestId,
    });
    h.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: h.restoreCalls[1],
      draft: {
        version: 1,
        sourceTheme: cloneTheme(defaultTheme),
        editingTheme: cloneTheme(defaultTheme),
        updatedAt: 2000,
        revision: 2,
      },
      hasAppliedState: false,
    });

    expect(store.getState().source.theme.ui.background).toBe("#0a0b0c");
    expect(h.savedCalls[1].draft.sourceTheme.ui.background).toBe("#0a0b0c");
  });

  it("produces distinct variant IDs across independent stores at identical timestamps", () => {
    const makeTransport = (): StudioDraftTransport => ({
      isAvailable: () => false,
      readCachedDraft: () => null,
      writeCachedDraft: () => true,
      requestStudioDraft: () => false,
      saveStudioDraft: () => false,
      clearStudioDraft: () => false,
      postApplyFineTune: () => false,
      postRevertTheme: () => false,
      postClearLiveApplyQueue: () => false,
      requestCurrentThemeSnapshot: () => false,
      listInstalledThemes: () => false,
      loadInstalledTheme: () => false,
      subscribeResults: () => () => undefined,
      subscribeDraftState: () => () => undefined,
      subscribeSnapshot: () => () => undefined,
      subscribeInstalledThemes: () => () => undefined,
    });

    const fixedNow = () => 1_700_000_000_000;
    const storeA = createStudioDraftStore({ transport: makeTransport(), now: fixedNow });
    const storeB = createStudioDraftStore({ transport: makeTransport(), now: fixedNow });
    storeA.start();
    storeB.start();

    const vA = storeA.saveVariant("Same Ms");
    const vB = storeB.saveVariant("Same Ms");
    expect(vA.id).not.toBe(vB.id);
  });

  it("renders capacity-rejection message with Dismiss instead of Retry in ExtensionStudio", () => {
    const h = createMockDraftHarness();
    const makeV = (id: string, name: string): StudioDraftVariant => ({
      id,
      name,
      theme: cloneTheme(defaultTheme),
      updatedAt: 1000,
    });
    const initialNine = Array.from({ length: MAX_STUDIO_SAVED_VARIANTS - 1 }, (_, i) =>
      makeV(`v-${i + 1}`, `Variant ${i + 1}`),
    );

    const store = createStudioDraftStore({ transport: h.transport });
    store.start();
    h.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: h.restoreCalls[0],
      draft: {
        version: 1,
        sourceTheme: cloneTheme(defaultTheme),
        editingTheme: cloneTheme(defaultTheme),
        savedVariants: initialNine,
        updatedAt: 1000,
        revision: 1,
      },
      hasAppliedState: false,
    });

    store.saveVariant("Rejected Variant");
    h.emitResult({
      type: "studio-draft-result",
      ok: false,
      conflict: true,
      requestId: h.savedCalls[0].requestId,
    });
    h.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: h.restoreCalls[1],
      draft: {
        version: 1,
        sourceTheme: cloneTheme(defaultTheme),
        editingTheme: cloneTheme(defaultTheme),
        savedVariants: [makeV("v-B", "Host B"), ...initialNine],
        updatedAt: 2000,
        revision: 2,
      },
      hasAppliedState: false,
    });

    // retryPersistence() must not falsely re-save or clear capacity error.
    expect(store.retryPersistence()).toEqual({ sent: false });
    expect(store.getState().draftPersistence.status).toBe("error");

    const html = renderToStaticMarkup(
      React.createElement(ExtensionStudio, {
        draftStore: store,
      }),
    );
    expect(html).toContain("maximum of 10 saved variants");
    expect(html).toContain("Dismiss");
    expect(html).not.toContain("Could not save draft");
    expect(html).not.toContain(">Retry<");

    store.dismissPersistenceError();
    expect(store.getState().draftPersistence.lastError).toBeNull();
    expect(h.savedCalls).toHaveLength(1);
  });
});

describe("Durable host-side draft recovery across panel close and timeouts", () => {
  it("persists coalesced Edit 2 via host afterRequestId chain even when webview state is empty", async () => {
    const dir = makeTempDir("huefy-host-chain-");
    const globalStoreMap = new Map<string, unknown>();

    let releaseSave1: (() => void) | null = null;
    const save1Gate = new Promise<void>((resolve) => {
      releaseSave1 = resolve;
    });
    let updateCount = 0;

    const storage = createStudioDraftStorage({
      getStore: () => ({
        get: (k) => globalStoreMap.get(k),
        update: async (k, v) => {
          updateCount += 1;
          if (updateCount === 2) {
            await save1Gate;
          }
          if (v === undefined) globalStoreMap.delete(k);
          else globalStoreMap.set(k, v);
        },
      }),
      getMirrorDir: () => dir,
    });

    await storage.saveDraft({
      version: 1,
      sourceTheme: defaultTheme,
      editingTheme: defaultTheme,
      updatedAt: 1000,
    });

    let panel1Closed = false;
    let panel1DraftStateHandler: ((msg: unknown) => void) | null = null;
    let panel1ResultHandler: ((msg: unknown) => void) | null = null;
    const hostPromises: Promise<void>[] = [];

    const handler1 = createWebviewMessageHandler({
      applyThemePayloadByMode: async () => undefined,
      applyLiveThemePayload: async () => undefined,
      revertTheme: async () => undefined,
      postCurrentThemeSnapshot: async () => undefined,
      postInstalledThemes: async () => undefined,
      postInstalledThemeSnapshot: async () => undefined,
      studioDraftStorage: storage,
      hasAppliedState: () => false,
      copyText: async () => undefined,
      postToPanel: async (msg) => {
        if (panel1Closed) return;
        const m = msg as { type?: string };
        if (m.type === "studio-draft-state") panel1DraftStateHandler?.(msg);
        if (m.type === "studio-draft-result") panel1ResultHandler?.(msg);
      },
      flushPendingApplyRecipe: async () => undefined,
    });

    const transport1: StudioDraftTransport = {
      isAvailable: () => true,
      readCachedDraft: () => null,
      writeCachedDraft: () => true,
      requestStudioDraft: (requestId) => {
        hostPromises.push(handler1.handleMessage({ type: "request-studio-draft", requestId }));
        return true;
      },
      saveStudioDraft: (draft, requestId) => {
        hostPromises.push(handler1.handleMessage({ type: "save-studio-draft", draft, requestId }));
        return true;
      },
      clearStudioDraft: () => true,
      postApplyFineTune: () => true,
      postRevertTheme: () => true,
      postClearLiveApplyQueue: () => true,
      requestCurrentThemeSnapshot: () => true,
      listInstalledThemes: () => true,
      loadInstalledTheme: () => true,
      subscribeResults: (h) => {
        panel1ResultHandler = h as (msg: unknown) => void;
        return () => undefined;
      },
      subscribeDraftState: (h) => {
        panel1DraftStateHandler = h as (msg: unknown) => void;
        return () => undefined;
      },
      subscribeSnapshot: () => () => undefined,
      subscribeInstalledThemes: () => () => undefined,
    };

    const store1 = createStudioDraftStore({ transport: transport1 });
    store1.start();
    await Promise.all(hostPromises.splice(0));
    expect(store1.getState().draftPersistence.hydrated).toBe(true);

    store1.setTokenColor("keyword", "#112233");
    store1.setTokenColor("string", "#445566");

    store1.persistDraftOnPageHide();
    panel1Closed = true;
    store1.dispose();

    releaseSave1?.();
    await Promise.all(hostPromises.splice(0));

    let panel2DraftStateHandler: ((msg: unknown) => void) | null = null;
    const handler2 = createWebviewMessageHandler({
      applyThemePayloadByMode: async () => undefined,
      applyLiveThemePayload: async () => undefined,
      revertTheme: async () => undefined,
      postCurrentThemeSnapshot: async () => undefined,
      postInstalledThemes: async () => undefined,
      postInstalledThemeSnapshot: async () => undefined,
      studioDraftStorage: storage,
      hasAppliedState: () => false,
      copyText: async () => undefined,
      postToPanel: async (msg) => {
        if ((msg as { type?: string }).type === "studio-draft-state") {
          panel2DraftStateHandler?.(msg);
        }
      },
      flushPendingApplyRecipe: async () => undefined,
    });

    const p2Promises: Promise<void>[] = [];
    const transport2: StudioDraftTransport = {
      ...transport1,
      readCachedDraft: () => null,
      requestStudioDraft: (requestId) => {
        p2Promises.push(handler2.handleMessage({ type: "request-studio-draft", requestId }));
        return true;
      },
      subscribeDraftState: (h) => {
        panel2DraftStateHandler = h as (msg: unknown) => void;
        return () => undefined;
      },
      subscribeResults: () => () => undefined,
    };

    const store2 = createStudioDraftStore({ transport: transport2 });
    store2.start();
    await Promise.all(p2Promises);

    expect(store2.getState().editing.theme.tokens.keyword.color).toBe("#112233");
    expect(store2.getState().editing.theme.tokens.string.color).toBe("#445566");
  });

  it("preserves chained Edit 2 after 8s client timeout and ensures reopened panel awaits queued pagehide save", async () => {
    vi.useFakeTimers();
    const dir = makeTempDir("huefy-host-timeout-");
    const globalStoreMap = new Map<string, unknown>();

    let releaseSave1: (() => void) | null = null;
    const save1Gate = new Promise<void>((resolve) => {
      releaseSave1 = resolve;
    });
    let updateCount = 0;

    const storage = createStudioDraftStorage({
      getStore: () => ({
        get: (k) => globalStoreMap.get(k),
        update: async (k, v) => {
          updateCount += 1;
          if (updateCount === 2) {
            await save1Gate;
          }
          if (v === undefined) globalStoreMap.delete(k);
          else globalStoreMap.set(k, v);
        },
      }),
      getMirrorDir: () => dir,
    });

    await storage.saveDraft({
      version: 1,
      sourceTheme: defaultTheme,
      editingTheme: defaultTheme,
      updatedAt: 1000,
    });

    let p1DraftState: ((msg: unknown) => void) | null = null;
    let p1Result: ((msg: unknown) => void) | null = null;
    let p1Closed = false;
    const hostOps: Promise<void>[] = [];

    const handler1 = createWebviewMessageHandler({
      applyThemePayloadByMode: async () => undefined,
      applyLiveThemePayload: async () => undefined,
      revertTheme: async () => undefined,
      postCurrentThemeSnapshot: async () => undefined,
      postInstalledThemes: async () => undefined,
      postInstalledThemeSnapshot: async () => undefined,
      studioDraftStorage: storage,
      hasAppliedState: () => false,
      copyText: async () => undefined,
      postToPanel: async (msg) => {
        if (p1Closed) return;
        const m = msg as { type?: string };
        if (m.type === "studio-draft-state") p1DraftState?.(msg);
        if (m.type === "studio-draft-result") p1Result?.(msg);
      },
      flushPendingApplyRecipe: async () => undefined,
    });

    const makeTransport = (
      handler: ReturnType<typeof createWebviewMessageHandler>,
      onDraftState: (cb: (msg: unknown) => void) => void,
      onResult: (cb: (msg: unknown) => void) => void,
    ): StudioDraftTransport => ({
      isAvailable: () => true,
      readCachedDraft: () => null,
      writeCachedDraft: () => true,
      requestStudioDraft: (requestId) => {
        hostOps.push(handler.handleMessage({ type: "request-studio-draft", requestId }));
        return true;
      },
      saveStudioDraft: (draft, requestId) => {
        hostOps.push(handler.handleMessage({ type: "save-studio-draft", draft, requestId }));
        return true;
      },
      clearStudioDraft: () => true,
      postApplyFineTune: () => true,
      postRevertTheme: () => true,
      postClearLiveApplyQueue: () => true,
      requestCurrentThemeSnapshot: () => true,
      listInstalledThemes: () => true,
      loadInstalledTheme: () => true,
      subscribeResults: (cb) => {
        onResult(cb as (msg: unknown) => void);
        return () => undefined;
      },
      subscribeDraftState: (cb) => {
        onDraftState(cb as (msg: unknown) => void);
        return () => undefined;
      },
      subscribeSnapshot: () => () => undefined,
      subscribeInstalledThemes: () => () => undefined,
    });

    const store1 = createStudioDraftStore({
      transport: makeTransport(
        handler1,
        (cb) => (p1DraftState = cb),
        (cb) => (p1Result = cb),
      ),
      timeoutMs: 8_000,
    });
    store1.start();
    await Promise.all(hostOps.splice(0));

    // Save 1 (keyword=#112233) starts and stalls beyond the 8s timeout.
    store1.setTokenColor("keyword", "#112233");
    store1.setTokenColor("string", "#445566");

    // Advance past 8s timeout.
    vi.advanceTimersByTime(8_500);
    expect(store1.getState().draftPersistence.status).toBe("error");

    // Panel 1 fires pagehide and closes while Save 1 is still blocked on host.
    store1.persistDraftOnPageHide();
    p1Closed = true;
    store1.dispose();

    // Immediately reopen Panel 2 before Save 1 finishes.
    let p2DraftState: ((msg: unknown) => void) | null = null;
    const handler2 = createWebviewMessageHandler({
      applyThemePayloadByMode: async () => undefined,
      applyLiveThemePayload: async () => undefined,
      revertTheme: async () => undefined,
      postCurrentThemeSnapshot: async () => undefined,
      postInstalledThemes: async () => undefined,
      postInstalledThemeSnapshot: async () => undefined,
      studioDraftStorage: storage,
      hasAppliedState: () => false,
      copyText: async () => undefined,
      postToPanel: async (msg) => {
        if ((msg as { type?: string }).type === "studio-draft-state") {
          p2DraftState?.(msg);
        }
      },
      flushPendingApplyRecipe: async () => undefined,
    });

    const store2 = createStudioDraftStore({
      transport: makeTransport(
        handler2,
        (cb) => (p2DraftState = cb),
        () => undefined,
      ),
      timeoutMs: 8_000,
    });
    store2.start();

    // Release Save 1 -> host commits Save 1 (rev 2), chained pagehide (rev 3), then serves Panel 2 restore.
    releaseSave1?.();
    await Promise.all(hostOps.splice(0));

    expect(store2.getState().editing.theme.tokens.keyword.color).toBe("#112233");
    expect(store2.getState().editing.theme.tokens.string.color).toBe("#445566");
  });
});
