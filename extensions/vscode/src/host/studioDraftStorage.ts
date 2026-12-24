import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import * as path from "node:path";
import {
  isProfileLockOwnershipError,
  withProfileFileLock,
  writeFileAtomic,
  type ProfileFileLockLease,
  type ProfileFileLockOptions,
} from "./atomicFile";

import {
  MAX_STUDIO_DRAFT_BYTES,
  isPlainObject,
  validateStudioDraft,
  type StoredStudioDraftPayload,
} from "../protocol/studioDraft";

export {
  MAX_STUDIO_DRAFT_BYTES,
  MAX_STUDIO_SAVED_VARIANTS,
  validateStudioDraft,
  type StoredStudioDraftPayload,
  type StoredStudioDraftVariant,
  type StoredTheme,
  type StudioDraftValidationResult,
} from "../protocol/studioDraft";

export const STUDIO_DRAFT_STATE_KEY = "huefy.studioDraft.v1";

export type StudioDraftBackingStore = {
  get: (key: string) => unknown;
  update: (key: string, value: unknown) => PromiseLike<void> | Promise<void>;
};

export type StudioDraftReadResult =
  | {
      ok: true;
      draft: StoredStudioDraftPayload | null;
      clearedRevision?: number;
      inheritedRevision?: number;
      settled?: Record<string, number>;
      resolvedEditIds?: string[];
    }
  | { ok: false; error: string };

export type StudioDraftWriteResult =
  | { ok: true; savedAt: number; revision: number }
  | { ok: false; error: string; conflict?: boolean; currentRevision?: number };

