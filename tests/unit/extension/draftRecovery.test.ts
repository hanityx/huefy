import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cloneTheme, defaultTheme } from "@/shared/model/models";
import { createStudioDraftStore } from "@/shared/infra/studioDraftStore";
import {
  parseBridgeResultMessage,
  parseStudioDraftStateMessage,
  type BridgeResultMessage,
  type StudioDraftStateMessage,
} from "@/shared/infra/vscodeBridgeMessages";
import {
  createStudioDraftStorage,
  type StudioDraftStorage,
  type StoredStudioDraftPayload as Draft,
} from "../../../extensions/vscode/src/host/studioDraftStorage";
import * as atomic from "../../../extensions/vscode/src/host/atomicFile";
import { createWebviewMessageHandler } from "../../../extensions/vscode/src/protocol/messageHandler";
import {
  createPanelDraftChannel,
  type ResolveDraftConflict,
} from "../../../extensions/vscode/src/host/studioDraftRecovery";

const fixtures: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const dir of fixtures.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function profile() {
  const dir = mkdtempSync(join(tmpdir(), "huefy-draft-recovery-"));
  fixtures.push(dir);
  const pending = () =>
    readdirSync(dir).filter((name) => /^studio-draft\.pending\..+\.json$/.test(name));
  const snapshot = () => JSON.parse(readFileSync(join(dir, pending()[0]), "utf8"));
  const makeStorage = (beforeLock?: () => Promise<void>, update?: () => Promise<void>) =>
    createStudioDraftStorage({
      getMirrorDir: () => dir,
      getStore: () => ({ get: () => undefined, update: update ?? (async () => {}) }),
      lockOptions: {
        openFn: async (...args) => {
          await beforeLock?.();
          return open(...args);
        },
      },
    });
  const seed: Draft = {
    version: 1,
    sourceTheme: cloneTheme(defaultTheme),
    editingTheme: cloneTheme(defaultTheme),
    updatedAt: 1000,
    baseRevision: 0,
  };
  return { dir, pending, snapshot, makeStorage, seed };
}

const gate = () => {
  let release!: () => void;
  const entered = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { entered, release };
};

// Full store → bridge → host → mirror → bridge → store. No webview cache on reopen.
function panel(
  storage: StudioDraftStorage,
  resolveDraftConflict?: ResolveDraftConflict,
  timeoutMs = 8000,
  cache: { draft?: unknown; loseAck?: boolean } = {},
) {
  let incoming: (m: StudioDraftStateMessage) => void;
  let result: (m: BridgeResultMessage) => void;
  const jobs: Promise<void>[] = [];
  const saves: unknown[] = [];
  let closed = false;
  const noop = async () => {};
  const handler = createWebviewMessageHandler({
    applyThemePayloadByMode: noop,
    applyLiveThemePayload: noop,
    revertTheme: noop,
    postCurrentThemeSnapshot: noop,
    postInstalledThemes: noop,
    postInstalledThemeSnapshot: noop,
    copyText: noop,
    hasAppliedState: () => false,
    flushPendingApplyRecipe: noop,
    studioDraftStorage: storage,
    resolveDraftConflict,
    postToPanel: async (raw) => {
      if (closed) return false;
      const state = parseStudioDraftStateMessage(raw);
      const ack = parseBridgeResultMessage(raw);
      if (state) incoming(state);
      if (ack && !cache.loseAck) result(ack);
      return true;
    },
  });
  const send = (type: string, requestId?: string, draft?: unknown) => {
    if (type === "save-studio-draft") saves.push(draft);
    jobs.push(handler.handleMessage({ type, requestId, draft }));
    return true;
  };
  const store = createStudioDraftStore({
    timeoutMs,
    transport: {
      isAvailable: () => true,
      readCachedDraft: () => cache.draft,
      writeCachedDraft: (d) => {
        cache.draft = d;
        return true;
      },
      requestStudioDraft: (id, cached) => send("request-studio-draft", id, cached),
      saveStudioDraft: (d, id) => send("save-studio-draft", id, d),
      checkpointStudioDraft: (d) => send("checkpoint-studio-draft", undefined, d),
      clearStudioDraft: (id) => send("clear-studio-draft", id),
      subscribeDraftState: (cb) => {
        incoming = cb;
        return () => {};
      },
      subscribeResults: (cb) => {
        result = cb;
        return () => {};
      },
    },
  });
  store.start();
  const flush = async () => {
    for (let n = 0; jobs.length && n < 12; n++) await Promise.all(jobs.splice(0));
    expect(jobs).toHaveLength(0);
  };
  const close = () => {
    closed = true;
    store.dispose();
    jobs.push(handler.disposeDrafts());
    return flush();
  };
  return { store, flush, close, saves, state: store.getState, handler };
}

