import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  computeIpHash,
  computeScopedIpHash,
  computeSubnetHash,
  isAllowedOrigin,
  isJsonContentType,
  normalizeClientIp,
  normalizeIpKey,
  normalizeSubnetKey,
  resolveIpHashSecret,
  resolveLikeIpSecret,
  type ApiResponse,
} from "../../../api/_lib/requestGuard";
import { createPublishHandler } from "../../../api/publish";
import { createDeleteThemeHandler } from "../../../api/theme-delete";

const VALID_THEME_ID = "4f7f15d4-52d8-4e62-8f38-fb6f16d38a21";
const VALID_PARENT_ID = "7b2298a1-33c7-4c11-9a8d-2c44d8f9e012";
const DETERMINISTIC_RANDOM_BYTES = Buffer.alloc(32, 0xab);
const EXPECTED_DELETE_TOKEN = DETERMINISTIC_RANDOM_BYTES.toString("base64url");
const EXPECTED_DELETE_TOKEN_HASH = createHash("sha256").update(EXPECTED_DELETE_TOKEN).digest("hex");

const makeResponse = () => {
  const headers: Record<string, string> = {};
  let body = "";
  const res: ApiResponse = {
    statusCode: 0,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    end(chunk = "") {
      body += chunk;
    },
  };
  return {
    res,
    headers,
    json: () => JSON.parse(body) as Record<string, unknown>,
    raw: () => body,
  };
};

const baseEnv = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-secret-key",
  HUEFY_LIKE_IP_SALT: "custom-ip-salt",
};

const jsonHeaders = (extra: Record<string, string> = {}) => ({
  origin: "https://huefy.tech",
  "content-type": "application/json",
  "x-real-ip": "203.0.113.5",
  ...extra,
});

const validRecipe = {
  schema: 1,
  hue: 210,
  mood: "safe",
  appearance: "dark",
  seed: 123456,
  overrides: {
    background: "#0F1117",
    keyword: "#7AA2F7",
  },
};

