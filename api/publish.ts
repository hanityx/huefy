import { createHash, createHmac, randomBytes } from "node:crypto";
import {
  callServiceSupabaseRpc,
  computeScopedIpHash,
  computeSubnetHash,
  isPlainObject,
  isValidUuid,
  parseGuardedJsonPost,
  resolveServiceRpcContext,
  sendJson,
  type ApiRequest,
  type ApiResponse,
  type RpcErrorInfo,
} from "./_lib/requestGuard.js";
import { moderateAuthorHandle, moderateThemeTitle } from "./_lib/titleModeration.js";

export type PublishHandlerDeps = {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  randomBytesImpl?: (size: number) => Buffer;
};

type SanitizedThemeRecipe = {
  schema: 1;
  name: string;
  hue: number;
  mood: "safe" | "bold";
  appearance: "dark" | "light";
  seed: number;
  overrides?: Record<string, string>;
};

const MAX_PUBLISH_BODY_BYTES = 8192;
const MAX_UINT32 = 4294967295;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const ALLOWED_RECIPE_ROLES: ReadonlySet<string> = new Set([
  "background",
  "foreground",
  "selection",
  "activeLine",
  "keyword",
  "string",
  "number",
  "comment",
  "type",
  "function",
  "variable",
  "operator",
  "property",
  "error",
]);

const mapRpcError = ({ code, message }: RpcErrorInfo): [number, string] | null => {
  if (code === "P0002") return [410, "publication_removed"];
  if (code === "23505" || /handle already reserved/i.test(message)) return [409, "handle_reserved"];
  if (code === "22023") return [422, /handle/i.test(message) ? "invalid_handle" : "invalid_title"];
  return null;
};

const sanitizeRecipePayload = (
  rawRecipe: unknown,
  moderatedTitle: string,
): SanitizedThemeRecipe | null => {
  if (!isPlainObject(rawRecipe)) return null;

  if (rawRecipe.schema !== 1) return null;

  const hue = rawRecipe.hue;
  if (typeof hue !== "number" || !Number.isInteger(hue) || hue < 0 || hue > 360) {
    return null;
  }

  const mood = rawRecipe.mood;
  if (mood !== "safe" && mood !== "bold") {
    return null;
  }

  let appearance: "dark" | "light" = "dark";
  if (rawRecipe.appearance !== undefined) {
    if (rawRecipe.appearance !== "dark" && rawRecipe.appearance !== "light") {
      return null;
    }
    appearance = rawRecipe.appearance;
  }

  const seed = rawRecipe.seed;
  if (typeof seed !== "number" || !Number.isInteger(seed) || seed < 0 || seed > MAX_UINT32) {
    return null;
  }

  let sanitizedOverrides: Record<string, string> | undefined;
  if (rawRecipe.overrides !== undefined) {
    if (!isPlainObject(rawRecipe.overrides)) {
      return null;
    }
    const entries = Object.entries(rawRecipe.overrides);
    if (entries.length > ALLOWED_RECIPE_ROLES.size) {
      return null;
    }
    const cleaned: Record<string, string> = {};
    for (const [role, color] of entries.sort(([a], [b]) => a.localeCompare(b))) {
      if (!ALLOWED_RECIPE_ROLES.has(role)) {
        return null;
      }
      if (typeof color !== "string" || !HEX_COLOR_RE.test(color)) {
        return null;
      }
      cleaned[role] = color.toLowerCase();
    }
    if (Object.keys(cleaned).length > 0) {
      sanitizedOverrides = cleaned;
    }
  }

  return {
    schema: 1,
    name: moderatedTitle,
    hue,
    mood,
    appearance,
    seed,
    ...(sanitizedOverrides ? { overrides: sanitizedOverrides } : {}),
  };
};

export const createPublishHandler = ({
  env = process.env,
  fetchImpl = fetch,
  randomBytesImpl = randomBytes,
}: PublishHandlerDeps = {}) => {
  return async function handlePublish(req: ApiRequest, res: ApiResponse): Promise<void> {
    const payload = await parseGuardedJsonPost(req, res, env, {
      requireOrigin: true,
      maxBodyBytes: MAX_PUBLISH_BODY_BYTES,
      disabledError: env.HUEFY_ANON_PUBLISH_DISABLED === "1" ? "publish_disabled" : undefined,
    });
    if (!payload) return;

    const moderated = moderateThemeTitle(payload.name);
    if (!moderated.ok) {
      sendJson(res, 422, { error: moderated.code });
      return;
    }

    const moderatedHandle = moderateAuthorHandle(payload.handle);
    if (!moderatedHandle.ok) {
      sendJson(res, 422, { error: moderatedHandle.code });
      return;
    }

    const sanitizedRecipe = sanitizeRecipePayload(payload.recipe, moderated.title);
    if (!sanitizedRecipe) {
      sendJson(res, 400, { error: "invalid_payload" });
      return;
    }

    let parentId: string | null = null;
    if (payload.parentId !== undefined && payload.parentId !== null) {
      if (!isValidUuid(payload.parentId)) {
        sendJson(res, 400, { error: "invalid_payload" });
        return;
      }
      parentId = payload.parentId.trim();
    }

    const { requestId } = payload;
    if (requestId !== undefined && !isValidUuid(requestId)) {
      sendJson(res, 400, { error: "invalid_payload" });
      return;
    }

    const ctx = resolveServiceRpcContext(req, res, env, { routeTag: "api/publish" });
    if (!ctx) return;
    const { normalizedIp, hmacSecret } = ctx;

    const ipHash = computeScopedIpHash("publish:v1", normalizedIp, hmacSecret);
    const subnetHash = computeSubnetHash("publish:v1", normalizedIp, hmacSecret);
    // Recover the same delete right on retry, even after a network change.
    // Legacy clients without an intent ID still get a fresh random token.
    // Pin the previous effective key before rotating the IP salt. Changing the
    // receipt key itself would make outstanding requests look like new posts.
    const receiptSecret = env.HUEFY_PUBLISH_RECEIPT_SECRET?.trim() || hmacSecret;
    const deleteToken = requestId
      ? createHmac("sha256", receiptSecret)
          .update("huefy:anon-publish:v1:")
          .update(JSON.stringify([requestId, moderatedHandle.handle, parentId, sanitizedRecipe]))
          .digest("base64url")
      : randomBytesImpl(32).toString("base64url");
    const deleteTokenHash = createHash("sha256").update(deleteToken).digest("hex");

    const rpcName = requestId ? "publish_theme_anon_once" : "publish_theme_anon";
    const body = {
      theme_name: moderated.title,
      theme_recipe: sanitizedRecipe,
      parent: parentId,
      p_ip_hash: ipHash,
      p_subnet_hash: subnetHash,
      p_delete_token_hash: deleteTokenHash,
      p_handle: moderatedHandle.handle,
    };
    const rpc = await callServiceSupabaseRpc(ctx, rpcName, body, res, fetchImpl, mapRpcError);
    if (!rpc) return;

    const rows = rpc.data;
    const firstRow = Array.isArray(rows) ? rows[0] : rows;
    if (!isPlainObject(firstRow)) {
      sendJson(res, 502, { error: "invalid_upstream_response" });
      return;
    }

    sendJson(res, 201, { theme: firstRow, deleteToken });
  };
};

const defaultHandler = createPublishHandler();

export default defaultHandler;