describe("studio pending draft recovery", () => {
  it.each([false, true])(
    "recovers queued edits after timeout, failed first lock, concurrent change and close (pagehide=%s)",
    async (hide) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const f = profile();
      const sibling = f.makeStorage();
      await sibling.saveDraft(f.seed);
      const started = gate();
      const resume = gate();
      let block = false;
      const host = f.makeStorage(async () => {
        if (!block) return;
        started.release();
        await resume.entered;
        throw new Error("disk unavailable before commit");
      });
      const first = panel(host, undefined, 80);
      await first.flush();
      block = true;
      first.store.setTokenColor("keyword", "#112233");
      await started.entered;
      first.store.setTokenColor("string", "#445566");
      vi.advanceTimersByTime(80);
      await vi.waitFor(() => {
        expect(first.state().draftPersistence.status).toBe("error");
        expect(f.snapshot().draft.editingTheme.tokens.string.color).toBe("#445566");
      });
      if (hide) first.store.persistDraftOnPageHide();
      const closed = first.close();
      const newer = structuredClone(f.seed);
      newer.editingTheme.ui.background = "#ff9911";
      expect(await sibling.saveDraft({ ...newer, baseRevision: 1 })).toMatchObject({
        ok: true,
        revision: 2,
      });
      resume.release();
      await closed;
      const reopened = panel(f.makeStorage());
      await reopened.flush();
      expect(reopened.state().editing.theme).toMatchObject({
        tokens: { keyword: { color: "#112233" }, string: { color: "#445566" } },
        ui: { background: "#ff9911" },
      });
      expect(f.pending()).toHaveLength(0);
      expect(await sibling.readDraft()).toMatchObject({ draft: { revision: 3 } });
      await reopened.close();
    },
  );

  it("pauses the restore timeout during a human decision and coalesces duplicate retries", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const f = profile();
    const host = f.makeStorage();
    await host.saveDraft(f.seed);
    const opened = gate();
    const finish = gate();
    const resolve = vi.fn<ResolveDraftConflict>(async () => {
      opened.release();
      await finish.entered;
      return "discard";
    });
    const a = panel(host, resolve);
    await a.flush();
    const other = structuredClone(f.seed);
    other.editingTheme.ui.background = "#010203";
    await host.saveDraft({ ...other, baseRevision: 1 });
    a.store.setUiColor("background", "#444555");
    const settling = a.flush();
    await opened.entered;
    vi.advanceTimersByTime(20000);
    expect(a.state().draftPersistence).toMatchObject({ status: "restoring", canRetry: false });
    expect(a.store.retryPersistence().sent).toBe(false);
    await a.handler.handleMessage({
      type: "request-studio-draft",
      requestId: a.state().draftPersistence.pendingRequestId,
    });
    finish.release();
    await settling;
    expect(resolve).toHaveBeenCalledOnce();
    expect(a.state().editing.theme.ui.background).toBe("#010203");
    expect(a.state().draftPersistence.status).toBe("saved");
    await a.close();
  });

  it("checks the journal under lock again when a user decision races another save", async () => {
    const f = profile();
    const one = f.makeStorage();
    const two = f.makeStorage();
    await one.saveDraft(f.seed);
    const select = vi.fn<ResolveDraftConflict>(async () => {
      const next = structuredClone(f.seed);
      next.editingTheme.tokens.keyword.color = "#ee3322";
      await two.saveDraft({ ...next, baseRevision: 2 });
      return "recover";
    });
    const a = panel(one, select);
    await a.flush();
    const other = structuredClone(f.seed);
    other.editingTheme.tokens.keyword.color = "#aabbcc";
    await two.saveDraft({ ...other, baseRevision: 1 });
    a.store.setTokenColor("keyword", "#334455");
    await a.flush();
    expect(select).toHaveBeenCalledOnce();
    expect(a.state().draftPersistence.status).toBe("error");
    expect(f.pending()).toHaveLength(1);
    expect(await two.readDraft()).toMatchObject({
      draft: {
        revision: 3,
        editingTheme: {
          tokens: {
            keyword: { color: "#ee3322" },
          },
        },
      },
    });
    await a.close();
  });

  it.each(["recover", "discard"] as const)(
    "never overwrites a conflicting role without explicit %s",
    async (action) => {
      const f = profile();
      const host = f.makeStorage();
      await host.saveDraft(f.seed);
      const a = panel(host);
      await a.flush();
      const other = structuredClone(f.seed);
      other.editingTheme.tokens.keyword.color = "#aabbcc";
      other.editingTheme.ui.activeLine = "#445566";
      await f.makeStorage().saveDraft({ ...other, baseRevision: 1 });
      a.store.setTokenColor("keyword", "#123456");
      await a.flush();
      expect(a.state().draftPersistence.status).toBe("error");
      expect(f.pending()).toHaveLength(1);
      expect(await host.readDraft()).toMatchObject({ draft: { revision: 2 } });
      await a.close();
      const choose = vi.fn<ResolveDraftConflict>(async () => action);
      const b = panel(f.makeStorage(), choose);
      await b.flush();
      expect(choose).toHaveBeenCalledWith(
        expect.objectContaining({
          conflicts: ["token.keyword: #aabbcc → #123456"],
        }),
      );
      expect(b.state().editing.theme.tokens.keyword.color).toBe(
        action === "recover" ? "#123456" : "#aabbcc",
      );
      expect(b.state().editing.theme.ui.activeLine).toBe("#445566");
      expect(f.pending()).toHaveLength(0);
      await b.close();
    },
  );

  it("preserves an edit queued while the first mirror write succeeds but its globalState update fails", async () => {
    const f = profile();
    const host = f.makeStorage();
    await host.saveDraft(f.seed);
    const started = gate();
    const resume = gate();
    const a = panel(
      f.makeStorage(undefined, async () => {
        started.release();
        await resume.entered;
        throw new Error("globalState rejected");
      }),
    );
    await a.flush();
    a.store.setTokenColor("keyword", "#123456");
    await started.entered;
    a.store.setTokenColor("keyword", "#654321");
    const closing = a.close();
    resume.release();
    await closing;
    const b = panel(f.makeStorage());
    await b.flush();
    expect(b.state().editing.theme.tokens.keyword.color).toBe("#654321");
    expect(await host.readDraft()).toMatchObject({ draft: { revision: 3 } });
    expect(f.pending()).toHaveLength(0);
    await b.close();
  });

  it.each(["pagehide", "next edit", "timeout"] as const)(
    "retains an explicit reset after a partial save and %s",
    async (followUp) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const f = profile();
      const host = f.makeStorage();
      await host.saveDraft(f.seed);
      const started = gate();
      const resume = gate();
      const a = panel(
        f.makeStorage(undefined, async () => {
          started.release();
          await resume.entered;
          throw new Error("globalState rejected");
        }),
      );
      await a.flush();
      a.store.setTokenColor("keyword", "#123456");
      await started.entered; // The mirror has been renamed, not acknowledged.
      if (followUp === "timeout") vi.advanceTimersByTime(9000);
      else {
        resume.release();
        await a.flush();
      }
      expect(a.state().draftPersistence).toMatchObject({ status: "error", canRetry: true });
      expect(a.store.resetEditingToSource().changed).toBe(true);
      if (followUp === "pagehide") a.store.persistDraftOnPageHide();
      else a.store.setTokenColor("string", "#654321");
      const closing = a.close();
      resume.release();
      await closing;

      const b = panel(f.makeStorage());
      await b.flush();
      expect(b.state().editing.theme.tokens.keyword.color).toBe(
        f.seed.editingTheme.tokens.keyword.color,
      );
      if (followUp !== "pagehide")
        expect(b.state().editing.theme.tokens.string.color).toBe("#654321");
      expect(await host.readDraft()).toMatchObject({ draft: { revision: 3 } });
      expect(f.pending()).toHaveLength(0);
      await b.close();
    },
  );

  it.each(["pagehide", "next edit"] as const)(
    "keeps a reset before %s when a late commit and peer save precede the retry",
    async (followUp) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const f = profile();
      const peer = f.makeStorage();
      await peer.saveDraft(f.seed);
      const waiting = gate();
      const resume = gate();
      let writes = 0;
      let started = false;
      const a = panel(
        f.makeStorage(async () => {
          if (!started) return;
          if (++writes === 1) {
            waiting.release();
            await resume.entered;
          } else if (writes === 2) {
            // At the next lock acquisition another window saves a disjoint edit.
            const current = await peer.readDraft();
            if (!current.ok || !current.draft) throw new Error("Missing committed draft");
            current.draft.editingTheme.ui.background = "#5a5877";
            await peer.saveDraft({ ...current.draft, baseRevision: current.draft.revision });
          }
        }),
      );
      await a.flush();
      started = true;
      a.store.setTokenColor("keyword", "#123456");
      await waiting.entered;
      vi.advanceTimersByTime(9000);
      expect(a.state().draftPersistence.status).toBe("error");
      a.store.resetEditingToSource();
      if (followUp === "pagehide") a.store.persistDraftOnPageHide();
      else a.store.setTokenColor("string", "#654321");
      const closing = a.close();
      resume.release();
      await closing;

      const b = panel(f.makeStorage());
      await b.flush();
      expect(b.state().editing.theme.ui.background).toBe("#5a5877");
      expect(b.state().editing.theme.tokens.keyword.color).toBe(
        f.seed.editingTheme.tokens.keyword.color,
      );
      if (followUp === "next edit")
        expect(b.state().editing.theme.tokens.string.color).toBe("#654321");
      expect(await peer.readDraft()).toMatchObject({ draft: { revision: 4 } });
      expect(f.pending()).toHaveLength(0);
      await b.close();
    },
  );

  it.each(["read", "rename", "globalState"] as const)(
    "only treats a confirmed mirror write as the reset base after a %s failure",
    async (fault) => {
      const f = profile();
      const peer = f.makeStorage();
      await peer.saveDraft(f.seed);
      const a = panel(
        f.makeStorage(undefined, async () => {
          throw new Error("globalState rejected");
        }),
      );
      await a.flush();

      const mirror = join(f.dir, "studio-draft.v1.json");
      const original = readFileSync(mirror);
      const write = atomic.writeFileAtomic;
      const spy = vi.spyOn(atomic, "writeFileAtomic").mockImplementation((file, data, options) =>
        write(
          file,
          data,
          fault === "rename" && file === mirror
            ? {
                ...options,
                renameFn: async () => {
                  throw new Error("rename failed");
                },
              }
            : options,
        ),
      );
      try {
        if (fault === "read") writeFileSync(mirror, "{incomplete");
        a.store.setTokenColor("keyword", "#123456");
        await a.flush();
        expect(a.state().draftPersistence.status).toBe("error");
      } finally {
        spy.mockRestore();
        if (fault === "read") writeFileSync(mirror, original);
      }

      const other = structuredClone(f.seed);
      other.editingTheme.tokens.keyword.color = "#bbbbbb";
      other.editingTheme.ui.background = "#aabbcc";
      const committed = fault === "globalState";
      expect(await peer.saveDraft({ ...other, baseRevision: committed ? 2 : 1 })).toMatchObject({
        ok: true,
      });
      a.store.resetEditingToSource();
      a.store.setTokenColor("string", "#654321");
      await a.close();

      const choose = vi.fn<ResolveDraftConflict>(async () => "discard");
      const b = panel(f.makeStorage(), choose);
      await b.flush();
      expect(choose).toHaveBeenCalledTimes(committed ? 1 : 0);
      expect(b.state().editing.theme).toMatchObject({
        ui: { background: "#aabbcc" },
        tokens: { keyword: { color: "#bbbbbb" } },
      });
      if (!committed) expect(b.state().editing.theme.tokens.string.color).toBe("#654321");
      await b.close();
    },
  );

  it("does not resurrect pending edits across an explicit clear, even after a new save", async () => {
    const f = profile();
    const host = f.makeStorage();
    await host.saveDraft(f.seed);
    const pending = createPanelDraftChannel(host);
    await pending.read();
    await pending.checkpoint({ ...f.seed, baseRevision: 1, sourceId: "old" });
    await host.clearDraft();
    const a = panel(f.makeStorage());
    await a.flush();
    a.store.setTokenColor("string", "#777777");
    await a.flush();
    expect(a.saves).toEqual([expect.objectContaining({ baseRevision: 2 })]);
    await a.close();
    await pending.dispose();
    const b = panel(f.makeStorage());
    await b.flush();
    expect(b.state().source.id).toBeUndefined();
    expect(b.state().editing.theme.tokens.string.color).toBe("#777777");
    expect(await host.readDraft()).toMatchObject({ draft: { revision: 3 } });
    expect(f.pending()).toHaveLength(0);
    await b.close();
  });

  it("does not replay a lost ACK over a subsequent save when the webview cache survives", async () => {
    const f = profile();
    const host = f.makeStorage();
    await host.saveDraft(f.seed);
    const cache = { loseAck: true };
    const a = panel(host, undefined, 8000, cache);
    await a.flush();
    a.store.setTokenColor("keyword", "#123456");
    await a.flush();
    await a.close();
    const next = structuredClone(f.seed);
    next.editingTheme.tokens.keyword.color = "#aaaabb";
    await host.saveDraft({ ...next, baseRevision: 2 });
    cache.loseAck = false;
    const b = panel(f.makeStorage(), undefined, 8000, cache);
    await b.flush();
    expect(b.saves).toHaveLength(0);
    expect(b.state().editing.theme.tokens.keyword.color).toBe("#aaaabb");
    await b.close();
  });

  it("requires a decision instead of applying stale cache after its host receipt ages out", async () => {
    const f = profile();
    const host = f.makeStorage();
    await host.saveDraft(f.seed);
    const cache = { loseAck: true };
    const a = panel(host, undefined, 8000, cache);
    await a.flush();
    a.store.setTokenColor("keyword", "#abc123");
    await a.flush();
    await a.close();
    const other = createPanelDraftChannel(host);
    await other.read();
    for (let i = 0; i < 35; i++) {
      const next = structuredClone(f.seed);
      next.editingTheme.tokens.keyword.color = "#010203";
      const result = await other.save({ ...next, baseRevision: i + 2, editId: "other:" + i });
      expect(result.ok).toBe(true);
    }
    await other.dispose();
    const current = await host.readDraft();
    expect(current.ok && current.resolvedEditIds).toHaveLength(32);
    const choose = vi.fn<ResolveDraftConflict>(async () => "discard");
    const b = panel(f.makeStorage(), choose, 8000, cache);
    await b.flush();
    expect(choose).toHaveBeenCalledWith(expect.objectContaining({ unconfirmedCache: true }));
    expect(b.saves).toHaveLength(0);
    expect(b.state().editing.theme.tokens.keyword.color).toBe("#010203");
    await b.close();
  });

  it("keeps an orphan on cancel and never resurrects a discarded local copy from stale cache", async () => {
    const f = profile();
    const host = f.makeStorage();
    await host.saveDraft(f.seed);
    const cache: { draft?: unknown } = {};
    const a = panel(host, undefined, 8000, cache);
    await a.flush();
    const next = structuredClone(f.seed);
    next.editingTheme.tokens.keyword.color = "#aaaabb";
    await host.saveDraft({ ...next, baseRevision: 1 });
    a.store.setTokenColor("keyword", "#456456");
    await a.flush();
    await a.close();
    const stale = structuredClone(cache);
    for (const action of [undefined, "discard"] as const) {
      const b = panel(
        f.makeStorage(),
        async () => action,
        8000,
        action ? {} : structuredClone(stale),
      );
      await b.flush();
      expect(b.saves).toHaveLength(0);
      expect(b.state().editing.theme.tokens.keyword.color).toBe("#aaaabb");
      expect(f.pending()).toHaveLength(action ? 0 : 1);
      await b.close();
    }
    const oldPanel = panel(f.makeStorage(), undefined, 8000, stale);
    await oldPanel.flush();
    expect(oldPanel.saves).toHaveLength(0);
    expect(oldPanel.state().editing.theme.tokens.keyword.color).toBe("#aaaabb");
    await oldPanel.close();
  });

  it("discards only the interrupted panel's delta on explicit clear and allows fresh edits", async () => {
    const f = profile();
    const host = f.makeStorage();
    await host.saveDraft(f.seed);
    const a = panel(host);
    await a.flush();
    a.store.setTokenColor("number", "#123123");
    a.store.setTokenColor("keyword", "#345345");
    a.store.clearDraft();
    await a.flush();
    expect(await host.readDraft()).toMatchObject({ draft: null, clearedRevision: 3 });
    expect(f.pending()).toHaveLength(0);
    await a.close();
    const b = panel(host);
    await b.flush();
    b.store.setUiColor("foreground", "#abbbba");
    await b.flush();
    expect(await host.readDraft()).toMatchObject({ draft: { revision: 4 } });
    await b.close();
  });

  it("keeps the prior valid mirror when the checkpoint directory cannot be written", async () => {
    const f = profile();
    const host = f.makeStorage();
    await host.saveDraft(f.seed);
    const invalidDir = join(f.dir, "not-a-directory");
    writeFileSync(invalidDir, "opaque");
    let unavailable = false;
    const storage = createStudioDraftStorage({
      getMirrorDir: () => (unavailable ? invalidDir : f.dir),
      getStore: () => ({ get: () => undefined, update: async () => {} }),
    });
    const a = panel(storage);
    await a.flush();
    unavailable = true;
    a.store.setUiColor("foreground", "#778899");
    await a.flush();
    expect(a.state().draftPersistence).toMatchObject({ status: "error", canRetry: true });
    expect(await host.readDraft()).toMatchObject({ draft: { revision: 1 } });
    unavailable = false;
    a.store.retryPersistence();
    await a.flush();
    expect(a.state().draftPersistence.status).toBe("saved");
    expect(await host.readDraft()).toMatchObject({ draft: { revision: 2 } });
    await a.close();
  });

  it("keeps a corrupt sidecar, but refuses to overwrite a corrupt authoritative draft", async () => {
    const f = profile();
    const host = f.makeStorage();
    await host.saveDraft(f.seed);
    const journal = join(f.dir, "studio-draft.pending.01234567-0123-4abc-b012-123456789abc.json");
    writeFileSync(journal, "{broken");
    const warn = vi.fn();
    const a = createPanelDraftChannel(host, undefined, warn);
    expect(await a.read()).toMatchObject({ ok: true, draft: { revision: 1 } });
    expect(warn).toHaveBeenCalledOnce();
    expect(readFileSync(journal, "utf8")).toBe("{broken");
    const mirror = join(f.dir, "studio-draft.v1.json");
    writeFileSync(mirror, "{broken");
    expect((await host.readDraft()).ok).toBe(false);
    expect((await host.saveDraft(f.seed)).ok).toBe(false);
    expect(readFileSync(mirror, "utf8")).toBe("{broken");
    await a.dispose();
  });

  it("coalesces rapid checkpoints to the final value and recovers after same-host immediate reopen", async () => {
    const f = profile();
    const host = f.makeStorage();
    await host.saveDraft(f.seed);
    const a = createPanelDraftChannel(host);
    await a.read();
    const writes = Array.from({ length: 200 }, (_, i) => {
      const next = structuredClone(f.seed);
      next.editingTheme.tokens.number.color = "#" + i.toString(16).padStart(6, "0");
      return a.checkpoint({ ...next, baseRevision: 1 });
    });
    const done = a.dispose();
    const b = createPanelDraftChannel(host);
    const reopened = b.read();
    await Promise.all([...writes, done]);
    expect(await reopened).toMatchObject({
      draft: {
        revision: 2,
        editingTheme: {
          tokens: {
            number: { color: "#0000c7" },
          },
        },
      },
    });
    expect(f.pending()).toHaveLength(0);
    await b.dispose();
  });

  it("restores the pinned source identity and edited palette after switching sources and reopening", async () => {
    const f = profile();
    const a = panel(f.makeStorage());
    await a.flush();
    const original = cloneTheme(defaultTheme);
    original.name = "Dark+ (default dark)";
    const source = { label: "VS Code Dark+", id: "vscode-dark-plus" };
    a.store.applyImportedSourceTheme(original, source);
    a.store.setTokenColor("keyword", "#123456");
    const pin = a.store.saveVariant("Dark+ #1");
    await a.flush();
    const other = cloneTheme(defaultTheme);
    other.name = "Dracula";
    other.ui.background = "#282a36";
    a.store.applyImportedSourceTheme(other, { label: "Dracula", id: "dracula" });
    await a.close();

    const b = panel(f.makeStorage());
    await b.flush();
    expect(b.state().source.id).toBe("dracula");
    expect(b.store.loadVariant(pin.id)).toBe(true);
    await b.close();
    const reopened = panel(f.makeStorage());
    await reopened.flush();
    expect(reopened.state().source).toMatchObject({ ...source, theme: { name: original.name } });
    expect(reopened.state().editing.theme.tokens.keyword.color).toBe("#123456");
    await reopened.close();
  });

  it("never attributes a v1 pin's own source to another picker entry", async () => {
    const f = profile();
    const original = cloneTheme(defaultTheme);
    original.name = "Pin base";
    const pin = { name: "Pin", theme: original, updatedAt: 1 };
    await f.makeStorage().saveDraft({
      ...f.seed,
      sourceId: "current",
      sourceLabel: "Current",
      savedVariants: [
        { ...pin, id: "colors-only" },
        { ...pin, id: "with-base", sourceTheme: original },
      ],
    });
    const a = panel(f.makeStorage());
    await a.flush();
    a.store.loadVariant("colors-only");
    expect(a.state().source).toMatchObject({ id: "current", label: "Current" });
    a.store.loadVariant("with-base");
    expect(a.state().source).toEqual({ theme: original });
    await a.close();
  });

  it("treats two different first writes as an explicit source conflict", async () => {
    const f = profile();
    const a = panel(f.makeStorage());
    const b = panel(f.makeStorage());
    await Promise.all([a.flush(), b.flush()]);
    b.store.setTokenColor("keyword", "#010203");
    await b.flush();
    await b.close();
    const imported = cloneTheme(defaultTheme);
    imported.name = "Imported first";
    imported.tokens.keyword.color = "#123456";
    a.store.applyImportedSourceTheme(imported, { id: "imported-first", label: "Imported first" });
    await a.close();
    expect(f.pending()).toHaveLength(1);
    const decide = vi.fn<ResolveDraftConflict>(async () => "recover");
    const reopened = panel(f.makeStorage(), decide);
    await reopened.flush();
    expect(decide).toHaveBeenCalledWith(expect.objectContaining({ conflicts: ["source theme"] }));
    expect(reopened.state().source.id).toBe("imported-first");
    expect(reopened.state().editing.theme.tokens.keyword.color).toBe("#123456");
    expect(f.pending()).toHaveLength(0);
    await reopened.close();
  });

  it("holds a private base even if a consumer edits the returned draft in place", async () => {
    const f = profile();
    const host = f.makeStorage();
    await host.saveDraft(f.seed);
    const one = createPanelDraftChannel(host);
    const read = await one.read();
    if (!read.ok || !read.draft) throw new Error("Expected draft");
    read.draft.editingTheme.tokens.comment.color = "#eeffdd";
    await one.checkpoint({ ...read.draft, baseRevision: 1 });
    await one.dispose();
    const other = createPanelDraftChannel(f.makeStorage());
    expect(await other.read()).toMatchObject({
      draft: {
        revision: 2,
        editingTheme: {
          tokens: {
            comment: { color: "#eeffdd" },
          },
        },
      },
    });
    await other.dispose();
  });

  it("does not silently replace a different source theme or revive a deleted host variant", async () => {
    const f = profile();
    const host = f.makeStorage();
    const variant = { id: "first", name: "v1", theme: cloneTheme(defaultTheme), updatedAt: 1 };
    await host.saveDraft({ ...f.seed, savedVariants: [variant] });
    const a = createPanelDraftChannel(host);
    const initial = await a.read();
    if (!initial.ok || !initial.draft) throw new Error("no draft");
    const mine = structuredClone(initial.draft);
    mine.editingTheme.ui.background = "#ff0022";
    await a.checkpoint({ ...mine, baseRevision: 1 });
    await a.dispose();
    await host.saveDraft({ ...f.seed, sourceId: "other", baseRevision: 1 });
    const decide = vi.fn<ResolveDraftConflict>(async () => "recover");
    const b = createPanelDraftChannel(host, decide);
    expect(await b.read()).toMatchObject({ draft: { revision: 3, savedVariants: [] } });
    expect(decide).toHaveBeenCalledWith(expect.objectContaining({ conflicts: ["source theme"] }));
    await b.dispose();
  });

  it("does not consume another live panel's checkpoint or evict persisted variants at capacity", async () => {
    const f = profile();
    const host = f.makeStorage();
    const variants = Array.from({ length: 9 }, (_, i) => ({
      id: String(i),
      name: String(i),
      theme: cloneTheme(defaultTheme),
      updatedAt: 1,
    }));
    await host.saveDraft({ ...f.seed, savedVariants: variants });
    const a = createPanelDraftChannel(host);
    await a.read();
    const withAdded = (name: string) => ({
      ...f.seed,
      baseRevision: 1,
      savedVariants: [{ ...variants[0], id: name, name }, ...variants],
    });
    await a.checkpoint(withAdded("mine"));
    const b = createPanelDraftChannel(f.makeStorage());
    expect(await b.read()).toMatchObject({ draft: { revision: 1 } });
    await b.save(withAdded("theirs"));
    await a.dispose();
    const resolve = vi.fn<ResolveDraftConflict>(async () => undefined);
    const c = createPanelDraftChannel(f.makeStorage(), resolve);
    expect(await c.read()).toMatchObject({ ok: true, draft: { revision: 2 } });
    expect(resolve).toHaveBeenCalledWith(expect.objectContaining({ overflow: true }));
    expect(f.snapshot().draft.savedVariants[0].id).toBe("mine");
    expect(await host.readDraft()).toMatchObject({
      draft: { revision: 2, savedVariants: withAdded("theirs").savedVariants },
    });
    await Promise.all([b.dispose(), c.dispose()]);
  });
});