describe("api/_lib/requestGuard subnet, origin, content-type, and secret guards", () => {
  it("normalizes per-IP keys (IPv4 exact, IPv6 /64) separately from subnet keys (IPv4 /24, IPv6 /48)", () => {
    const ipA = "2001:db8:abcd:0012::1";
    const ipB = "2001:db8:abcd:12:ffff::99";
    const ipOther64 = "2001:db8:abcd:0013::1";
    const ipOther48 = "2001:db8:abce:0012::1";

    expect(normalizeIpKey(ipA)).toBe("2001:0db8:abcd:0012::/64");
    expect(normalizeIpKey(ipB)).toBe("2001:0db8:abcd:0012::/64");
    expect(normalizeIpKey(ipOther64)).toBe("2001:0db8:abcd:0013::/64");
    expect(normalizeIpKey("::1")).toBe("0000:0000:0000:0000::/64");
    expect(normalizeIpKey("2001:db8::")).toBe("2001:0db8:0000:0000::/64");
    expect(normalizeIpKey("203.0.113.5")).toBe("203.0.113.5");
    expect(normalizeIpKey("::ffff:203.0.113.5")).toBe("203.0.113.5");
    expect(normalizeClientIp("::ffff:cb00:7105")).toBe("203.0.113.5");
    expect(normalizeIpKey("::ffff:cb00:7105")).toBe("203.0.113.5");

    expect(normalizeSubnetKey(ipA)).toBe("2001:0db8:abcd::/48");
    expect(normalizeSubnetKey(ipB)).toBe("2001:0db8:abcd::/48");
    expect(normalizeSubnetKey(ipOther64)).toBe("2001:0db8:abcd::/48");
    expect(normalizeSubnetKey(ipOther48)).toBe("2001:0db8:abce::/48");
    expect(normalizeSubnetKey("::1")).toBe("0000:0000:0000::/48");
    expect(normalizeSubnetKey("2001:db8::")).toBe("2001:0db8:0000::/48");
    expect(normalizeSubnetKey("203.0.113.5")).toBe("203.0.113.0/24");
    expect(normalizeSubnetKey("203.0.113.99")).toBe("203.0.113.0/24");
    expect(normalizeSubnetKey("::ffff:203.0.113.5")).toBe("203.0.113.0/24");
    expect(normalizeSubnetKey("::ffff:cb00:7105")).toBe("203.0.113.0/24");
    expect(normalizeSubnetKey("203.0.114.5")).toBe("203.0.114.0/24");

    const subnetA = computeSubnetHash("publish:v1", ipA, "secret");
    const subnetB = computeSubnetHash("publish:v1", ipB, "secret");
    const subnetSame48 = computeSubnetHash("publish:v1", ipOther64, "secret");
    const subnetOther48 = computeSubnetHash("publish:v1", ipOther48, "secret");
    expect(subnetA).toMatch(/^[0-9a-f]{64}$/);
    expect(subnetA).toBe(subnetB);
    expect(subnetA).toBe(subnetSame48);
    expect(subnetA).not.toBe(subnetOther48);

    // IPv4 hosts keep distinct per-IP hashes while sharing a /24 subnet hash.
    const v4HostA = "203.0.113.5";
    const v4HostB = "203.0.113.99";
    const v4Other24 = "203.0.114.5";
    expect(computeIpHash(v4HostA, "secret")).not.toBe(computeIpHash(v4HostB, "secret"));
    expect(computeScopedIpHash("publish:v1", v4HostA, "secret")).not.toBe(
      computeScopedIpHash("publish:v1", v4HostB, "secret"),
    );
    expect(computeSubnetHash("publish:v1", v4HostA, "secret")).toBe(
      computeSubnetHash("publish:v1", v4HostB, "secret"),
    );
    expect(computeSubnetHash("publish:v1", v4HostA, "secret")).toBe(
      computeSubnetHash("publish:v1", "::ffff:203.0.113.99", "secret"),
    );
    expect(computeSubnetHash("publish:v1", v4HostA, "secret")).toBe(
      computeSubnetHash("publish:v1", "::ffff:cb00:7105", "secret"),
    );
    expect(computeSubnetHash("publish:v1", v4HostA, "secret")).not.toBe(
      computeSubnetHash("publish:v1", v4Other24, "secret"),
    );

    // IPv6 interface-ID rotation within the same /64 collapses for both like & scoped IP hashes.
    expect(computeIpHash(ipA, "secret")).toBe(computeIpHash(ipB, "secret"));
    expect(computeIpHash(ipA, "secret")).not.toBe(computeIpHash(ipOther64, "secret"));
    expect(computeScopedIpHash("publish:v1", ipA, "secret")).toBe(
      computeScopedIpHash("publish:v1", ipB, "secret"),
    );
    expect(computeScopedIpHash("publish:v1", ipA, "secret")).not.toBe(
      computeScopedIpHash("publish:v1", ipOther64, "secret"),
    );
    expect(computeScopedIpHash("delete:v1", ipA, "secret")).toBe(
      computeScopedIpHash("delete:v1", ipB, "secret"),
    );
  });

  it("separates HMAC domains between like, publish, delete, and subnet scopes", () => {
    const ip = "203.0.113.42";
    const likeHash = computeIpHash(ip, "secret");
    const publishHash = computeScopedIpHash("publish:v1", ip, "secret");
    const deleteHash = computeScopedIpHash("delete:v1", ip, "secret");
    const subnetHash = computeSubnetHash("publish:v1", ip, "secret");

    expect(new Set([likeHash, publishHash, deleteHash, subnetHash]).size).toBe(4);
  });

  it("enforces strict origin allowlist, requireOrigin, wildcard vercel.app rejection, and prod localhost blocking", () => {
    expect(isAllowedOrigin(null, {}, {})).toBe(true);
    expect(isAllowedOrigin(null, {}, {}, { requireOrigin: true })).toBe(false);
    expect(isAllowedOrigin("https://huefy.tech", {}, {}, { requireOrigin: true })).toBe(true);
    expect(isAllowedOrigin("https://www.huefy.tech", {}, {}, { requireOrigin: true })).toBe(true);

    // Wildcard *.vercel.app is rejected unless explicitly configured via Vercel env vars.
    expect(
      isAllowedOrigin("https://random-attacker.vercel.app", {}, {}, { requireOrigin: true }),
    ).toBe(false);
    expect(
      isAllowedOrigin(
        "https://huefy-preview.vercel.app",
        {},
        { VERCEL_URL: "huefy-preview.vercel.app" },
        { requireOrigin: true },
      ),
    ).toBe(true);

    // Localhost is allowed in dev/test, blocked in production.
    expect(isAllowedOrigin("http://localhost:5173", {}, {}, { requireOrigin: true })).toBe(true);
    expect(
      isAllowedOrigin(
        "http://localhost:5173",
        {},
        { VERCEL_ENV: "production" },
        { requireOrigin: true },
      ),
    ).toBe(false);
    expect(
      isAllowedOrigin(
        "http://127.0.0.1:4173",
        {},
        { NODE_ENV: "production" },
        { requireOrigin: true },
      ),
    ).toBe(false);
    expect(
      isAllowedOrigin(
        "http://[::1]:4173",
        {},
        { VERCEL_ENV: "production" },
        { requireOrigin: true },
      ),
    ).toBe(false);
  });

  it("validates application/json Content-Type strictly and rejects text/plain or form media types", () => {
    expect(isJsonContentType({ "content-type": "application/json" })).toBe(true);
    expect(isJsonContentType({ "Content-Type": "application/json; charset=utf-8" })).toBe(true);
    expect(isJsonContentType({})).toBe(false);
    expect(isJsonContentType({ "content-type": "text/plain" })).toBe(false);
    expect(isJsonContentType({ "content-type": "text/plain; charset=utf-8" })).toBe(false);
    expect(isJsonContentType({ "content-type": "application/x-www-form-urlencoded" })).toBe(false);
    expect(isJsonContentType({ "content-type": "multipart/form-data; boundary=x" })).toBe(false);
    expect(isJsonContentType({ "content-type": ["application/json", "text/plain"] })).toBe(false);
  });

  it("derives domain-separated fallback secret in resolveIpHashSecret distinct from raw key and resolveLikeIpSecret", () => {
    expect(
      resolveIpHashSecret({
        HUEFY_IP_SALT: "ip-salt",
        HUEFY_LIKE_IP_SALT: "like-salt",
        SUPABASE_SERVICE_ROLE_KEY: "service-role-secret-key",
      }),
    ).toBe("ip-salt");
    expect(
      resolveIpHashSecret({
        HUEFY_LIKE_IP_SALT: "like-salt",
        SUPABASE_SERVICE_ROLE_KEY: "service-role-secret-key",
      }),
    ).toBe("like-salt");

    const env = { SUPABASE_SERVICE_ROLE_KEY: "service-role-secret-key" };
    const derivedIpSecret = resolveIpHashSecret(env);
    const derivedLikeSecret = resolveLikeIpSecret(env);
    const expected = createHash("sha256")
      .update("huefy-ip-salt-v1:service-role-secret-key")
      .digest("hex");

    expect(derivedIpSecret).toBe(expected);
    expect(derivedIpSecret).not.toBe("service-role-secret-key");
    expect(derivedIpSecret).not.toBe(derivedLikeSecret);
    expect(resolveIpHashSecret({})).toBe("");
  });
});

