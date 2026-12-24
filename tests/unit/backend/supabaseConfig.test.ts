import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getExtensionWebviewBuildSpec } from "../../../scripts/sync-extension-webview-dist.mjs";
import { loadEnv } from "vite";
import { describe, expect, it } from "vitest";
import {
  normalizeSupabaseUrl,
  resolveSupabaseConfig,
} from "../../../src/shared/infra/supabaseConfig";

describe("supabaseConfig", () => {
  it("normalizes valid http(s) URLs and strips trailing slashes", () => {
    expect(normalizeSupabaseUrl("https://api.example.test/")).toBe("https://api.example.test");
    expect(normalizeSupabaseUrl("  https://api.example.test///  ")).toBe(
      "https://api.example.test",
    );
    expect(normalizeSupabaseUrl("http://127.0.0.1:54321/")).toBe("http://127.0.0.1:54321");
    expect(normalizeSupabaseUrl("https://api.example.test/prefix/")).toBe(
      "https://api.example.test/prefix",
    );
  });

  it("rejects blank, malformed, non-http, credentialed, or query/hash URLs", () => {
    expect(normalizeSupabaseUrl("")).toBeUndefined();
    expect(normalizeSupabaseUrl("   ")).toBeUndefined();
    expect(normalizeSupabaseUrl(undefined)).toBeUndefined();
    expect(normalizeSupabaseUrl("not-a-url")).toBeUndefined();
    expect(normalizeSupabaseUrl("javascript:alert(1)")).toBeUndefined();
    expect(normalizeSupabaseUrl("ftp://api.example.test")).toBeUndefined();
    expect(normalizeSupabaseUrl("https://user:pass@api.example.test")).toBeUndefined();
    expect(normalizeSupabaseUrl("https://api.example.test?foo=1")).toBeUndefined();
    expect(normalizeSupabaseUrl("https://api.example.test#frag")).toBeUndefined();
  });

  it("resolves test, configured web, and blank extension webview environments", () => {
    expect(resolveSupabaseConfig({ MODE: "test" })).toEqual({
      url: "https://supabase.test",
      anonKey: "test-anon-key",
      configured: true,
    });

    expect(
      resolveSupabaseConfig({
        MODE: "production",
        VITE_SUPABASE_URL: "https://api.example.test/",
        VITE_SUPABASE_ANON_KEY: "  public-anon-key  ",
      }),
    ).toEqual({
      url: "https://api.example.test",
      anonKey: "public-anon-key",
      configured: true,
    });

    expect(
      resolveSupabaseConfig({
        MODE: "production",
        VITE_SUPABASE_URL: "",
        VITE_SUPABASE_ANON_KEY: "",
      }),
    ).toEqual({
      url: undefined,
      anonKey: undefined,
      configured: false,
    });

    expect(
      resolveSupabaseConfig({
        MODE: "production",
        VITE_SUPABASE_URL: "https://api.example.test",
        VITE_SUPABASE_ANON_KEY: "",
      }),
    ).toEqual({
      url: "https://api.example.test",
      anonKey: undefined,
      configured: false,
    });
  });

  it("keeps extension webview builds blank even when .env.local exists on disk", () => {
    const { env } = getExtensionWebviewBuildSpec();
    const dir = mkdtempSync(join(tmpdir(), "huefy-vite-env-"));
    const prevUrl = process.env.VITE_SUPABASE_URL;
    const prevKey = process.env.VITE_SUPABASE_ANON_KEY;
    try {
      writeFileSync(
        join(dir, ".env.local"),
        "VITE_SUPABASE_URL=https://local-env.example.test\nVITE_SUPABASE_ANON_KEY=local-anon-key\n",
      );
      process.env.VITE_SUPABASE_URL = env.VITE_SUPABASE_URL;
      process.env.VITE_SUPABASE_ANON_KEY = env.VITE_SUPABASE_ANON_KEY;
      const loaded = loadEnv("production", dir, "VITE_");
      expect(loaded.VITE_SUPABASE_URL).toBe("");
      expect(loaded.VITE_SUPABASE_ANON_KEY).toBe("");
      expect(resolveSupabaseConfig({ MODE: "production", ...loaded }).configured).toBe(false);
    } finally {
      if (prevUrl === undefined) delete process.env.VITE_SUPABASE_URL;
      else process.env.VITE_SUPABASE_URL = prevUrl;
      if (prevKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
      else process.env.VITE_SUPABASE_ANON_KEY = prevKey;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