// Earlier v1 writers saved only the canonical draft. After a downgrade their
// next write removes any clear watermark, even when the source is unchanged.
describe("v1 mirror handoff", () => {
  function legacySave(f: ReturnType<typeof profile>, revision: number) {
    const draft = { ...f.seed, revision };
    delete draft.baseRevision;
    const file = join(f.dir, "studio-draft.v1.json");
    writeFileSync(file, JSON.stringify(draft));
    return file;
  }

  it("opens a legacy draft unchanged and auto-merges disjoint edits based on it", async () => {
    const f = profile();
    const file = legacySave(f, 5);
    const before = readFileSync(file, "utf8");
    const resolve = vi.fn<ResolveDraftConflict>(async () => undefined);
    const panel = createPanelDraftChannel(f.makeStorage(), resolve);
    expect(await panel.read()).toMatchObject({ draft: { revision: 5 } });
    expect(readFileSync(file, "utf8")).toBe(before);
    const edit = structuredClone(f.seed);
    edit.editingTheme.ui.foreground = "#aabbcc";
    await panel.checkpoint({ ...edit, baseRevision: 5 });
    const peer = structuredClone(f.seed);
    peer.editingTheme.ui.background = "#445566";
    await f.makeStorage().saveDraft({ ...peer, baseRevision: 5 });
    await panel.dispose();
    const next = createPanelDraftChannel(f.makeStorage(), resolve);
    expect(await next.read()).toMatchObject({
      draft: {
        revision: 7,
        editingTheme: {
          ui: { background: "#445566", foreground: "#aabbcc" },
        },
      },
    });
    expect(resolve).not.toHaveBeenCalled();
    expect(f.pending()).toHaveLength(0);
    await next.dispose();
  });

  it("asks before replaying older orphans even across new writes and another downgrade", async () => {
    const f = profile();
    const host = f.makeStorage();
    await host.saveDraft(f.seed);
    const owners = [];
    for (const key of ["keyword", "string"] as const) {
      const owner = createPanelDraftChannel(f.makeStorage());
      await owner.read();
      const edit = structuredClone(f.seed);
      edit.editingTheme.tokens[key].color = "#123abc";
      await owner.checkpoint({ ...edit, baseRevision: 1, editId: key + ":1" });
      owners.push(owner);
    }
    await host.clearDraft();
    legacySave(f, 3);
    // Other windows may still be live when the first new host saves.
    const peer = structuredClone(f.seed);
    peer.editingTheme.ui.background = "#778899";
    await host.saveDraft({ ...peer, baseRevision: 3 });
    await Promise.all(owners.map((owner) => owner.dispose()));
    const cancel = vi.fn<ResolveDraftConflict>(async () => undefined);
    const waiting = createPanelDraftChannel(host, cancel);
    expect(await waiting.read()).toMatchObject({ draft: { revision: 4 } });
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(cancel).toHaveBeenCalledWith(expect.objectContaining({ unconfirmedCache: true }));
    expect(f.pending()).toHaveLength(2);
    await waiting.dispose();
    const choose = vi.fn<ResolveDraftConflict>(async () => "recover");
    const restored = createPanelDraftChannel(host, choose);
    expect(await restored.read()).toMatchObject({
      draft: {
        revision: 6,
        editingTheme: {
          ui: { background: "#778899" },
          tokens: { keyword: { color: "#123abc" }, string: { color: "#123abc" } },
        },
      },
    });
    expect(choose).toHaveBeenCalledTimes(2);
    expect(f.pending()).toHaveLength(0);
    const later = structuredClone(f.seed);
    later.editingTheme.tokens.number.color = "#fedcba";
    await restored.checkpoint({ ...later, baseRevision: 6, editId: "number:1" });
    await restored.dispose();
    await host.clearDraft();
    legacySave(f, 8);
    const discard = vi.fn<ResolveDraftConflict>(async () => "discard");
    const final = createPanelDraftChannel(host, discard);
    expect(await final.read()).toMatchObject({
      draft: { revision: 8, editingTheme: f.seed.editingTheme },
    });
    expect(discard).toHaveBeenCalledOnce();
    expect(f.pending()).toHaveLength(0);
    await final.dispose();
  });
});
