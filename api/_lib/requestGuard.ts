import { createHash, createHmac } from "node:crypto";
import { isIP } from "node:net";

export type ApiHeaders = Record<string, string | string[] | undefined>;

export type ApiRequest = {
  method?: string;
  headers: ApiHeaders;
  body?: unknown;
  socket?: { remoteAddress?: string | null } | null;
  [Symbol.asyncIterator]?: () => AsyncIterator<Buffer | string>;
};

export type ApiResponse = {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: (chunk?: string) => void;
};

export type OriginCheckOptions = {
  requireOrigin?: boolean;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_MAX_BODY_BYTES = 4096;

export const readHeader = (headers: ApiHeaders, name: string): string | null => {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== target) continue;
    if (typeof value === "string") {
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : null;
    }
    if (Array.isArray(value)) {
      const joined = value
        .map((entry) => entry.trim())
        .filter(Boolean)
        .join(", ");
      return joined.length > 0 ? joined : null;
    }
  }
  return null;
};

export const sendJson = (
  res: ApiResponse,
  status: number,
  payload: Record<string, unknown>,
): void => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
};

export const isValidUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID_RE.test(value.trim());

/**
 * Require an explicit `application/json` media type (ignoring optional parameters like
 * `; charset=utf-8`) to block cross-origin `text/plain` / form-encoded CSRF preflight bypasses.
 */
export const isJsonContentType = (headers: ApiHeaders): boolean => {
  const raw = readHeader(headers, "content-type");
  if (!raw) return false;
  const mediaType = raw.split(";")[0]?.trim().toLowerCase() ?? "";
  return mediaType === "application/json";
};

const expandIpv6Hextets = (ipv6: string): string[] | null => {
  let addr = ipv6;

  // Convert trailing embedded IPv4 (e.g. 64:ff9b::192.0.2.128) into two hextets.
  const lastColon = addr.lastIndexOf(":");
  if (lastColon >= 0) {
    const tail = addr.slice(lastColon + 1);
    if (tail.includes(".") && isIP(tail) === 4) {
      const octets = tail.split(".").map((part) => Number.parseInt(part, 10));
      if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
        return null;
      }
      const hi = ((octets[0] << 8) | octets[1]).toString(16);
      const lo = ((octets[2] << 8) | octets[3]).toString(16);
      addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
    }
  }

  const doubleColonParts = addr.split("::");
  if (doubleColonParts.length > 2) return null;

  let rawHextets: string[];
  if (doubleColonParts.length === 2) {
    const left = doubleColonParts[0] ? doubleColonParts[0].split(":") : [];
    const right = doubleColonParts[1] ? doubleColonParts[1].split(":") : [];
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    rawHextets = [...left, ...Array<string>(missing).fill("0"), ...right];
  } else {
    rawHextets = addr.split(":");
  }

  if (rawHextets.length !== 8) return null;

  const padded: string[] = [];
  for (const part of rawHextets) {
    if (!/^[0-9a-f]{1,4}$/i.test(part)) return null;
    padded.push(Number.parseInt(part, 16).toString(16).padStart(4, "0"));
  }
  return padded;
};

export const normalizeClientIp = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  let candidate = raw.split(",")[0]?.trim() ?? "";
  if (!candidate) return null;

  // Handle bracketed IPv6 with optional port: [2001:db8::1]:443
  if (candidate.startsWith("[")) {
    const closeIdx = candidate.indexOf("]");
    if (closeIdx <= 1) return null;
    candidate = candidate.slice(1, closeIdx);
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(candidate)) {
    // Handle IPv4 with port: 203.0.113.5:54321
    candidate = candidate.slice(0, candidate.lastIndexOf(":"));
  }

  // Strip dotted IPv4-mapped IPv6 prefix (::ffff:203.0.113.5 -> 203.0.113.5)
  if (/^::ffff:/i.test(candidate)) {
    const mapped = candidate.slice(7);
    if (isIP(mapped) === 4) {
      candidate = mapped;
    }
  }

  // Strip optional IPv6 zone identifier (%eth0)
  const zoneIdx = candidate.indexOf("%");
  if (zoneIdx > 0) {
    candidate = candidate.slice(0, zoneIdx);
  }

  candidate = candidate.toLowerCase();
  const family = isIP(candidate);
  if (family === 0) return null;

  // Also unwrap hex-encoded IPv4-mapped IPv6 (::ffff:cb00:7105 -> 203.0.113.5)
  if (family === 6) {
    const hextets = expandIpv6Hextets(candidate);
    if (
      hextets &&
      hextets[0] === "0000" &&
      hextets[1] === "0000" &&
      hextets[2] === "0000" &&
      hextets[3] === "0000" &&
      hextets[4] === "0000" &&
      hextets[5] === "ffff"
    ) {
      const hi = Number.parseInt(hextets[6], 16);
      const lo = Number.parseInt(hextets[7], 16);
      return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    }
  }

  return candidate;
};

