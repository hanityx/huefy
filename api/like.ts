import {
  computeIpHash,
  extractClientIp,
  hasExplicitIpSalt,
  isAllowedOrigin,
  isJsonContentType,
  isValidUuid,
  normalizeClientIp,
  parseRequestBody,
  readHeader,
  resolveLikeIpSecret,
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

let warnedMissingIpSalt = false;

export const createLikeHandler = ({
  env = process.env,
  fetchImpl = fetch,
}: LikeHandlerDeps = {}) => {
  return async function handleLike(req: LikeApiRequest, res: LikeApiResponse): Promise<void> {
    if ((req.method ?? "").toUpperCase() !== "POST") {
      res.setHeader("Allow", "POST");
      sendJson(res, 405, { error: "method_not_allowed" });
      return;
    }

    const originHeader = readHeader(req.headers, "origin");
    if (!isAllowedOrigin(originHeader, req.headers, env)) {
      sendJson(res, 403, { error: "forbidden_origin" });
      return;
    }

    if (!isJsonContentType(req.headers)) {
      sendJson(res, 415, { error: "unsupported_media_type" });
      return;
    }

    let payload: unknown;
    try {
      payload = await parseRequestBody(req);
    } catch {
      sendJson(res, 400, { error: "invalid_payload" });
      return;
    }

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      sendJson(res, 400, { error: "invalid_payload" });
      return;
    }

    const record = payload as Record<string, unknown>;
    if (!isValidUuid(record.themeId) || typeof record.liked !== "boolean") {
      sendJson(res, 400, { error: "invalid_payload" });
      return;
    }

    const themeId = record.themeId.trim();
    const liked = record.liked;

    const normalizedIp = extractClientIp(req);
    if (!normalizedIp) {
      sendJson(res, 400, { error: "missing_client_ip" });
      return;
    }

    const supabaseUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "")
      .trim()
      .replace(/\/+$/, "");
    const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
    const hmacSecret = resolveLikeIpSecret(env);

    if (!supabaseUrl || !serviceRoleKey || !hmacSecret) {
      sendJson(res, 503, { error: "service_unavailable" });
      return;
    }

    if (!hasExplicitIpSalt(env) && !warnedMissingIpSalt && process.env.NODE_ENV !== "test") {
      warnedMissingIpSalt = true;
      console.warn(
        "[api/like] HUEFY_LIKE_IP_SALT / HUEFY_IP_SALT is unset; using a domain-separated key derived from SUPABASE_SERVICE_ROLE_KEY.",
      );
    }

    const ipHash = computeIpHash(normalizedIp, hmacSecret);

    let upstream: Response;
    try {
      upstream = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/toggle_theme_like_anon`, {
        method: "POST",
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          target_theme_id: themeId,
          liked,
          ip_hash: ipHash,
        }),
      });
    } catch {
      sendJson(res, 503, { error: "upstream_unavailable" });
      return;
    }

    if (!upstream.ok) {
      let errPayload: { code?: unknown; message?: unknown } | null = null;
      try {
        errPayload = (await upstream.json()) as { code?: unknown; message?: unknown };
      } catch {
        errPayload = null;
      }

      if (
        upstream.status === 429 ||
        errPayload?.code === "42901" ||
        (typeof errPayload?.message === "string" && /rate limit exceeded/i.test(errPayload.message))
      ) {
        sendJson(res, 429, { error: "rate_limited" });
        return;
      }

      sendJson(res, 502, { error: "upstream_error" });
      return;
    }

    let rows: unknown;
    try {
      rows = await upstream.json();
    } catch {
      sendJson(res, 502, { error: "invalid_upstream_response" });
      return;
    }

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
