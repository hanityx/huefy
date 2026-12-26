import { createHash } from "node:crypto";
import {
  callServiceSupabaseRpc,
  computeScopedIpHash,
  isPlainObject,
  isValidUuid,
  parseGuardedJsonPost,
  resolveServiceRpcContext,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from "./_lib/requestGuard.js";

export type DeleteThemeHandlerDeps = {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
};

const DELETE_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

const extractDeleteStatus = (data: unknown): string | null => {
  if (typeof data === "string") return data;
  if (Array.isArray(data)) {
    const first = data[0];
    if (typeof first === "string") return first;
    if (isPlainObject(first)) {
      if (typeof first.status === "string") return first.status;
      if (typeof first.delete_theme_anon === "string") return first.delete_theme_anon;
    }
    return null;
  }
  if (isPlainObject(data) && typeof data.status === "string") {
    return data.status;
  }
  return null;
};

export const createDeleteThemeHandler = ({
  env = process.env,
  fetchImpl = fetch,
}: DeleteThemeHandlerDeps = {}) => {
  return async function handleDeleteTheme(req: ApiRequest, res: ApiResponse): Promise<void> {
    const payload = await parseGuardedJsonPost(req, res, env, { requireOrigin: true });
    if (!payload) return;

    if (
      !isValidUuid(payload.themeId) ||
      typeof payload.deleteToken !== "string" ||
      !DELETE_TOKEN_RE.test(payload.deleteToken)
    ) {
      sendJson(res, 400, { error: "invalid_payload" });
      return;
    }

    const ctx = resolveServiceRpcContext(req, res, env, { routeTag: "api/theme-delete" });
    if (!ctx) return;

    const body = {
      target_theme_id: payload.themeId.trim(),
      provided_hash: createHash("sha256").update(payload.deleteToken).digest("hex"),
      p_ip_hash: computeScopedIpHash("delete:v1", ctx.normalizedIp, ctx.hmacSecret),
    };
    const rpc = await callServiceSupabaseRpc(ctx, "delete_theme_anon", body, res, fetchImpl);
    if (!rpc) return;

    const status = extractDeleteStatus(rpc.data);
    if (status === "deleted") {
      sendJson(res, 200, { deleted: true });
      return;
    }
    if (status === "not_found") {
      sendJson(res, 404, { error: "not_found" });
      return;
    }
    if (status === "forbidden") {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }

    sendJson(res, 502, { error: "invalid_upstream_response" });
  };
};

const defaultHandler = createDeleteThemeHandler();

export default defaultHandler;