export const createStudioDraftStorage = ({
  getStore,
  getMirrorDir,
  maxBytes = MAX_STUDIO_DRAFT_BYTES,
  now = () => Date.now(),
  lockOptions,
}: {
  getStore: () => StudioDraftBackingStore | null;
  getMirrorDir?: () => string | null;
  maxBytes?: number;
  now?: () => number;
  lockOptions?: ProfileFileLockOptions;
}) => {
  const getMirrorPath = () => {
    const dir = getMirrorDir?.();
    return dir ? path.join(dir, "studio-draft.v1.json") : null;
  };
  const getLockPath = () => {
    const dir = getMirrorDir?.();
    return dir ? path.join(dir, "studio-draft.lock") : null;
  };
  let serialChain: Promise<void> = Promise.resolve();
  const recentSaveOutcomes = new Map<string, { ok: boolean; revision?: number }>();
  const recordSaveOutcome = (requestId: string | undefined, result: StudioDraftWriteResult) => {
    if (!requestId) return;
    recentSaveOutcomes.set(requestId, {
      ok: result.ok,
      ...(result.ok ? { revision: result.revision } : {}),
    });
    if (recentSaveOutcomes.size > 64) {
      const oldestKey = recentSaveOutcomes.keys().next().value;
      if (oldestKey !== undefined) {
        recentSaveOutcomes.delete(oldestKey);
      }
    }
  };

  const enqueue = <T>(
    operation: (lease: ProfileFileLockLease | null) => Promise<T>,
  ): Promise<T> => {
    const guarded = () => {
      const lockPath = getLockPath();
      return lockPath
        ? withProfileFileLock(lockPath, (lease) => operation(lease), lockOptions)
        : operation(null);
    };
    const next = serialChain.then(guarded, guarded);
    serialChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  const readAuthoritativeEntry = async (
    store: StudioDraftBackingStore,
  ): Promise<{ raw: unknown; clearedRevision?: number }> => {
    const mirrorPath = getMirrorPath();
    if (mirrorPath && existsSync(mirrorPath)) {
      try {
        const parsed = JSON.parse(await readFile(mirrorPath, "utf8")) as unknown;
        if (isPlainObject(parsed) && parsed.cleared === true) {
          const rev =
            typeof parsed.revision === "number" &&
            Number.isInteger(parsed.revision) &&
            parsed.revision >= 0
              ? parsed.revision
              : 0;
          return { raw: parsed, clearedRevision: rev };
        }
        return { raw: parsed };
      } catch {
        // Other extension hosts may have a stale globalState cache. Do not replace
        // the sole authoritative copy just because it could not be decoded.
        throw new Error("Could not read the saved Huefy draft. The file was left unchanged.");
      }
    }
    return { raw: store.get(STUDIO_DRAFT_STATE_KEY) };
  };

  const readCurrentRevision = (entry: { raw: unknown; clearedRevision?: number }): number => {
    if (entry.clearedRevision !== undefined) {
      return entry.clearedRevision;
    }
    if (entry.raw === undefined || entry.raw === null) return 0;
    const existing = validateStudioDraft(entry.raw, maxBytes);
    if (!existing.ok) throw new Error(existing.error);
    return existing.draft.revision ?? 0;
  };

  // Keep a clear watermark across subsequent writes and one receipt per outstanding
  // panel. A mirror rename may commit even if globalState.update subsequently fails.
  const mirrorMetadata = (entry: { raw: unknown; clearedRevision?: number }) => {
    const raw = isPlainObject(entry.raw) ? entry.raw : {};
    const clearedRevision =
      entry.clearedRevision ??
      (typeof raw.clearedRevision === "number" && Number.isSafeInteger(raw.clearedRevision)
        ? raw.clearedRevision
        : undefined);
    // Older hosts rewrite v1 without our clear watermark. Their last revision
    // starts a new trusted history; carry that boundary across later saves, even
    // if another panel is still live and its checkpoint is not yet recoverable.
    const revision =
      typeof raw.revision === "number" && Number.isSafeInteger(raw.revision) ? raw.revision : 0;
    const inheritedRevision =
      typeof raw.inheritedRevision === "number" &&
      Number.isSafeInteger(raw.inheritedRevision) &&
      raw.inheritedRevision >= 0 &&
      raw.inheritedRevision <= revision
        ? raw.inheritedRevision
        : revision;
    const settled: Record<string, number> = {};
    const dir = getMirrorDir?.();
    if (dir && isPlainObject(raw.settled)) {
      for (const [id, seq] of Object.entries(raw.settled)) {
        if (
          /^[0-9a-f-]{36}$/.test(id) &&
          typeof seq === "number" &&
          Number.isSafeInteger(seq) &&
          existsSync(path.join(dir, `studio-draft.pending.${id}.json`))
        )
          settled[id] = seq;
      }
    }
    return {
      ...(clearedRevision !== undefined ? { clearedRevision } : {}),
      inheritedRevision,
      ...(Object.keys(settled).length ? { settled } : {}),
      ...(Array.isArray(raw.resolvedEditIds)
        ? {
            resolvedEditIds: raw.resolvedEditIds
              .filter(
                (v): v is string => typeof v === "string" && /^[a-z0-9-]{1,40}:\d{1,15}$/.test(v),
              )
              .slice(-32),
          }
        : {}),
    };
  };

  return {
    getMirrorDir,
    finishRecovery: (
      revision: number,
      editId: string | undefined,
      verify: () => Promise<void>,
      retire: () => Promise<void>,
    ) =>
      enqueue(async (lease) => {
        const store = getStore();
        if (!store) throw new Error("Extension globalState unavailable");
        const entry = await readAuthoritativeEntry(store);
        if (readCurrentRevision(entry) !== revision) {
          throw new Error("Draft changed during recovery. Retry with the latest draft.");
        }
        await verify();
        await lease?.assertStillOwned();
        const mirrorPath = getMirrorPath();
        if (mirrorPath && editId && isPlainObject(entry.raw)) {
          // Another window can still hold the webview cache after the pending file
          // is retired. Persist this disposition without changing the draft revision.
          const previous = mirrorMetadata(entry).resolvedEditIds ?? [];
          if (!previous.includes(editId)) {
            const resolvedEditIds = [...previous, editId].slice(-32);
            await writeFileAtomic(
              mirrorPath,
              JSON.stringify({ ...entry.raw, resolvedEditIds }),
              lease ? { beforeRename: () => lease.assertStillOwned() } : undefined,
            );
          }
        }
        await lease?.assertStillOwned();
        await retire();
      }),

    readDraft: (): Promise<StudioDraftReadResult> =>
      enqueue(async () => {
        const store = getStore();
        if (!store) {
          return { ok: false, error: "Extension globalState unavailable" };
        }
        try {
          const entry = await readAuthoritativeEntry(store);
          const raw = entry.raw;
          if (entry.clearedRevision !== undefined || raw === undefined || raw === null) {
            return { ok: true, draft: null, ...mirrorMetadata(entry) };
          }
          const validation = validateStudioDraft(raw, maxBytes);
          if (!validation.ok) {
            return { ok: false, error: validation.error };
          }
          return { ok: true, draft: validation.draft, ...mirrorMetadata(entry) };
        } catch (error) {
          return { ok: false, error: String(error) };
        }
      }),

    saveDraft: (
      rawDraft: unknown,
      saveOptions?: {
        requestId?: string;
        afterRequestId?: string;
        checkpoint?: { id: string; seq: number; editId?: string };
        verifyRecovery?: () => Promise<void>;
        onCommit?: (revision: number) => void | Promise<void>;
      },
    ): Promise<StudioDraftWriteResult> => {
      const validation = validateStudioDraft(rawDraft, maxBytes);
      if (!validation.ok) {
        const failed: StudioDraftWriteResult = { ok: false, error: validation.error };
        recordSaveOutcome(saveOptions?.requestId, failed);
        return Promise.resolve(failed);
      }

      return enqueue(async (lease) => {
        const store = getStore();
        if (!store) {
          const failed: StudioDraftWriteResult = {
            ok: false,
            error: "Extension globalState unavailable",
          };
          recordSaveOutcome(saveOptions?.requestId, failed);
          return failed;
        }
        try {
          if (lease) {
            await lease.assertStillOwned();
          }

          let expectedBase = validation.draft.baseRevision;
          if (saveOptions?.afterRequestId) {
            const prior = recentSaveOutcomes.get(saveOptions.afterRequestId);
            if (prior && prior.ok && typeof prior.revision === "number") {
              expectedBase = prior.revision;
            } else {
              const conflictResult: StudioDraftWriteResult = {
                ok: false,
                conflict: true,
                error: "Prior chained studio draft save did not succeed",
              };
              recordSaveOutcome(saveOptions.requestId, conflictResult);
              return conflictResult;
            }
          }

          const entry = await readAuthoritativeEntry(store);
          const currentRevision = readCurrentRevision(entry);
          await saveOptions?.verifyRecovery?.();
          if (expectedBase !== undefined && expectedBase !== currentRevision) {
            const conflictResult: StudioDraftWriteResult = {
              ok: false,
              conflict: true,
              currentRevision,
              error: `Stale studio draft revision (expected ${expectedBase}, current ${currentRevision})`,
            };
            recordSaveOutcome(saveOptions?.requestId, conflictResult);
            return conflictResult;
          }

          const nextRevision = currentRevision + 1;
          const draftToStore: StoredStudioDraftPayload = { ...validation.draft };
          delete draftToStore.baseRevision;
          draftToStore.revision = nextRevision;

          const mirrorPath = getMirrorPath();
          if (mirrorPath) {
            if (lease) {
              await lease.assertStillOwned();
            }
            const metadata = mirrorMetadata(entry);
            const receipt = saveOptions?.checkpoint;
            if (receipt) {
              metadata.settled = { ...metadata.settled, [receipt.id]: receipt.seq };
              if (receipt.editId) {
                metadata.resolvedEditIds = [
                  ...(metadata.resolvedEditIds ?? []),
                  receipt.editId,
                ].slice(-32);
              }
            }
            await writeFileAtomic(
              mirrorPath,
              `${JSON.stringify({ ...draftToStore, ...metadata }, null, 2)}\n`,
              lease ? { beforeRename: () => lease.assertStillOwned() } : undefined,
            );
            // This snapshot is authoritative even if the secondary globalState
            // write later stalls or fails. Keep the normal save result separate.
            await saveOptions?.onCommit?.(nextRevision);
          }
          if (lease) {
            await lease.assertStillOwned();
          }
          await store.update(STUDIO_DRAFT_STATE_KEY, draftToStore);
          if (!mirrorPath) await saveOptions?.onCommit?.(nextRevision);
          const okResult: StudioDraftWriteResult = {
            ok: true,
            savedAt: now(),
            revision: nextRevision,
          };
          recordSaveOutcome(saveOptions?.requestId, okResult);
          return okResult;
        } catch (error) {
          const failed: StudioDraftWriteResult = isProfileLockOwnershipError(error)
            ? { ok: false, conflict: true, error: String(error) }
            : { ok: false, error: String(error) };
          recordSaveOutcome(saveOptions?.requestId, failed);
          return failed;
        }
      });
    },

    clearDraft: (): Promise<StudioDraftWriteResult> =>
      enqueue(async (lease) => {
        recentSaveOutcomes.clear();
        const store = getStore();
        if (!store) {
          return { ok: false, error: "Extension globalState unavailable" };
        }
        try {
          if (lease) {
            await lease.assertStillOwned();
          }
          const currentRevision = readCurrentRevision(await readAuthoritativeEntry(store));
          const mirrorPath = getMirrorPath();
          if (mirrorPath) {
            if (lease) {
              await lease.assertStillOwned();
            }
            await writeFileAtomic(
              mirrorPath,
              `${JSON.stringify({ version: 1, cleared: true, revision: currentRevision + 1 }, null, 2)}\n`,
              lease ? { beforeRename: () => lease.assertStillOwned() } : undefined,
            );
          }
          if (lease) {
            await lease.assertStillOwned();
          }
          await store.update(STUDIO_DRAFT_STATE_KEY, undefined);
          return { ok: true, savedAt: now(), revision: currentRevision + 1 };
        } catch (error) {
          if (isProfileLockOwnershipError(error)) {
            return {
              ok: false,
              conflict: true,
              error: String(error),
            };
          }
          return { ok: false, error: String(error) };
        }
      }),
  };
};

export type StudioDraftStorage = ReturnType<typeof createStudioDraftStorage>;
