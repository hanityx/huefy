import { mkdir, open, rename, rm, utimes, writeFile } from "node:fs/promises";
import * as path from "node:path";

const RETRYABLE_RENAME_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);
const RETRYABLE_LOCK_CODES = new Set(["EEXIST", "EPERM", "EACCES", "EBUSY"]);
const RENAME_BACKOFF_MS = [15, 30, 60, 120, 240];

let tempFileCounter = 0;
let lockTokenCounter = 0;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const getErrorCode = (error: unknown): string | undefined =>
  error && typeof error === "object" && "code" in error
    ? String((error as { code?: unknown }).code)
    : undefined;

export type WriteFileAtomicOptions = {
  retryDelaysMs?: readonly number[];
  renameFn?: (oldPath: string, newPath: string) => Promise<void>;
  beforeRename?: () => Promise<void>;
};

/**
 * Write UTF-8 content atomically via a unique temp file in the target directory
 * and rename into place, retrying transient Windows file-lock errors (EPERM/EACCES/EBUSY)
 * and always cleaning up the temp file on failure.
 */
export const writeFileAtomic = async (
  filePath: string,
  content: string,
  options: WriteFileAtomicOptions = {},
): Promise<void> => {
  const retryDelays = options.retryDelaysMs ?? RENAME_BACKOFF_MS;
  const renameFn = options.renameFn ?? rename;
  await mkdir(path.dirname(filePath), { recursive: true });

  tempFileCounter += 1;
  const suffix = `${process.pid}.${Date.now()}.${tempFileCounter}.${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  const tmpPath = `${filePath}.${suffix}.tmp`;

  try {
    await writeFile(tmpPath, content, "utf8");

    let attempt = 0;
    while (true) {
      if (options.beforeRename) {
        await options.beforeRename();
      }
      try {
        await renameFn(tmpPath, filePath);
        return;
      } catch (error) {
        const code = getErrorCode(error);
        if (code && RETRYABLE_RENAME_CODES.has(code) && attempt < retryDelays.length) {
          await sleep(retryDelays[attempt]);
          attempt += 1;
          continue;
        }
        throw error;
      }
    }
  } catch (error) {
    await rm(tmpPath, { force: true }).catch(() => undefined);
    throw error;
  }
};

export type ProfileFileLockOptions = {
  timeoutMs?: number;
  staleMs?: number;
  pollMs?: number;
  heartbeatMs?: number;
  now?: () => number;
  openFn?: typeof open;
};

class ProfileLockOwnershipError extends Error {
  readonly code = "ELOCKLOST";
  constructor(lockPath: string) {
    super(`Profile lock ownership lost before commit: ${lockPath}`);
    this.name = "ProfileLockOwnershipError";
  }
}

export const isProfileLockOwnershipError = (error: unknown): boolean =>
  error instanceof ProfileLockOwnershipError ||
  (error !== null &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: unknown }).code === "ELOCKLOST");

export type ProfileFileLockLease = {
  readonly ownerToken: string;
  readonly ownerIno: number | null;
  isStillOwned: () => Promise<boolean>;
  assertStillOwned: () => Promise<void>;
};

type LockPayload = {
  token: string;
  pid: number;
  acquiredAt: number;
};

type LockGenerationSnapshot = {
  pid?: number;
  token: string | null;
  ino: number;
  mtimeMs: number;
};

/**
 * Inspect BOTH metadata (ino, mtimeMs) and ownership token from a single open
 * file descriptor so metadata and payload ALWAYS belong to the same lock generation.
 */
const inspectLockGeneration = async (lockPath: string): Promise<LockGenerationSnapshot | null> => {
  let fh: Awaited<ReturnType<typeof open>> | null = null;
  try {
    fh = await open(lockPath, "r");
    const [info, raw] = await Promise.all([fh.stat(), fh.readFile("utf8")]);
    let token: string | null = null;
    let pid: number | undefined;
    try {
      const parsed = JSON.parse(raw) as Partial<LockPayload>;
      if (typeof parsed.token === "string" && parsed.token.length > 0) {
        token = parsed.token;
        pid = parsed.pid;
      }
    } catch {
      token = null;
    }
    return {
      token,
      pid,
      ino: info.ino,
      mtimeMs: info.mtimeMs,
    };
  } catch {
    return null;
  } finally {
    if (fh) {
      await fh.close().catch(() => undefined);
    }
  }
};

const releaseOwnedLock = async (
  lockPath: string,
  ownerToken: string,
  ownerIno: number | null,
): Promise<void> => {
  const snapshot = await inspectLockGeneration(lockPath);
  if (!snapshot) return;
  if (snapshot.token !== ownerToken) return;
  if (ownerIno !== null && snapshot.ino !== ownerIno) return;
  await rm(lockPath, { force: true }).catch(() => undefined);
};

// A crashed host can leave a fresh lock whose expiry exceeds the next
// operation's deadline. Only a definite "no such process" permits early takeover.
const ownerExited = ({ pid }: LockGenerationSnapshot) => {
  if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0 || pid === process.pid)
    return false;
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return getErrorCode(error) === "ESRCH";
  }
};

/**
 * Serialize stale-lock eviction using an exclusive takeover guard and re-verify
 * the exact same generation (inode + ownership token + staleness) before unlinking.
 */
const tryEvictStaleLock = async (
  lockPath: string,
  staleMs: number,
  nowFn: () => number,
  openFn: typeof open = open,
): Promise<boolean> => {
  const firstSnap = await inspectLockGeneration(lockPath);
  if (!firstSnap || (nowFn() - firstSnap.mtimeMs <= staleMs && !ownerExited(firstSnap))) {
    return false;
  }

  const guardPath = `${lockPath}.evict.guard`;
  let guardHandle: Awaited<ReturnType<typeof open>> | null = null;
  let guardCreated = false;
  try {
    guardHandle = await openFn(guardPath, "wx");
    guardCreated = true;
    await guardHandle.writeFile(`${process.pid}:${nowFn()}\n`, "utf8");
    const toClose = guardHandle;
    guardHandle = null;
    await toClose.close();
  } catch (error) {
    if (guardHandle) {
      await guardHandle.close().catch(() => undefined);
    }
    if (guardCreated) {
      await rm(guardPath, { force: true }).catch(() => undefined);
    }
    if (!guardCreated && getErrorCode(error) === "EEXIST") {
      const guardSnap = await inspectLockGeneration(guardPath);
      if (guardSnap && nowFn() - guardSnap.mtimeMs > Math.min(staleMs, 5000)) {
        await rm(guardPath, { force: true }).catch(() => undefined);
      }
    }
    return false;
  }

  try {
    const confirmedSnap = await inspectLockGeneration(lockPath);
    if (
      confirmedSnap &&
      confirmedSnap.ino === firstSnap.ino &&
      confirmedSnap.token === firstSnap.token &&
      (nowFn() - confirmedSnap.mtimeMs > staleMs || ownerExited(confirmedSnap))
    ) {
      await rm(lockPath, { force: true }).catch(() => undefined);
      return true;
    }
    return false;
  } finally {
    await rm(guardPath, { force: true }).catch(() => undefined);
  }
};

/**
 * Cross-window / cross-process advisory file lock backed by O_CREAT|O_EXCL (`wx`)
 * with single-FD generation inspection, serialized stale takeover, ownership-verified
 * release, live-owner heartbeat refresh, live ownership verification lease, and strict
 * deadline enforcement before every retry AND after acquisition.
 */
export const withProfileFileLock = async <T>(
  lockPath: string,
  operation: (lease: ProfileFileLockLease) => Promise<T>,
  options: ProfileFileLockOptions = {},
): Promise<T> => {
  const timeoutMs = options.timeoutMs ?? 8000;
  const staleMs = options.staleMs ?? 15000;
  const pollMs = options.pollMs ?? 20;
  const nowFn = options.now ?? Date.now;
  const openFn = options.openFn ?? open;
  const heartbeatMs = options.heartbeatMs ?? Math.max(50, Math.min(4000, Math.floor(staleMs / 3)));

  await mkdir(path.dirname(lockPath), { recursive: true });
  lockTokenCounter += 1;
  const ownerToken = `${process.pid}-${nowFn()}-${lockTokenCounter}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
  const deadline = nowFn() + timeoutMs;
  let ownerIno: number | null = null;
  let lastHeartbeatAt = nowFn();

  while (true) {
    if (nowFn() >= deadline) {
      throw new Error(`Timed out waiting for profile lock: ${lockPath}`);
    }

    try {
      const handle = await openFn(lockPath, "wx");
      let wrotePayload = false;
      try {
        const acquiredAt = nowFn();
        const payload: LockPayload = {
          token: ownerToken,
          pid: process.pid,
          acquiredAt,
        };
        await handle.writeFile(`${JSON.stringify(payload)}\n`, "utf8");
        if (typeof handle.stat === "function") {
          const info = await handle.stat().catch(() => null);
          ownerIno = info ? info.ino : null;
        }
        lastHeartbeatAt = acquiredAt;
        wrotePayload = true;
      } finally {
        await handle.close().catch(() => undefined);
        if (!wrotePayload) {
          await rm(lockPath, { force: true }).catch(() => undefined);
        }
      }
      if (options.now) {
        const ts = new Date(lastHeartbeatAt);
        await utimes(lockPath, ts, ts).catch(() => undefined);
      }

      // Enforce deadline AFTER acquisition as well: release late acquisition safely instead of entering.
      if (nowFn() >= deadline) {
        await releaseOwnedLock(lockPath, ownerToken, ownerIno);
        throw new Error(`Timed out waiting for profile lock: ${lockPath}`);
      }
      break;
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.startsWith("Timed out waiting for profile lock")
      ) {
        throw error;
      }
      const code = getErrorCode(error);
      if (!code || !RETRYABLE_LOCK_CODES.has(code)) {
        throw error;
      }

      if (nowFn() >= deadline) {
        throw new Error(`Timed out waiting for profile lock: ${lockPath}`);
      }

      if (code === "EEXIST") {
        const evicted = await tryEvictStaleLock(lockPath, staleMs, nowFn, openFn);
        if (evicted && nowFn() < deadline) {
          continue;
        }
      }

      const remaining = deadline - nowFn();
      if (remaining <= 0) {
        throw new Error(`Timed out waiting for profile lock: ${lockPath}`);
      }
      const delay = Math.min(remaining, pollMs + Math.floor(Math.random() * 15));
      await sleep(Math.max(1, delay));
    }
  }

  const isStillOwned = async (): Promise<boolean> => {
    const snap = await inspectLockGeneration(lockPath);
    if (!snap) return false;
    if (snap.token !== ownerToken) return false;
    if (ownerIno !== null && snap.ino !== ownerIno) return false;
    const currentNow = nowFn();
    if (currentNow - lastHeartbeatAt > staleMs) return false;
    if (currentNow - snap.mtimeMs > staleMs) return false;
    return true;
  };

  const assertStillOwned = async (): Promise<void> => {
    if (!(await isStillOwned())) {
      throw new ProfileLockOwnershipError(lockPath);
    }
  };

  const lease: ProfileFileLockLease = {
    ownerToken,
    ownerIno,
    isStillOwned,
    assertStillOwned,
  };

  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  if (heartbeatMs > 0) {
    heartbeatTimer = setInterval(() => {
      void (async () => {
        const snap = await inspectLockGeneration(lockPath);
        if (!snap || snap.token !== ownerToken) return;
        if (ownerIno !== null && snap.ino !== ownerIno) return;
        const currentNow = nowFn();
        if (currentNow - lastHeartbeatAt > staleMs) return;
        const ts = new Date(currentNow);
        await utimes(lockPath, ts, ts).catch(() => undefined);
        lastHeartbeatAt = currentNow;
      })();
    }, heartbeatMs);
    if (typeof heartbeatTimer.unref === "function") {
      heartbeatTimer.unref();
    }
  }

  try {
    return await operation(lease);
  } finally {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
    }
    await releaseOwnedLock(lockPath, ownerToken, ownerIno);
  }
};