export const extractClientIp = (req: Pick<ApiRequest, "headers" | "socket">): string | null => {
  const candidates = [
    readHeader(req.headers, "x-vercel-forwarded-for"),
    readHeader(req.headers, "x-real-ip"),
    readHeader(req.headers, "x-forwarded-for"),
    req.socket?.remoteAddress ?? null,
  ];
  for (const raw of candidates) {
    const normalized = normalizeClientIp(raw);
    if (normalized) return normalized;
  }
  return null;
};

export const normalizeIpKey = (normalizedIp: string): string => {
  const ip = normalizeClientIp(normalizedIp) ?? normalizedIp.trim().toLowerCase();
  if (isIP(ip) === 4) return ip;
  if (isIP(ip) === 6) {
    const hextets = expandIpv6Hextets(ip);
    if (hextets) {
      return `${hextets.slice(0, 4).join(":")}::/64`;
    }
  }
  return ip;
};

export const normalizeSubnetKey = (normalizedIp: string): string => {
  const ip = normalizeClientIp(normalizedIp) ?? normalizedIp.trim().toLowerCase();
  if (isIP(ip) === 4) {
    return `${ip.split(".").slice(0, 3).join(".")}.0/24`;
  }
  if (isIP(ip) === 6) {
    const hextets = expandIpv6Hextets(ip);
    if (hextets) {
      return `${hextets.slice(0, 3).join(":")}::/48`;
    }
  }
  return ip;
};

export const computeHmacHash = (domain: string, value: string, secret: string): string =>
  createHmac("sha256", secret).update(`${domain}:${value}`).digest("hex");

/**
 * Normalize IPv6 addresses to their canonical /64 prefix before hashing so rotating
 * interface identifiers within a residential /64 allocation cannot bypass per-IP caps.
 * IPv4 addresses remain unchanged.
 */
export const computeIpHash = (normalizedIp: string, secret: string): string =>
  computeHmacHash("huefy:like:v1", normalizeIpKey(normalizedIp), secret);

export const computeScopedIpHash = (scope: string, normalizedIp: string, secret: string): string =>
  computeHmacHash(`huefy:${scope}`, normalizeIpKey(normalizedIp), secret);

export const computeSubnetHash = (scope: string, normalizedIp: string, secret: string): string =>
  computeHmacHash(`huefy:${scope}:subnet`, normalizeSubnetKey(normalizedIp), secret);

const deriveFallbackSecret = (domain: string, serviceRoleKey: string): string =>
  createHash("sha256").update(`${domain}:${serviceRoleKey}`).digest("hex");

export const hasExplicitIpSalt = (env: Record<string, string | undefined> = process.env): boolean =>
  Boolean((env.HUEFY_IP_SALT || env.HUEFY_LIKE_IP_SALT || "").trim());

type ApiEnv = Record<string, string | undefined>;

