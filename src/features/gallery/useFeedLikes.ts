import { useEffect, useRef, useState } from "react";
import {
  fetchMyLikedThemeIds,
  incrementInstall,
  LikeRateLimitError,
  likeTheme,
  supabaseConfigured,
  unlikeTheme,
} from "@/shared/infra/supabaseFeed";
import { isSignedIn } from "@/shared/infra/supabaseAuth";
import { isGithubAuthEnabled } from "@/shared/infra/supabaseConfig";

const isActiveAuthSession = () =>
  Boolean(supabaseConfigured && isGithubAuthEnabled() && isSignedIn());

const ANON_LIKED_THEME_IDS_KEY = "huefy.liked.theme_ids";
const AUTH_LIKED_THEME_IDS_KEY = "huefy.liked.auth.theme_ids";
const AUTH_CHANGE_EVENT = "huefy:auth-changed";
const LIKE_ERROR_DISMISS_MS = 4000;

export type LikeErrorKind = "rate_limited" | "failed";

type ParsedLikeSettlement = {
  isLiked?: boolean;
  likeCount?: number;
};

const readStoredLikedIdsForKey = (key: string): Set<string> | null => {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return new Set(
      Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [],
    );
  } catch {
    return new Set<string>();
  }
};

const readInitialLikedIds = (signedIn: boolean): Set<string> => {
  if (!signedIn) {
    return readStoredLikedIdsForKey(ANON_LIKED_THEME_IDS_KEY) ?? new Set<string>();
  }
  const authStored = readStoredLikedIdsForKey(AUTH_LIKED_THEME_IDS_KEY);
  if (authStored !== null) return authStored;
  return readStoredLikedIdsForKey(ANON_LIKED_THEME_IDS_KEY) ?? new Set<string>();
};

const writeStoredLikedIds = (signedIn: boolean, ids: Set<string>) => {
  if (typeof window === "undefined") return;
  const key = signedIn ? AUTH_LIKED_THEME_IDS_KEY : ANON_LIKED_THEME_IDS_KEY;
  try {
    window.localStorage.setItem(key, JSON.stringify(Array.from(ids)));
  } catch {
    /* ignore */
  }
};

const parseSettledLikeResult = (raw: unknown): ParsedLikeSettlement | null => {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (!candidate || typeof candidate !== "object") return null;
  const record = candidate as Record<string, unknown>;
  const isLiked =
    typeof record.isLiked === "boolean"
      ? record.isLiked
      : typeof record.is_liked === "boolean"
        ? record.is_liked
        : typeof record.liked === "boolean"
          ? record.liked
          : undefined;
  const rawCount = record.likeCount ?? record.like_count;
  const numericCount =
    typeof rawCount === "number" || typeof rawCount === "string" ? Number(rawCount) : Number.NaN;
  const likeCount = Number.isFinite(numericCount) && numericCount >= 0 ? numericCount : undefined;
  if (isLiked === undefined && likeCount === undefined) return null;
  return { isLiked, likeCount };
};

