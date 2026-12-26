import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, vi } from "vitest";
import { cloneTheme, defaultTheme } from "@/shared/model/models";
import { createStudioDraftStore } from "@/extension/drafts/studioDraftStore";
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
import { createWebviewMessageHandler } from "../../../extensions/vscode/src/host/messageHandler";
import type { ResolveDraftConflict } from "../../../extensions/vscode/src/host/studioDraftRecovery";

const fixtures: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const dir of fixtures.splice(0)) rmSync(dir, { recursive: true, force: true });
});

export function profile() {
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

export const gate = () => {
  let release!: () => void;
  const entered = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { entered, release };
};

// Full store → bridge → host → mirror → bridge → store. No webview cache on reopen.
export function panel(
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
