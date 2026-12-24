import { createHash, createHmac, randomBytes } from "node:crypto";
import {
  computeScopedIpHash,
  computeSubnetHash,
  extractClientIp,
  hasExplicitIpSalt,
  isAllowedOrigin,
  isJsonContentType,
  isValidUuid,
  parseRequestBody,
  readHeader,
  resolveIpHashSecret,
  sendJson,
  type ApiRequest,
  type ApiResponse,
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

let warnedMissingIpSalt = false;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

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
    if ((req.method ?? "").toUpperCase() !== "POST") {
      res.setHeader("Allow", "POST");
      sendJson(res, 405, { error: "method_not_allowed" });
      return;
    }

    const originHeader = readHeader(req.headers, "origin");
    if (!isAllowedOrigin(originHeader, req.headers, env, { requireOrigin: true })) {
      sendJson(res, 403, { error: "forbidden_origin" });
      return;
    }

    if (!isJsonContentType(req.headers)) {
      sendJson(res, 415, { error: "unsupported_media_type" });
      return;
    }

    if (env.HUEFY_ANON_PUBLISH_DISABLED === "1") {
      sendJson(res, 503, { error: "publish_disabled" });
      return;
    }

    let payload: unknown;
    try {
      payload = await parseRequestBody(req, MAX_PUBLISH_BODY_BYTES);
    } catch {
      sendJson(res, 400, { error: "invalid_payload" });
      return;
    }

    if (!isPlainObject(payload)) {
      sendJson(res, 400, { error: "invalid_payload" });
      return;
    }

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

    const normalizedIp = extractClientIp(req);
    if (!normalizedIp) {
      sendJson(res, 400, { error: "missing_client_ip" });
      return;
    }

    const supabaseUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "")
      .trim()
      .replace(/\/+$/, "");
    const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
    const hmacSecret = resolveIpHashSecret(env);

    if (!supabaseUrl || !serviceRoleKey || !hmacSecret) {
      sendJson(res, 503, { error: "service_unavailable" });
      return;
    }

    if (!hasExplicitIpSalt(env) && !warnedMissingIpSalt && process.env.NODE_ENV !== "test") {
      warnedMissingIpSalt = true;
      console.warn(
        "[api/publish] HUEFY_IP_SALT / HUEFY_LIKE_IP_SALT is unset; using a domain-separated key derived from SUPABASE_SERVICE_ROLE_KEY.",
      );
    }

    const ipHash = computeScopedIpHash("publish:v1", normalizedIp, hmacSecret);
    const subnetHash = computeSubnetHash("publish:v1", normalizedIp, hmacSecret);
    const { requestId } = payload;
    if (requestId !== undefined && !isValidUuid(requestId)) {
      sendJson(res, 400, { error: "invalid_payload" });
      return;
    }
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

    let upstream: Response;
    try {
      const rpc = requestId ? "publish_theme_anon_once" : "publish_theme_anon";
      upstream = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/${rpc}`, {
        method: "POST",
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          theme_name: moderated.title,
          theme_recipe: sanitizedRecipe,
          parent: parentId,
          p_ip_hash: ipHash,
          p_subnet_hash: subnetHash,
          p_delete_token_hash: deleteTokenHash,
          p_handle: moderatedHandle.handle,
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

      const errMessage = typeof errPayload?.message === "string" ? errPayload.message : "";

      if (
        upstream.status === 429 ||
        errPayload?.code === "42901" ||
        /rate limit exceeded/i.test(errMessage)
      ) {
        sendJson(res, 429, { error: "rate_limited" });
        return;
      }

      if (errPayload?.code === "P0002") {
        sendJson(res, 410, { error: "publication_removed" });
        return;
      }

      if (errPayload?.code === "23505" || /handle already reserved/i.test(errMessage)) {
        sendJson(res, 409, { error: "handle_reserved" });
        return;
      }

      if (errPayload?.code === "22023") {
        if (/handle/i.test(errMessage)) {
          sendJson(res, 422, { error: "invalid_handle" });
          return;
        }
        sendJson(res, 422, { error: "invalid_title" });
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