// Shared like/install state for any view that renders theme cards (feed,
// profile, detail). Separates in-flight optimistic deltas from settled server
// counts so sorting/refetching never double-counts, reconciles signed-in likes
// against server truth without letting stale hydration clobber newer mutations,
// and isolates signed-in cache from anonymous local intent.
export function useFeedLikes() {
  const [signedIn, setSignedIn] = useState<boolean>(() => isActiveAuthSession());
  const [myLikes, setMyLikes] = useState<Set<string>>(() =>
    readInitialLikedIds(isActiveAuthSession()),
  );
  const [pendingDelta, setPendingDelta] = useState<Record<string, number>>({});
  const [localDelta, setLocalDelta] = useState<Record<string, number>>({});
  const [settledCounts, setSettledCounts] = useState<Record<string, number>>({});
  const [likeError, setLikeError] = useState<LikeErrorKind | null>(null);
  const mountedRef = useRef(true);
  const pendingLikesRef = useRef<Set<string>>(new Set());
  const mutationSeqRef = useRef(0);
  const lastMutatedSeqRef = useRef<Map<string, number>>(new Map());
  const authEpochRef = useRef(0);
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (errorTimerRef.current !== null) {
        clearTimeout(errorTimerRef.current);
        errorTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
    const onAuthChanged = () => {
      if (!mountedRef.current) return;
      const nextSignedIn = isActiveAuthSession();
      authEpochRef.current += 1;
      pendingLikesRef.current.clear();
      lastMutatedSeqRef.current.clear();
      setSignedIn(nextSignedIn);
      setMyLikes(readInitialLikedIds(nextSignedIn));
      setPendingDelta({});
      setLocalDelta({});
      setSettledCounts({});
      setLikeError(null);
    };
    window.addEventListener(AUTH_CHANGE_EVENT, onAuthChanged);
    return () => {
      window.removeEventListener?.(AUTH_CHANGE_EVENT, onAuthChanged);
    };
  }, []);

  const flashLikeError = (kind: LikeErrorKind) => {
    if (!mountedRef.current) return;
    setLikeError(kind);
    if (errorTimerRef.current !== null) {
      clearTimeout(errorTimerRef.current);
    }
    errorTimerRef.current = setTimeout(() => {
      errorTimerRef.current = null;
      if (mountedRef.current) setLikeError(null);
    }, LIKE_ERROR_DISMISS_MS);
  };

  useEffect(() => {
    if (!supabaseConfigured || !signedIn) return;
    let cancelled = false;
    const hydrationStartSeq = mutationSeqRef.current;
    const hydrationEpoch = authEpochRef.current;
    fetchMyLikedThemeIds()
      .then((ids) => {
        if (
          cancelled ||
          !mountedRef.current ||
          authEpochRef.current !== hydrationEpoch ||
          !isActiveAuthSession()
        ) {
          return;
        }
        const serverSet = new Set(ids);
        setMyLikes((prev) => {
          const next = new Set(serverSet);
          // Preserve only items mutated locally after this hydration request began
          // or still in-flight; all other items reconcile strictly to server truth.
          for (const [mutatedId, seq] of lastMutatedSeqRef.current.entries()) {
            if (seq > hydrationStartSeq || pendingLikesRef.current.has(mutatedId)) {
              if (prev.has(mutatedId)) next.add(mutatedId);
              else next.delete(mutatedId);
            }
          }
          writeStoredLikedIds(true, next);
          return next;
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [signedIn]);

  const toggleLike = (id?: string) => {
    if (!id || pendingLikesRef.current.has(id)) return;
    const currentlySignedIn = isActiveAuthSession();
    const wasLiked = myLikes.has(id);
    const optimisticLiked = !wasLiked;
    const optimisticStep = wasLiked ? -1 : 1;
    const mutationEpoch = authEpochRef.current;
    const mutationSeq = ++mutationSeqRef.current;

    lastMutatedSeqRef.current.set(id, mutationSeq);
    pendingLikesRef.current.add(id);
    setLikeError(null);
    setMyLikes((prev) => {
      const next = new Set(prev);
      if (optimisticLiked) next.add(id);
      else next.delete(id);
      writeStoredLikedIds(currentlySignedIn, next);
      return next;
    });
    setPendingDelta((prev) => ({ ...prev, [id]: optimisticStep }));

    const action = wasLiked ? unlikeTheme(id) : likeTheme(id);
    action
      .then((rawResult) => {
        if (authEpochRef.current !== mutationEpoch) return;
        const settled = parseSettledLikeResult(rawResult);
        const confirmedLiked = settled?.isLiked ?? optimisticLiked;
        const writeSignedIn = isActiveAuthSession();

        if (!mountedRef.current) {
          const stored = readInitialLikedIds(writeSignedIn);
          if (confirmedLiked) stored.add(id);
          else stored.delete(id);
          writeStoredLikedIds(writeSignedIn, stored);
          return;
        }

        setMyLikes((prev) => {
          const next = new Set(prev);
          if (confirmedLiked) next.add(id);
          else next.delete(id);
          writeStoredLikedIds(writeSignedIn, next);
          return next;
        });
        setPendingDelta((prev) => {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });

        if (settled?.likeCount !== undefined) {
          const confirmedCount = settled.likeCount;
          setSettledCounts((prev) => ({ ...prev, [id]: confirmedCount }));
          setLocalDelta((prev) => {
            if (!(id in prev)) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
        } else if (!supabaseConfigured) {
          setLocalDelta((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + optimisticStep }));
        } else {
          setSettledCounts((prev) => {
            if (prev[id] === undefined) return prev;
            return { ...prev, [id]: Math.max(0, prev[id] + optimisticStep) };
          });
        }
      })
      .catch((error: unknown) => {
        if (authEpochRef.current !== mutationEpoch) return;
        const rollbackSignedIn = isActiveAuthSession();
        const stored = readInitialLikedIds(rollbackSignedIn);
        if (wasLiked) stored.add(id);
        else stored.delete(id);
        writeStoredLikedIds(rollbackSignedIn, stored);
        if (!mountedRef.current) return;
        setMyLikes((prev) => {
          const next = new Set(prev);
          if (wasLiked) next.add(id);
          else next.delete(id);
          return next;
        });
        setPendingDelta((prev) => {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
        flashLikeError(error instanceof LikeRateLimitError ? "rate_limited" : "failed");
      })
      .finally(() => {
        pendingLikesRef.current.delete(id);
      });
  };

  const onInstall = (id?: string) => {
    if (!id) return;
    void incrementInstall(id).catch(() => {});
  };

  const likedOf = (id?: string) => Boolean(id && myLikes.has(id));
  const deltaOf = (id?: string) => (id ? (localDelta[id] ?? 0) + (pendingDelta[id] ?? 0) : 0);
  const countOf = (id: string | undefined, baseCount: number) => {
    const safeBase = Number.isFinite(baseCount) && baseCount >= 0 ? baseCount : 0;
    if (!id) return safeBase;
    const pending = pendingDelta[id] ?? 0;
    const settled = settledCounts[id];
    if (settled !== undefined) {
      return Math.max(0, settled + pending);
    }
    const local = localDelta[id] ?? 0;
    return Math.max(0, safeBase + local + pending);
  };

  return { toggleLike, onInstall, likedOf, deltaOf, countOf, likeError };
}