describe("api/publish handler", () => {
  it("rejects non-POST methods with 405 and Allow: POST", async () => {
    const handler = createPublishHandler({ env: baseEnv });
    const out = makeResponse();
    await handler({ method: "GET", headers: {} }, out.res);

    expect(out.res.statusCode).toBe(405);
    expect(out.headers.allow).toBe("POST");
    expect(out.headers["cache-control"]).toBe("no-store");
    expect(out.json()).toEqual({ error: "method_not_allowed" });
  });

  it("rejects missing Origin, foreign Origin, wildcard vercel.app, and prod localhost with 403", async () => {
    const fetchImpl = vi.fn();
    const handler = createPublishHandler({
      env: { ...baseEnv, VERCEL_ENV: "production" },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    for (const headers of [
      { host: "huefy.tech", "content-type": "application/json", "x-real-ip": "203.0.113.5" },
      jsonHeaders({ origin: "https://evil.example", host: "huefy.tech" }),
      jsonHeaders({ origin: "https://untrusted-preview.vercel.app", host: "huefy.tech" }),
      jsonHeaders({ origin: "http://localhost:4173", host: "huefy.tech" }),
    ]) {
      const out = makeResponse();
      await handler(
        {
          method: "POST",
          headers,
          body: { name: "Nord 2.0", recipe: validRecipe },
        },
        out.res,
      );
      expect(out.res.statusCode).toBe(403);
      expect(out.json()).toEqual({ error: "forbidden_origin" });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects missing or non-JSON Content-Type with 415 before body parsing", async () => {
    const fetchImpl = vi.fn();
    const handler = createPublishHandler({
      env: baseEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    for (const headers of [
      { origin: "https://huefy.tech", "x-real-ip": "203.0.113.5" },
      { origin: "https://huefy.tech", "content-type": "text/plain", "x-real-ip": "203.0.113.5" },
      {
        origin: "https://huefy.tech",
        "content-type": "application/x-www-form-urlencoded",
        "x-real-ip": "203.0.113.5",
      },
    ]) {
      const out = makeResponse();
      await handler(
        {
          method: "POST",
          headers,
          body: { name: "Nord 2.0", recipe: validRecipe },
        },
        out.res,
      );
      expect(out.res.statusCode).toBe(415);
      expect(out.headers["cache-control"]).toBe("no-store");
      expect(out.json()).toEqual({ error: "unsupported_media_type" });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("enforces HUEFY_ANON_PUBLISH_DISABLED kill switch with 503", async () => {
    const fetchImpl = vi.fn();
    const handler = createPublishHandler({
      env: { ...baseEnv, HUEFY_ANON_PUBLISH_DISABLED: "1" },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const out = makeResponse();

    await handler(
      {
        method: "POST",
        headers: jsonHeaders(),
        body: { name: "Nord 2.0", recipe: validRecipe },
      },
      out.res,
    );

    expect(out.res.statusCode).toBe(503);
    expect(out.json()).toEqual({ error: "publish_disabled" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects moderated titles with 422 and never calls upstream", async () => {
    const fetchImpl = vi.fn();
    const handler = createPublishHandler({
      env: baseEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const cases: Array<{ name: unknown; expectedError: string }> = [
      { name: "f4ck dark", expectedError: "title_not_allowed" },
      { name: "evil.com theme", expectedError: "title_not_allowed" },
      { name: "새벽 파인", expectedError: "invalid_title" },
      { name: "🎨 Neon", expectedError: "invalid_title" },
      { name: "a", expectedError: "invalid_title" },
      { name: "<script>x</script>", expectedError: "invalid_title" },
    ];

    for (const testCase of cases) {
      const out = makeResponse();
      await handler(
        {
          method: "POST",
          headers: jsonHeaders(),
          body: { name: testCase.name, recipe: validRecipe },
        },
        out.res,
      );
      expect(out.res.statusCode).toBe(422);
      expect(out.json()).toEqual({ error: testCase.expectedError });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects invalid and disallowed author handles with 422 and never calls upstream", async () => {
    const fetchImpl = vi.fn();
    const handler = createPublishHandler({
      env: baseEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const cases: Array<{ handle: unknown; expectedError: string }> = [
      { handle: "한글", expectedError: "invalid_handle" },
      { handle: "alex..dev", expectedError: "invalid_handle" },
      { handle: 123, expectedError: "invalid_handle" },
      { handle: "admin", expectedError: "handle_not_allowed" },
      { handle: "huefy", expectedError: "handle_not_allowed" },
      { handle: "community", expectedError: "handle_not_allowed" },
      { handle: "buy.com", expectedError: "handle_not_allowed" },
      { handle: "f_u_c_k", expectedError: "handle_not_allowed" },
      { handle: "shit.dev", expectedError: "handle_not_allowed" },
    ];

    for (const testCase of cases) {
      const out = makeResponse();
      await handler(
        {
          method: "POST",
          headers: jsonHeaders(),
          body: { name: "Nord 2.0", handle: testCase.handle, recipe: validRecipe },
        },
        out.res,
      );
      expect(out.res.statusCode).toBe(422);
      expect(out.json()).toEqual({ error: testCase.expectedError });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects invalid recipe shapes, invalid overrides, and malformed parentId with 400", async () => {
    const fetchImpl = vi.fn();
    const handler = createPublishHandler({
      env: baseEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const badPayloads = [
      { name: "Nord Dark", recipe: null },
      { name: "Nord Dark", recipe: { ...validRecipe, schema: 2 } },
      { name: "Nord Dark", recipe: { ...validRecipe, hue: 361 } },
      { name: "Nord Dark", recipe: { ...validRecipe, hue: 12.5 } },
      { name: "Nord Dark", recipe: { ...validRecipe, mood: "wild" } },
      { name: "Nord Dark", recipe: { ...validRecipe, appearance: "sepia" } },
      { name: "Nord Dark", recipe: { ...validRecipe, seed: -1 } },
      { name: "Nord Dark", recipe: { ...validRecipe, overrides: { unknownRole: "#ffffff" } } },
      { name: "Nord Dark", recipe: { ...validRecipe, overrides: { background: "red" } } },
      { name: "Nord Dark", recipe: validRecipe, parentId: "not-a-uuid" },
    ];

    for (const body of badPayloads) {
      const out = makeResponse();
      await handler(
        {
          method: "POST",
          headers: jsonHeaders(),
          body,
        },
        out.res,
      );
      expect(out.res.statusCode).toBe(400);
      expect(out.json()).toEqual({ error: "invalid_payload" });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("publishes theme, returns 201 { theme, deleteToken } with no-store, and sends ONLY sha256 hash to RPC", async () => {
    const forwarded: Array<{ url: string; init: RequestInit }> = [];
    const createdRow = {
      id: VALID_THEME_ID,
      handle: "community",
      name: "Midnight Cobalt",
      recipe: {
        schema: 1,
        name: "Midnight Cobalt",
        hue: 210,
        mood: "safe",
        appearance: "dark",
        seed: 123456,
        overrides: { background: "#0f1117", keyword: "#7aa2f7" },
      },
      parent_id: VALID_PARENT_ID,
      install_count: 0,
      like_count: 0,
      created_at: "2026-12-18T14:00:00Z",
    };

    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      forwarded.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => [createdRow],
      } as Response;
    });

    const handler = createPublishHandler({
      env: baseEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      randomBytesImpl: () => DETERMINISTIC_RANDOM_BYTES,
    });

    const rawIp = "2001:db8:abcd:0012::1";
    const out = makeResponse();
    await handler(
      {
        method: "POST",
        headers: {
          origin: "https://huefy.tech",
          "content-type": "application/json; charset=utf-8",
          "x-vercel-forwarded-for": `${rawIp}, 10.0.0.1`,
        },
        body: {
          name: "  Midnight   Cobalt  ",
          recipe: {
            schema: 1,
            hue: 210,
            mood: "safe",
            seed: 123456,
            overrides: { background: "#0F1117", keyword: "#7AA2F7" },
          },
          parentId: VALID_PARENT_ID,
        },
      },
      out.res,
    );

    expect(out.res.statusCode).toBe(201);
    expect(out.headers["cache-control"]).toBe("no-store");
    expect(out.json()).toEqual({
      theme: createdRow,
      deleteToken: EXPECTED_DELETE_TOKEN,
    });
    expect(EXPECTED_DELETE_TOKEN).toMatch(/^[A-Za-z0-9_-]{43}$/);

    expect(forwarded).toHaveLength(1);
    expect(forwarded[0].url).toBe("https://example.supabase.co/rest/v1/rpc/publish_theme_anon");
    expect((forwarded[0].init.headers as Record<string, string>).Authorization).toBe(
      "Bearer service-role-secret-key",
    );

    const rawSent = forwarded[0].init.body as string;
    expect(rawSent).not.toContain(EXPECTED_DELETE_TOKEN);
    expect(rawSent).not.toContain(rawIp);

    const sentBody = JSON.parse(rawSent) as Record<string, unknown>;
    expect(sentBody).toEqual({
      theme_name: "Midnight Cobalt",
      theme_recipe: {
        schema: 1,
        name: "Midnight Cobalt",
        hue: 210,
        mood: "safe",
        appearance: "dark",
        seed: 123456,
        overrides: { background: "#0f1117", keyword: "#7aa2f7" },
      },
      parent: VALID_PARENT_ID,
      p_ip_hash: computeScopedIpHash("publish:v1", rawIp, baseEnv.HUEFY_LIKE_IP_SALT),
      p_subnet_hash: computeSubnetHash("publish:v1", rawIp, baseEnv.HUEFY_LIKE_IP_SALT),
      p_delete_token_hash: EXPECTED_DELETE_TOKEN_HASH,
      p_handle: "community",
    });
  });

  it("reuses a lost publish receipt, but not for new intent or changed content", async () => {
    const forwarded: string[] = [];
    const handler = createPublishHandler({
      env: baseEnv,
      fetchImpl: async (url, init) => {
        expect(String(url)).toMatch(/\/publish_theme_anon_once$/);
        forwarded.push(JSON.parse(String(init?.body)).p_delete_token_hash);
        return Response.json([{ id: VALID_THEME_ID }]);
      },
    });
    const publish = async (requestId: string, name = "Pine") => {
      const out = makeResponse();
      await handler(
        {
          method: "POST",
          headers: jsonHeaders(),
          body: { name, recipe: validRecipe, requestId },
        },
        out.res,
      );
      expect(out.res.statusCode).toBe(201);
      return out.json().deleteToken;
    };
    const first = await publish(VALID_THEME_ID);
    expect(await publish(VALID_THEME_ID)).toBe(first);
    expect(await publish(VALID_THEME_ID, "Oak")).not.toBe(first);
    expect(await publish(VALID_PARENT_ID)).not.toBe(first);
    expect(new Set(forwarded).size).toBe(3);
  });

  it("can pin the existing receipt key independently of the IP salt", async () => {
    const attempt = async (env: Record<string, string>) => {
      let ipHash: string | undefined;
      const handler = createPublishHandler({
        env: { ...baseEnv, ...env },
        fetchImpl: async (_, init) => {
          ipHash = JSON.parse(String(init?.body)).p_ip_hash;
          return Response.json([{ id: VALID_THEME_ID }]);
        },
      });
      const out = makeResponse();
      await handler(
        {
          method: "POST",
          headers: jsonHeaders(),
          body: { name: "Pine", recipe: validRecipe, requestId: VALID_THEME_ID },
        },
        out.res,
      );
      expect(out.res.statusCode).toBe(201);
      return { token: out.json().deleteToken, ipHash };
    };
    const before = await attempt({});
    const after = await attempt({
      HUEFY_PUBLISH_RECEIPT_SECRET: baseEnv.HUEFY_LIKE_IP_SALT,
      HUEFY_IP_SALT: "new-test-ip-salt",
    });
    expect(after.ipHash).not.toBe(before.ipHash);
    expect(after.token === before.token).toBe(true);
  });

  it("forwards normalized custom author handle as p_handle to publish_theme_anon", async () => {
    const forwarded: Array<Record<string, unknown>> = [];
    const createdRow = {
      id: VALID_THEME_ID,
      handle: "alice.one",
      name: "Nord 2.0",
      recipe: { ...validRecipe, name: "Nord 2.0" },
      parent_id: null,
      install_count: 0,
      like_count: 0,
      created_at: "2026-12-18T14:00:00Z",
    };

    const handler = createPublishHandler({
      env: baseEnv,
      fetchImpl: vi.fn(async (_url: string, init: RequestInit) => {
        forwarded.push(JSON.parse(init.body as string) as Record<string, unknown>);
        return {
          ok: true,
          status: 200,
          json: async () => [createdRow],
        } as Response;
      }) as unknown as typeof fetch,
      randomBytesImpl: () => DETERMINISTIC_RANDOM_BYTES,
    });

    const out = makeResponse();
    await handler(
      {
        method: "POST",
        headers: jsonHeaders(),
        body: { name: "Nord 2.0", handle: "  @Alice.One ", recipe: validRecipe },
      },
      out.res,
    );

    expect(out.res.statusCode).toBe(201);
    expect(out.json()).toEqual({
      theme: createdRow,
      deleteToken: EXPECTED_DELETE_TOKEN,
    });
    expect(forwarded).toHaveLength(1);
    expect(forwarded[0].p_handle).toBe("alice.one");
  });

  it("maps DB 42901 rate limit to 429, 23505/reserved handle to 409, and 22023 title/handle errors to 422", async () => {
    const rateLimited = createPublishHandler({
      env: baseEnv,
      fetchImpl: vi.fn(
        async () =>
          ({
            ok: false,
            status: 400,
            json: async () => ({ code: "42901", message: "publish rate limit exceeded" }),
          }) as Response,
      ) as unknown as typeof fetch,
    });
    const rlOut = makeResponse();
    await rateLimited(
      {
        method: "POST",
        headers: jsonHeaders(),
        body: { name: "Nord 2.0", recipe: validRecipe },
      },
      rlOut.res,
    );
    expect(rlOut.res.statusCode).toBe(429);
    expect(rlOut.json()).toEqual({ error: "rate_limited" });

    const uniqueCollision = createPublishHandler({
      env: baseEnv,
      fetchImpl: vi.fn(
        async () =>
          ({
            ok: false,
            status: 409,
            json: async () => ({
              code: "23505",
              message: "duplicate key value violates unique constraint",
            }),
          }) as Response,
      ) as unknown as typeof fetch,
    });
    const uniqueOut = makeResponse();
    await uniqueCollision(
      {
        method: "POST",
        headers: jsonHeaders(),
        body: { name: "Nord 2.0", handle: "alice.one", recipe: validRecipe },
      },
      uniqueOut.res,
    );
    expect(uniqueOut.res.statusCode).toBe(409);
    expect(uniqueOut.json()).toEqual({ error: "handle_reserved" });

    const reservedMsg = createPublishHandler({
      env: baseEnv,
      fetchImpl: vi.fn(
        async () =>
          ({
            ok: false,
            status: 400,
            json: async () => ({ code: "P0001", message: "handle already reserved" }),
          }) as Response,
      ) as unknown as typeof fetch,
    });
    const reservedOut = makeResponse();
    await reservedMsg(
      {
        method: "POST",
        headers: jsonHeaders(),
        body: { name: "Nord 2.0", handle: "alice.one", recipe: validRecipe },
      },
      reservedOut.res,
    );
    expect(reservedOut.res.statusCode).toBe(409);
    expect(reservedOut.json()).toEqual({ error: "handle_reserved" });

    const invalidDbHandle = createPublishHandler({
      env: baseEnv,
      fetchImpl: vi.fn(
        async () =>
          ({
            ok: false,
            status: 400,
            json: async () => ({ code: "22023", message: "invalid handle" }),
          }) as Response,
      ) as unknown as typeof fetch,
    });
    const invalidHandleOut = makeResponse();
    await invalidDbHandle(
      {
        method: "POST",
        headers: jsonHeaders(),
        body: { name: "Nord 2.0", handle: "alice.one", recipe: validRecipe },
      },
      invalidHandleOut.res,
    );
    expect(invalidHandleOut.res.statusCode).toBe(422);
    expect(invalidHandleOut.json()).toEqual({ error: "invalid_handle" });

    const invalidDbTitle = createPublishHandler({
      env: baseEnv,
      fetchImpl: vi.fn(
        async () =>
          ({
            ok: false,
            status: 400,
            json: async () => ({ code: "22023", message: "invalid theme name" }),
          }) as Response,
      ) as unknown as typeof fetch,
    });
    const invalidOut = makeResponse();
    await invalidDbTitle(
      {
        method: "POST",
        headers: jsonHeaders(),
        body: { name: "Nord 2.0", recipe: validRecipe },
      },
      invalidOut.res,
    );
    expect(invalidOut.res.statusCode).toBe(422);
    expect(invalidOut.json()).toEqual({ error: "invalid_title" });
  });

  it("rejects oversized body (>8192 bytes), missing client IP, and missing server env vars", async () => {
    const handler = createPublishHandler({ env: baseEnv });

    const oversizedOut = makeResponse();
    await handler(
      {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({
          name: "Nord 2.0",
          recipe: validRecipe,
          padding: "x".repeat(9000),
        }),
      },
      oversizedOut.res,
    );
    expect(oversizedOut.res.statusCode).toBe(400);
    expect(oversizedOut.json()).toEqual({ error: "invalid_payload" });

    const missingIpOut = makeResponse();
    await handler(
      {
        method: "POST",
        headers: { origin: "https://huefy.tech", "content-type": "application/json" },
        body: { name: "Nord 2.0", recipe: validRecipe },
      },
      missingIpOut.res,
    );
    expect(missingIpOut.res.statusCode).toBe(400);
    expect(missingIpOut.json()).toEqual({ error: "missing_client_ip" });

    const unconfigured = createPublishHandler({ env: {} });
    const unconfiguredOut = makeResponse();
    await unconfigured(
      {
        method: "POST",
        headers: jsonHeaders(),
        body: { name: "Nord 2.0", recipe: validRecipe },
      },
      unconfiguredOut.res,
    );
    expect(unconfiguredOut.res.statusCode).toBe(503);
    expect(unconfiguredOut.json()).toEqual({ error: "service_unavailable" });
  });
});

describe("api/theme-delete handler", () => {
  it("rejects non-POST methods with 405 and missing/foreign/wildcard/prod-localhost Origin with 403", async () => {
    const fetchImpl = vi.fn();
    const handler = createDeleteThemeHandler({
      env: { ...baseEnv, VERCEL_ENV: "production" },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const getOut = makeResponse();
    await handler({ method: "GET", headers: {} }, getOut.res);
    expect(getOut.res.statusCode).toBe(405);
    expect(getOut.headers.allow).toBe("POST");
    expect(getOut.json()).toEqual({ error: "method_not_allowed" });

    for (const headers of [
      { host: "huefy.tech", "content-type": "application/json", "x-real-ip": "203.0.113.5" },
      jsonHeaders({ origin: "https://evil.example", host: "huefy.tech" }),
      jsonHeaders({ origin: "https://evil.vercel.app", host: "huefy.tech" }),
      jsonHeaders({ origin: "http://localhost:4173", host: "huefy.tech" }),
    ]) {
      const out = makeResponse();
      await handler(
        {
          method: "POST",
          headers,
          body: { themeId: VALID_THEME_ID, deleteToken: EXPECTED_DELETE_TOKEN },
        },
        out.res,
      );
      expect(out.res.statusCode).toBe(403);
      expect(out.json()).toEqual({ error: "forbidden_origin" });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects missing or non-JSON Content-Type with 415 before body parsing", async () => {
    const fetchImpl = vi.fn();
    const handler = createDeleteThemeHandler({
      env: baseEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    for (const headers of [
      { origin: "https://huefy.tech", "x-real-ip": "203.0.113.5" },
      { origin: "https://huefy.tech", "content-type": "text/plain", "x-real-ip": "203.0.113.5" },
    ]) {
      const out = makeResponse();
      await handler(
        {
          method: "POST",
          headers,
          body: { themeId: VALID_THEME_ID, deleteToken: EXPECTED_DELETE_TOKEN },
        },
        out.res,
      );
      expect(out.res.statusCode).toBe(415);
      expect(out.headers["cache-control"]).toBe("no-store");
      expect(out.json()).toEqual({ error: "unsupported_media_type" });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects malformed themeId or deleteToken with 400", async () => {
    const fetchImpl = vi.fn();
    const handler = createDeleteThemeHandler({
      env: baseEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const badPayloads = [
      { themeId: "not-a-uuid", deleteToken: EXPECTED_DELETE_TOKEN },
      { themeId: VALID_THEME_ID, deleteToken: "too-short" },
      { themeId: VALID_THEME_ID, deleteToken: `${EXPECTED_DELETE_TOKEN}x` },
      { themeId: VALID_THEME_ID, deleteToken: `${EXPECTED_DELETE_TOKEN.slice(0, 42)}!` },
      { themeId: VALID_THEME_ID, deleteToken: ` ${EXPECTED_DELETE_TOKEN}` },
      { themeId: VALID_THEME_ID, deleteToken: 12345 },
    ];

    for (const body of badPayloads) {
      const out = makeResponse();
      await handler(
        {
          method: "POST",
          headers: jsonHeaders(),
          body,
        },
        out.res,
      );
      expect(out.res.statusCode).toBe(400);
      expect(out.json()).toEqual({ error: "invalid_payload" });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends ONLY sha256(deleteToken) to delete_theme_anon and maps deleted/not_found/forbidden/rate_limited", async () => {
    const rawIp = "198.51.100.77";
    const forwarded: Array<{ url: string; init: RequestInit }> = [];

    const deletedHandler = createDeleteThemeHandler({
      env: baseEnv,
      fetchImpl: vi.fn(async (url: string, init: RequestInit) => {
        forwarded.push({ url, init });
        return {
          ok: true,
          status: 200,
          json: async () => [{ status: "deleted" }],
        } as Response;
      }) as unknown as typeof fetch,
    });

    const deletedOut = makeResponse();
    await deletedHandler(
      {
        method: "POST",
        headers: jsonHeaders({
          "content-type": "application/json; charset=utf-8",
          "x-real-ip": rawIp,
        }),
        body: { themeId: VALID_THEME_ID, deleteToken: EXPECTED_DELETE_TOKEN },
      },
      deletedOut.res,
    );

    expect(deletedOut.res.statusCode).toBe(200);
    expect(deletedOut.headers["cache-control"]).toBe("no-store");
    expect(deletedOut.json()).toEqual({ deleted: true });

    expect(forwarded).toHaveLength(1);
    expect(forwarded[0].url).toBe("https://example.supabase.co/rest/v1/rpc/delete_theme_anon");
    const rawSent = forwarded[0].init.body as string;
    expect(rawSent).not.toContain(EXPECTED_DELETE_TOKEN);
    expect(rawSent).not.toContain(rawIp);
    expect(JSON.parse(rawSent)).toEqual({
      target_theme_id: VALID_THEME_ID,
      provided_hash: EXPECTED_DELETE_TOKEN_HASH,
      p_ip_hash: computeScopedIpHash("delete:v1", rawIp, baseEnv.HUEFY_LIKE_IP_SALT),
    });

    const notFoundHandler = createDeleteThemeHandler({
      env: baseEnv,
      fetchImpl: vi.fn(
        async () =>
          ({
            ok: true,
            status: 200,
            json: async () => [{ status: "not_found" }],
          }) as Response,
      ) as unknown as typeof fetch,
    });
    const nfOut = makeResponse();
    await notFoundHandler(
      {
        method: "POST",
        headers: jsonHeaders({ "x-real-ip": rawIp }),
        body: { themeId: VALID_THEME_ID, deleteToken: EXPECTED_DELETE_TOKEN },
      },
      nfOut.res,
    );
    expect(nfOut.res.statusCode).toBe(404);
    expect(nfOut.json()).toEqual({ error: "not_found" });

    const forbiddenHandler = createDeleteThemeHandler({
      env: baseEnv,
      fetchImpl: vi.fn(
        async () =>
          ({
            ok: true,
            status: 200,
            json: async () => [{ status: "forbidden" }],
          }) as Response,
      ) as unknown as typeof fetch,
    });
    const fbOut = makeResponse();
    await forbiddenHandler(
      {
        method: "POST",
        headers: jsonHeaders({ "x-real-ip": rawIp }),
        body: { themeId: VALID_THEME_ID, deleteToken: EXPECTED_DELETE_TOKEN },
      },
      fbOut.res,
    );
    expect(fbOut.res.statusCode).toBe(403);
    expect(fbOut.json()).toEqual({ error: "forbidden" });

    const rateLimitedHandler = createDeleteThemeHandler({
      env: baseEnv,
      fetchImpl: vi.fn(
        async () =>
          ({
            ok: false,
            status: 400,
            json: async () => ({ code: "42901", message: "delete rate limit exceeded" }),
          }) as Response,
      ) as unknown as typeof fetch,
    });
    const rlOut = makeResponse();
    await rateLimitedHandler(
      {
        method: "POST",
        headers: jsonHeaders({ "x-real-ip": rawIp }),
        body: { themeId: VALID_THEME_ID, deleteToken: EXPECTED_DELETE_TOKEN },
      },
      rlOut.res,
    );
    expect(rlOut.res.statusCode).toBe(429);
    expect(rlOut.json()).toEqual({ error: "rate_limited" });
  });
});