const resolveSalt = (explicit: string, env: ApiEnv, domain: string): string => {
  const key = (env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return explicit.trim() || (key ? deriveFallbackSecret(domain, key) : "");
};
export const resolveLikeIpSecret = (env: ApiEnv = process.env): string =>
  resolveSalt(env.HUEFY_LIKE_IP_SALT || env.HUEFY_IP_SALT || "", env, "huefy-like-ip-salt-v1");
export const resolveIpHashSecret = (env: ApiEnv = process.env): string =>
  resolveSalt(env.HUEFY_IP_SALT || env.HUEFY_LIKE_IP_SALT || "", env, "huefy-ip-salt-v1");

const normalizeEnvOrigin = (
  raw: string | undefined,
  { defaultHttps = false, requireHttps = false } = {},
): string | null => {
  const trimmed = raw?.trim();
  if (!trimmed) return null;

  const candidate = defaultHttps && !/^https?:\/\//i.test(trimmed) ? `https://${trimmed}` : trimmed;

  try {
    const parsed = new URL(candidate);
    if (requireHttps) {
      if (parsed.protocol !== "https:") return null;
    } else if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
};

const collectAllowedOrigins = (env: Record<string, string | undefined>): Set<string> => {
  const origins = new Set<string>(["https://huefy.tech", "https://www.huefy.tech"]);

  for (const entry of (env.HUEFY_ALLOWED_ORIGINS ?? "").split(",")) {
    const origin = normalizeEnvOrigin(entry);
    if (origin) origins.add(origin);
  }

  const siteOrigin = normalizeEnvOrigin(env.HUEFY_SITE_URL);
  if (siteOrigin) origins.add(siteOrigin);

  for (const vercelHost of [
    env.VERCEL_URL,
    env.VERCEL_BRANCH_URL,
    env.VERCEL_PROJECT_PRODUCTION_URL,
  ]) {
    const origin = normalizeEnvOrigin(vercelHost, {
      defaultHttps: true,
      requireHttps: true,
    });
    if (origin) origins.add(origin);
  }

  return origins;
};

export const isAllowedOrigin = (
  originHeader: string | null,
  headers: ApiHeaders,
  env: Record<string, string | undefined> = process.env,
  options: OriginCheckOptions = {},
): boolean => {
  const { requireOrigin = false } = options;
  if (!originHeader) return !requireOrigin;

  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return false;
  }

  const requestHost = (readHeader(headers, "x-forwarded-host") ?? readHeader(headers, "host") ?? "")
    .split(",")[0]
    ?.trim()
    .toLowerCase();

  const forwardedProto = (readHeader(headers, "x-forwarded-proto") ?? "")
    .split(",")[0]
    ?.trim()
    .toLowerCase();

  if (
    requestHost &&
    parsed.host.toLowerCase() === requestHost &&
    (!forwardedProto || parsed.protocol === `${forwardedProto}:`)
  ) {
    return true;
  }

  const isProduction =
    env.VERCEL_ENV === "production" || (!env.VERCEL_ENV && env.NODE_ENV === "production");
  const hostname = parsed.hostname.toLowerCase();
  if (
    !isProduction &&
    (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]")
  ) {
    return true;
  }

  return collectAllowedOrigins(env).has(parsed.origin.toLowerCase());
};

export const parseRequestBody = async (
  req: ApiRequest,
  maxBytes = DEFAULT_MAX_BODY_BYTES,
): Promise<unknown> => {
  if (req.body !== undefined) {
    if (typeof req.body === "string") {
      if (Buffer.byteLength(req.body, "utf8") > maxBytes) return null;
      return JSON.parse(req.body) as unknown;
    }
    if (Buffer.isBuffer(req.body)) {
      if (req.body.byteLength > maxBytes) return null;
      return JSON.parse(req.body.toString("utf8")) as unknown;
    }
    if (typeof req.body === "object" && req.body !== null) {
      if (Buffer.byteLength(JSON.stringify(req.body), "utf8") > maxBytes) return null;
    }
    return req.body;
  }

  if (typeof req[Symbol.asyncIterator] !== "function") {
    return null;
  }

  let totalBytes = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer | string>) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
    totalBytes += buf.byteLength;
    if (totalBytes > maxBytes) return null;
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return null;
  return JSON.parse(raw) as unknown;
};

