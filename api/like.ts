import {
  callServiceSupabaseRpc,
  computeIpHash,
  extractClientIp,
  isAllowedOrigin,
  isJsonContentType,
  isValidUuid,
  normalizeClientIp,
  parseGuardedJsonPost,
  resolveLikeIpSecret,
  resolveServiceRpcContext,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from "./_lib/requestGuard.js";

export type LikeApiRequest = ApiRequest;
export type LikeApiResponse = ApiResponse;

export type LikeHandlerDeps = {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
};

export {
  computeIpHash,
  extractClientIp,
  isAllowedOrigin,
  isJsonContentType,
  isValidUuid,
  normalizeClientIp,
  resolveLikeIpSecret,
};

export const createLikeHandler = ({
  env = process.env,
  fetchImpl = fetch,
}: LikeHandlerDeps = {}) => {
  return async function handleLike(req: LikeApiRequest, res: LikeApiResponse): Promise<void> {
    const record = await parseGuardedJsonPost(req, res, env, { requireOrigin: false });
    if (!record) return;

    if (!isValidUuid(record.themeId) || typeof record.liked !== "boolean") {
      sendJson(res, 400, { error: "invalid_payload" });
      return;
    }

    const themeId = record.themeId.trim();
    const liked = record.liked;

    const ctx = resolveServiceRpcContext(req, res, env, {
      routeTag: "api/like",
      resolveSecret: resolveLikeIpSecret,
    });
    if (!ctx) return;

    const body = {
      target_theme_id: themeId,
      liked,
      ip_hash: computeIpHash(ctx.normalizedIp, ctx.hmacSecret),
    };
    const rpc = await callServiceSupabaseRpc(ctx, "toggle_theme_like_anon", body, res, fetchImpl);
    if (!rpc) return;

    const rows = rpc.data;
    if (!Array.isArray(rows) || rows.length === 0) {
      sendJson(res, 404, { error: "not_found" });
      return;
    }

    const first = rows[0] as { is_liked?: unknown; like_count?: unknown } | undefined;
    const resolvedLiked = typeof first?.is_liked === "boolean" ? first.is_liked : liked;
    const numericCount = Number(first?.like_count);
    const likeCount = Number.isFinite(numericCount) && numericCount >= 0 ? numericCount : 0;

    sendJson(res, 200, { liked: resolvedLiked, likeCount });
  };
};

const defaultHandler = createLikeHandler();

export default defaultHandler;