export type ServiceRpcContext = {
  normalizedIp: string;
  supabaseUrl: string;
  serviceRoleKey: string;
  hmacSecret: string;
};
export type RpcErrorInfo = { status: number; code: unknown; message: string };

const warnedMissingSaltRoutes = new Set<string>();
const failJson = (res: ApiResponse, status: number, error: string): null => {
  sendJson(res, status, { error });
  return null;
};

export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export const parseGuardedJsonPost = async (
  req: ApiRequest,
  res: ApiResponse,
  env: ApiEnv,
  opts: { requireOrigin?: boolean; maxBodyBytes?: number; disabledError?: string } = {},
): Promise<Record<string, unknown> | null> => {
  if ((req.method ?? "").toUpperCase() !== "POST") {
    res.setHeader("Allow", "POST");
    return failJson(res, 405, "method_not_allowed");
  }
  const origin = readHeader(req.headers, "origin");
  if (!isAllowedOrigin(origin, req.headers, env, { requireOrigin: opts.requireOrigin }))
    return failJson(res, 403, "forbidden_origin");
  if (!isJsonContentType(req.headers)) return failJson(res, 415, "unsupported_media_type");
  if (opts.disabledError) return failJson(res, 503, opts.disabledError);
  try {
    const payload = await parseRequestBody(req, opts.maxBodyBytes);
    if (isPlainObject(payload)) return payload;
  } catch {
    // Fall through to invalid_payload.
  }
  return failJson(res, 400, "invalid_payload");
};

export const resolveServiceRpcContext = (
  req: ApiRequest,
  res: ApiResponse,
  env: ApiEnv,
  opts: { routeTag: string; resolveSecret?: (env: ApiEnv) => string },
): ServiceRpcContext | null => {
  const normalizedIp = extractClientIp(req);
  if (!normalizedIp) return failJson(res, 400, "missing_client_ip");
  const url = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const key = (env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const secret = (opts.resolveSecret ?? resolveIpHashSecret)(env);
  if (!url || !key || !secret) return failJson(res, 503, "service_unavailable");
  if (
    !hasExplicitIpSalt(env) &&
    process.env.NODE_ENV !== "test" &&
    !warnedMissingSaltRoutes.has(opts.routeTag)
  ) {
    warnedMissingSaltRoutes.add(opts.routeTag);
    console.warn(
      `[${opts.routeTag}] HUEFY_IP_SALT / HUEFY_LIKE_IP_SALT is unset; using a domain-separated key derived from SUPABASE_SERVICE_ROLE_KEY.`,
    );
  }
  return { normalizedIp, supabaseUrl: url, serviceRoleKey: key, hmacSecret: secret };
};

const readJson = async (r: Response): Promise<{ data: unknown } | null> => {
  try {
    return { data: await r.json() };
  } catch {
    return null;
  }
};

export const callServiceSupabaseRpc = async (
  ctx: ServiceRpcContext,
  rpcName: string,
  body: Record<string, unknown>,
  res: ApiResponse,
  fetchImpl: typeof fetch,
  onError?: (err: RpcErrorInfo) => [number, string] | null,
): Promise<{ data: unknown } | null> => {
  let upstream: Response;
  try {
    upstream = await fetchImpl(`${ctx.supabaseUrl}/rest/v1/rpc/${rpcName}`, {
      method: "POST",
      headers: {
        apikey: ctx.serviceRoleKey,
        Authorization: `Bearer ${ctx.serviceRoleKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  } catch {
    return failJson(res, 503, "upstream_unavailable");
  }
  const parsed = await readJson(upstream);
  if (!upstream.ok) {
    const err = parsed && isPlainObject(parsed.data) ? parsed.data : null;
    const message = typeof err?.message === "string" ? err.message : "";
    if (upstream.status === 429 || err?.code === "42901" || /rate limit exceeded/i.test(message))
      return failJson(res, 429, "rate_limited");
    const mapped = onError?.({ status: upstream.status, code: err?.code, message });
    return failJson(res, ...(mapped ?? ([502, "upstream_error"] as const)));
  }
  return parsed ?? failJson(res, 502, "invalid_upstream_response");
};
