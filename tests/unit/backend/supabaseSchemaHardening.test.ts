import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("supabase schema hardening", () => {
  const migrationFiles = readdirSync("supabase/migrations").sort();
  const baseMigration = readFileSync(
    "supabase/migrations/20260531000001_feed_backend_pagination.sql",
    "utf8",
  );
  const appearanceMigration = readFileSync(
    "supabase/migrations/20260623000001_preserve_recipe_appearance.sql",
    "utf8",
  );
  const verifiedHandlesMigration = readFileSync(
    "supabase/migrations/20261212000001_verified_handles_and_rate_locks.sql",
    "utf8",
  );
  const serverLikeGuardMigration = readFileSync(
    "supabase/migrations/20261218000001_server_like_guard.sql",
    "utf8",
  );
  const anonPublishAndDeleteMigration = readFileSync(
    "supabase/migrations/20261219000001_anon_publish_and_delete.sql",
    "utf8",
  );
  const anonHandleAndAsciiTitleMigration = readFileSync(
    "supabase/migrations/20261219000002_anon_handle_and_ascii_title.sql",
    "utf8",
  );
  const allMigrationsSql = [
    baseMigration,
    appearanceMigration,
    verifiedHandlesMigration,
    serverLikeGuardMigration,
    anonPublishAndDeleteMigration,
    anonHandleAndAsciiTitleMigration,
  ].join("\n");
  const configToml = readFileSync("supabase/config.toml", "utf8");
  const denoJson = JSON.parse(readFileSync("supabase/functions/deno.json", "utf8")) as {
    compilerOptions?: { strict?: boolean; lib?: string[] };
  };
  const seed = readFileSync("supabase/seed.sql", "utf8");

  it("uses 14-digit UTC migrations as the single schema source of truth with CLI and Deno configs", () => {
    expect(existsSync("supabase/schema.sql")).toBe(false);
    expect(migrationFiles).toEqual([
      "20260531000001_feed_backend_pagination.sql",
      "20260623000001_preserve_recipe_appearance.sql",
      "20261212000001_verified_handles_and_rate_locks.sql",
      "20261218000001_server_like_guard.sql",
      "20261219000001_anon_publish_and_delete.sql",
      "20261219000002_anon_handle_and_ascii_title.sql",
      "20261221000001_anon_publish_receipts.sql",
    ]);
    for (const filename of migrationFiles) {
      expect(filename).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
    }

    expect(baseMigration).toContain("create index if not exists themes_created_at_idx");
    expect(baseMigration).toContain("create index if not exists themes_like_count_idx");
    expect(baseMigration).toContain("create index if not exists themes_parent_idx");

    expect(configToml).toContain('project_id = "huefy"');
    expect(configToml).toContain("major_version = 17");
    expect(configToml).toContain('sql_paths = ["./seed.sql"]');
    expect(configToml).toContain("[functions.theme-og]");
    expect(configToml).toContain("verify_jwt = false");

    expect(denoJson.compilerOptions?.strict).toBe(true);
    expect(denoJson.compilerOptions?.lib).toContain("deno.window");
  });

  it("keeps install counts deduped per theme session", () => {
    expect(baseMigration).toContain("create table if not exists public.theme_installs");
    expect(baseMigration).toContain("primary key (theme_id, session_id)");
    expect(baseMigration).toContain("theme_installs_session_created_at_idx");
    expect(baseMigration).toContain("theme_installs_theme_created_at_idx");
    expect(verifiedHandlesMigration).toContain(
      "create or replace function public.increment_install(theme uuid, session_id text default null)",
    );
    expect(verifiedHandlesMigration).toContain("on conflict do nothing");
    expect(verifiedHandlesMigration).toContain("if normalized_session is null then");
    expect(verifiedHandlesMigration).toContain(
      "digest('huefy-install:' || normalized_session, 'sha256')",
    );
    expect(verifiedHandlesMigration).toContain("theme_installs.session_id = normalized_session");
    expect(verifiedHandlesMigration).toContain(">= 60");
    expect(verifiedHandlesMigration).toContain("theme_installs.theme_id = theme");
    expect(verifiedHandlesMigration).toContain(">= 300");
    expect(verifiedHandlesMigration).toContain(
      "grant execute on function public.increment_install(uuid, text)",
    );
  });

  it("routes likes through split authenticated and service_role RPCs without direct anonymous calls", () => {
    expect(baseMigration).toContain("primary key (theme_id, actor_kind, actor_hash)");
    expect(baseMigration).toContain("create index if not exists theme_likes_actor_created_at_idx");
    expect(serverLikeGuardMigration).toContain("check (actor_kind in ('user', 'anon'))");
    expect(serverLikeGuardMigration).toContain(
      "create index if not exists theme_likes_theme_created_at_idx",
    );

    expect(serverLikeGuardMigration).toContain(
      "drop function if exists public.toggle_theme_like(uuid, boolean)",
    );
    expect(serverLikeGuardMigration).toContain(
      "drop function if exists public.toggle_theme_like(uuid, boolean, text)",
    );
    expect(serverLikeGuardMigration).toContain(
      "create or replace function public.toggle_theme_like(",
    );
    expect(serverLikeGuardMigration).toContain(
      "create or replace function public.toggle_theme_like_anon(",
    );
    expect(serverLikeGuardMigration).toContain("toggle_theme_like requires authentication");
    expect(serverLikeGuardMigration).toContain("resolved_actor_kind constant text := 'user'");
    expect(serverLikeGuardMigration).toContain("resolved_actor_kind constant text := 'anon'");
    expect(serverLikeGuardMigration).toContain("invalid ip_hash");
    expect(serverLikeGuardMigration).toContain("like rate limit exceeded");
    expect(serverLikeGuardMigration).toContain("theme like rate limit exceeded");
    expect(serverLikeGuardMigration).toContain("errcode = '42901'");
    expect(serverLikeGuardMigration).toContain(") >= 30 then");
    expect(serverLikeGuardMigration).toContain(") >= 150 then");
    expect(serverLikeGuardMigration).toContain("huefy:like:actor:");
    expect(serverLikeGuardMigration).toContain("huefy:like:theme:");
    expect(serverLikeGuardMigration).toMatch(
      /create (?:or replace )?function public\.toggle_theme_like\([\s\S]*?set search_path = pg_catalog, public, extensions/,
    );
    expect(serverLikeGuardMigration).toMatch(
      /create (?:or replace )?function public\.toggle_theme_like_anon\([\s\S]*?set search_path = pg_catalog, public, extensions/,
    );
    expect(serverLikeGuardMigration).toContain(
      "revoke all on function public.toggle_theme_like(uuid, boolean) from anon, authenticated",
    );
    expect(serverLikeGuardMigration).toContain(
      "grant execute on function public.toggle_theme_like(uuid, boolean) to authenticated",
    );
    expect(serverLikeGuardMigration).not.toContain(
      "grant execute on function public.toggle_theme_like(uuid, boolean) to anon",
    );
    expect(serverLikeGuardMigration).not.toContain(
      "grant execute on function public.toggle_theme_like(uuid, boolean, text) to anon",
    );
    expect(serverLikeGuardMigration).toContain(
      "revoke all on function public.toggle_theme_like_anon(uuid, boolean, text) from anon, authenticated",
    );
    expect(serverLikeGuardMigration).toContain(
      "grant execute on function public.toggle_theme_like_anon(uuid, boolean, text) to service_role",
    );

    expect(baseMigration).toContain("grant select on table public.theme_likes to authenticated");
    expect(baseMigration).not.toContain("grant insert on table public.theme_likes to anon");
    expect(baseMigration).not.toContain(
      "grant select, insert, delete on table public.theme_likes to authenticated",
    );
    expect(
      baseMigration.indexOf(
        "alter table public.theme_likes drop constraint if exists theme_likes_pkey",
      ),
    ).toBeLessThan(
      baseMigration.indexOf("alter table public.theme_likes alter column user_id drop not null"),
    );
  });

  it("keeps feed ranking behind a public RPC", () => {
    expect(baseMigration).toContain("drop function if exists public.feed_ranked(text, integer)");
    expect(baseMigration).toContain("create function public.feed_ranked");
    expect(baseMigration).toContain("themes_recipe_mood_idx");
    expect(baseMigration).toContain("themes_recipe_hue_idx");
    expect(baseMigration).toContain("themes_trending_cursor_idx");
    expect(baseMigration).toContain("on public.themes (like_count desc, created_at desc, id desc)");
    expect(baseMigration).toContain("like_count::bigint * 2");
    expect(baseMigration).not.toContain("install_count::bigint * 3");
    expect(baseMigration).toContain("cursor_score bigint default null");
    expect(baseMigration).toContain("mood_filter text default null");
    expect(baseMigration).toContain("search_query text default null");
    expect(baseMigration).toContain("hue_wrap boolean default false");
    expect(baseMigration).toContain("themes.like_count::bigint * 2");
    expect(baseMigration).not.toContain("extract(epoch from (now() - themes.created_at))");
    expect(baseMigration).toContain("when coalesce(hue_wrap, false)");
    expect(baseMigration).toContain("ranked.id desc");
    expect(baseMigration).toContain("limit greatest(1, least(coalesce(result_limit, 30), 61))");
    expect(baseMigration).toContain(
      "grant execute on function public.feed_ranked(text, integer, bigint, timestamptz, uuid, text, integer, integer, boolean, text)",
    );
  });

  it("routes publishing through a backend-owned RPC", () => {
    expect(baseMigration).toContain('drop policy if exists "authenticated can publish"');
    expect(baseMigration).toContain("revoke all on table public.themes from anon, authenticated");
    expect(baseMigration).not.toContain(
      "grant select on table public.themes to anon, authenticated",
    );
    expect(baseMigration).toContain("owner_user_id uuid references auth.users(id)");
    expect(baseMigration).toContain("themes_owner_created_at_idx");
    expect(verifiedHandlesMigration).toContain("create or replace function public.publish_theme");
    expect(verifiedHandlesMigration).toContain("publish_theme requires authentication");
    expect(verifiedHandlesMigration).toContain("publish rate limit exceeded");
    expect(verifiedHandlesMigration).toContain("pg_column_size(theme_recipe) > 4096");
    expect(verifiedHandlesMigration).toContain("normalized_overrides jsonb");
    expect(verifiedHandlesMigration).toContain(
      "jsonb_build_object('overrides', normalized_overrides)",
    );
    expect(verifiedHandlesMigration).toContain(
      "grant execute on function public.publish_theme(text, jsonb, uuid)",
    );
  });

  it("preserves light/dark recipe appearance through publish_theme", () => {
    for (const sql of [appearanceMigration, verifiedHandlesMigration]) {
      expect(sql).toContain("normalized_appearance text");
      expect(sql).toContain("theme_recipe->>'appearance'");
      expect(sql).toContain("unsupported theme appearance");
      expect(sql).toContain("'appearance', normalized_appearance");
    }
    expect(seed).toContain("'appearance'");
    expect(seed).toContain("then 'light'");
  });

  it("keeps exposed RPC grants explicit", () => {
    for (const signature of [
      "public.publish_theme(text, jsonb, uuid)",
      "public.publish_theme_anon(text, jsonb, uuid, text, text, text, text)",
      "public.delete_theme_anon(uuid, text, text)",
      "public.toggle_theme_like(uuid, boolean)",
      "public.toggle_theme_like_anon(uuid, boolean, text)",
      "public.increment_install(uuid, text)",
      "public.feed_ranked(text, integer, bigint, timestamptz, uuid, text, integer, integer, boolean, text)",
      "public.theme_detail(uuid)",
      "public.themes_by_handle(text, integer)",
    ]) {
      expect(allMigrationsSql).toContain(`revoke all on function ${signature} from public`);
    }
  });

  it("routes public detail and profile reads through explicit RPCs", () => {
    expect(baseMigration).toContain("create function public.theme_detail");
    expect(baseMigration).toContain("create function public.themes_by_handle");
    expect(baseMigration).toContain(
      "grant execute on function public.theme_detail(uuid) to anon, authenticated",
    );
    expect(baseMigration).toContain(
      "grant execute on function public.themes_by_handle(text, integer) to anon, authenticated",
    );
  });

  it("clears stale table policies and keeps direct write grants closed", () => {
    expect(baseMigration).toContain("from pg_policies");
    expect(baseMigration).toContain("drop policy if exists %I on public.theme_likes");
    expect(baseMigration).toContain("drop policy if exists %I on public.theme_installs");
    expect(baseMigration).toContain("revoke all on table public.themes from public");
    expect(baseMigration).toContain("revoke all on table public.theme_likes from public");
    expect(baseMigration).toContain(
      "revoke all on table public.theme_likes from anon, authenticated",
    );
    expect(baseMigration).toContain("grant select on table public.theme_likes to authenticated");
    expect(baseMigration).not.toContain("grant insert on table public.theme_likes to anon");
    expect(baseMigration).toContain("revoke all on table public.theme_installs from public");
    expect(baseMigration).toContain(
      "revoke all on table public.theme_installs from anon, authenticated",
    );
    expect(baseMigration).toContain(
      "revoke all on function public.sync_like_count() from anon, authenticated",
    );
  });

  it("uses fixed search paths on security-definer functions", () => {
    for (const functionName of [
      "publish_theme",
      "publish_theme_anon",
      "delete_theme_anon",
      "sync_like_count",
      "increment_install",
      "feed_ranked",
      "theme_detail",
      "themes_by_handle",
    ]) {
      expect(allMigrationsSql).toMatch(
        new RegExp(
          `create (?:or replace )?function public\\.${functionName}[\\s\\S]*?set search_path = pg_catalog, public`,
        ),
      );
    }
  });

  it("keeps local development seed data with RFC-4122 v4 UUIDs in source control", () => {
    expect(baseMigration).toContain("Huefy feed backend hardening + cursor pagination");
    expect(baseMigration).toContain("create table if not exists public.theme_likes");
    expect(baseMigration).toContain("create trigger trg_sync_like_count");
    expect(baseMigration).toContain("create table if not exists public.theme_installs");
    expect(baseMigration).toContain("create function public.feed_ranked");
    expect(appearanceMigration).toContain("create or replace function public.publish_theme");

    expect(seed).toContain("Local development seed only");
    expect(seed).toContain("generate_series(1, 48)");
    expect(seed).toContain("'4' || substr(hash, 14, 3)");
    expect(seed).toContain("substr('89ab'");
    expect(seed).toContain("jsonb_build_object");
    expect(seed).toContain("on conflict (id) do update");
    expect(seed).not.toContain("like_count = excluded.like_count");
    expect(seed).not.toContain("install_count = excluded.install_count");
    expect(seed).not.toContain("created_at = excluded.created_at");
    expect(allMigrationsSql).not.toContain("sample shared themes");
  });

  it("binds unique public handles to server-verified provider identity", () => {
    expect(verifiedHandlesMigration).toContain("create table if not exists public.creator_handles");
    expect(verifiedHandlesMigration).toContain("handle           text not null unique");
    expect(verifiedHandlesMigration).toContain(
      "constraint creator_handles_provider_subject_unique unique (provider, provider_subject)",
    );
    expect(verifiedHandlesMigration).toContain(
      "revoke all on table public.creator_handles from public",
    );
    expect(verifiedHandlesMigration).toContain(
      "revoke all on table public.creator_handles from anon, authenticated",
    );
    expect(verifiedHandlesMigration).toContain("verified provider identity required to publish");
    expect(verifiedHandlesMigration).toContain("from auth.identities i");
    expect(verifiedHandlesMigration).not.toContain("claims->'user_metadata'");
    expect(verifiedHandlesMigration).toContain("verified_owner as");
    expect(verifiedHandlesMigration).toContain(
      "themes.owner_user_id = (select user_id from verified_owner)",
    );
    expect(verifiedHandlesMigration).not.toContain("v_provider := 'legacy'");
    expect(verifiedHandlesMigration).toContain("coalesce(v_username, '')");
  });

  it("serializes RPC rate limits with transactional advisory locks", () => {
    expect(verifiedHandlesMigration).toContain("pg_advisory_xact_lock");
    expect(verifiedHandlesMigration).toContain("huefy:publish:");
    expect(verifiedHandlesMigration).toContain("huefy:handle:");
    expect(verifiedHandlesMigration).toContain("huefy:like:");
    expect(verifiedHandlesMigration).toContain("huefy:install:session:");
    expect(verifiedHandlesMigration).toContain("huefy:install:theme:");
  });

  it("hardens anonymous publish and token-guarded delete RPCs behind service_role", () => {
    const sql = anonPublishAndDeleteMigration;

    expect(sql).toContain("add column if not exists delete_token_hash text");
    expect(sql).toContain("themes_delete_token_hash_format");
    expect(sql).toContain(
      "check (delete_token_hash is null or delete_token_hash ~ '^[0-9a-f]{64}$') not valid",
    );

    expect(sql).toContain("create table if not exists public.anon_publish_events");
    expect(sql).toContain(
      "action      text not null default 'publish' check (action in ('publish', 'delete'))",
    );
    expect(sql).toContain("ip_hash     text not null check (ip_hash ~ '^[0-9a-f]{64}$')");
    expect(sql).toContain("subnet_hash text not null check (subnet_hash ~ '^[0-9a-f]{64}$')");
    expect(sql).toContain("anon_publish_events_ip_action_created_idx");
    expect(sql).toContain("anon_publish_events_subnet_action_created_idx");
    expect(sql).toContain("anon_publish_events_created_idx");
    expect(sql).toContain("alter table public.anon_publish_events enable row level security");
    expect(sql).toContain("drop policy if exists %I on public.anon_publish_events");
    expect(sql).toContain(
      "revoke all on table public.anon_publish_events from public, anon, authenticated;",
    );

    // Reserved handles protected in v2 OAuth publish_theme
    expect(sql).toContain("base_handle in ('community', 'anonymous', 'anon', 'huefy')");
    expect(sql).toContain("base_handle := 'u-' || suffix_hash;");

    // delete_theme_anon contract, advisory lock, constant-time XOR, row-scoped delete, and grants
    expect(sql).toContain("create or replace function public.delete_theme_anon(");
    expect(sql).toMatch(
      /create or replace function public\.delete_theme_anon\([\s\S]*?set search_path = pg_catalog, public, extensions/,
    );
    expect(sql).toContain("huefy:anon_del:ip:");
    expect(sql).toContain("delete rate limit exceeded");
    expect(sql).toContain(") >= 30 then");
    expect(sql).toContain("v_stored_bytes := decode(stored_hash, 'hex');");
    expect(sql).toContain("v_provided_bytes := decode(v_provided_hash, 'hex');");
    expect(sql).toContain("for i in 0..31 loop");
    expect(sql).toContain(
      "v_diff := v_diff | (get_byte(v_stored_bytes, i) # get_byte(v_provided_bytes, i));",
    );
    expect(sql).toContain(
      "delete from public.themes where id = target_theme_id and delete_token_hash = stored_hash;",
    );
    expect(sql).toContain("return query select 'not_found'::text;");
    expect(sql).toContain("return query select 'forbidden'::text;");
    expect(sql).toContain("return query select 'deleted'::text;");
    expect(sql).toContain(
      "revoke all on function public.delete_theme_anon(uuid, text, text) from public;",
    );
    expect(sql).toContain(
      "revoke all on function public.delete_theme_anon(uuid, text, text) from anon, authenticated;",
    );
    expect(sql).toContain(
      "grant execute on function public.delete_theme_anon(uuid, text, text) to service_role;",
    );
    expect(sql).not.toContain(
      "grant execute on function public.delete_theme_anon(uuid, text, text) to anon",
    );
    expect(sql).not.toContain(
      "grant execute on function public.delete_theme_anon(uuid, text, text) to authenticated",
    );

    // Latest 7-arg publish_theme_anon migration (English-only ASCII titles + optional moderated handles)
    const handleSql = anonHandleAndAsciiTitleMigration;
    expect(handleSql).toContain(
      "drop function if exists public.publish_theme_anon(text, jsonb, uuid, text, text, text);",
    );
    expect(handleSql).toContain(
      "drop function if exists public.publish_theme_anon(text, jsonb, uuid, text, text, text, text);",
    );
    expect(handleSql).toContain("create or replace function public.publish_theme_anon(");
    expect(handleSql).toContain("p_handle text default 'community'");
    expect(handleSql).toMatch(
      /create or replace function public\.publish_theme_anon\([\s\S]*?set search_path = pg_catalog, public, extensions/,
    );
    expect(handleSql).toContain(
      "regexp_replace(trim(coalesce(theme_name, theme_recipe->>'name', '')), '\\s+', ' ', 'g')",
    );
    expect(handleSql).toContain("char_length(normalized_name) between 2 and 32");
    expect(handleSql).toContain("normalized_name ~ '^[A-Za-z0-9 .+-]+$'");
    expect(handleSql).toContain("normalized_name ~ '[A-Za-z]'");
    expect(handleSql).toContain("normalized_name !~* '(https?://|www\\.|@)'");

    expect(handleSql).toContain(
      "v_handle := lower(trim(coalesce(nullif(trim(coalesce(p_handle, '')), ''), 'community')));",
    );
    expect(handleSql).toContain("char_length(v_handle) between 2 and 24");
    expect(handleSql).toContain("v_handle ~ '^[a-z0-9][a-z0-9._-]{0,22}[a-z0-9]$'");
    expect(handleSql).toContain("v_handle !~ '\\.\\.'");
    expect(handleSql).toContain("raise exception 'invalid handle'");
    expect(handleSql).toContain("raise exception 'reserved handle'");
    for (const reserved of [
      "admin",
      "administrator",
      "root",
      "support",
      "staff",
      "mod",
      "moderator",
      "official",
      "huefy",
      "system",
      "security",
      "help",
      "privacy",
      "anonymous",
      "anon",
      "studio",
      "themes",
      "feed",
      "vscode",
      "github",
      "vercel",
      "supabase",
    ]) {
      expect(handleSql).toContain(`'${reserved}'`);
    }
    expect(handleSql).toContain("from public.creator_handles ch where lower(ch.handle) = v_handle");
    expect(handleSql).toContain("and (t.owner_user_id is not null or t.delete_token_hash is null)");
    expect(handleSql).toContain("raise exception 'handle already reserved'");
    expect(handleSql).toContain("errcode = '23505'");

    // Deterministic deadlock-free lock order: global -> handle -> subnet -> ip, all taken
    // before the rate-limit counts and the handle collision check.
    const anonBody =
      handleSql.match(
        /create or replace function public\.publish_theme_anon\([\s\S]*?\nend \$\$;/,
      )?.[0] ?? "";
    const globalLock = anonBody.indexOf("'huefy:anon_pub:global'");
    const handleLock = anonBody.indexOf("'huefy:handle:' || v_handle");
    const subLock = anonBody.indexOf("'huefy:anon_pub:sub:' || v_subnet_hash");
    const ipLock = anonBody.indexOf("'huefy:anon_pub:ip:' || v_ip_hash");
    expect(globalLock).toBeGreaterThan(-1);
    expect(globalLock).toBeLessThan(handleLock);
    expect(handleLock).toBeLessThan(subLock);
    expect(subLock).toBeLessThan(ipLock);
    expect(ipLock).toBeLessThan(anonBody.indexOf(") >= 250 then"));
    expect(ipLock).toBeLessThan(anonBody.indexOf(") >= 5 then"));
    expect(handleLock).toBeLessThan(anonBody.indexOf("raise exception 'handle already reserved'"));
    expect(anonBody).toMatch(
      /if v_handle <> 'community' then\s+perform pg_catalog\.pg_advisory_xact_lock\(\s+pg_catalog\.hashtextextended\('huefy:handle:' \|\| v_handle, 0\)/,
    );
    expect(handleSql).toContain(") >= 5 then");
    expect(handleSql).toContain(") >= 15 then");
    expect(handleSql).toContain(") >= 8 then");
    expect(handleSql).toContain(") >= 250 then");
    expect(handleSql).toContain("interval '48 hours'");
    expect(handleSql).toContain("limit 100");
    expect(handleSql).toContain("resolved_parent := null;");
    expect(handleSql).toContain(
      "insert into public.themes (handle, name, recipe, owner_user_id, parent_id, delete_token_hash)",
    );
    expect(handleSql).toContain(
      "values (v_handle, normalized_name, normalized_recipe, null, resolved_parent, v_delete_token_hash)",
    );
    expect(handleSql).toContain(
      "revoke all on function public.publish_theme_anon(text, jsonb, uuid, text, text, text, text) from public;",
    );
    expect(handleSql).toContain(
      "revoke all on function public.publish_theme_anon(text, jsonb, uuid, text, text, text, text) from anon, authenticated;",
    );
    expect(handleSql).toContain(
      "grant execute on function public.publish_theme_anon(text, jsonb, uuid, text, text, text, text) to service_role;",
    );
    expect(handleSql).not.toContain(
      "grant execute on function public.publish_theme_anon(text, jsonb, uuid, text, text, text, text) to anon",
    );
    expect(handleSql).not.toContain(
      "grant execute on function public.publish_theme_anon(text, jsonb, uuid, text, text, text, text) to authenticated",
    );
    expect(handleSql).not.toContain(
      "grant execute on function public.publish_theme_anon(text, jsonb, uuid, text, text, text) to service_role;",
    );

    // Ensure publish_theme_anon does not silently fall back to 'Untitled'
    const anonPubBody = handleSql.match(
      /create or replace function public\.publish_theme_anon\([\s\S]*?\nend \$\$;/,
    )?.[0];
    expect(anonPubBody).toBeTruthy();
    expect(anonPubBody).not.toContain("'Untitled'");
  });

  it("gives authenticated publish_theme the same ASCII title, handle, and handle-lock rules", () => {
    const handleSql = anonHandleAndAsciiTitleMigration;
    const authBody = handleSql.match(
      /create or replace function public\.publish_theme\(\n[\s\S]*?\nend \$\$;/,
    )?.[0];
    expect(authBody).toBeTruthy();
    const body = authBody ?? "";

    // Latest definition of publish_theme lives in the last migration.
    expect(
      handleSql.lastIndexOf("create or replace function public.publish_theme(\n"),
    ).toBeGreaterThan(
      handleSql.lastIndexOf("create or replace function public.publish_theme_anon("),
    );
    expect(body).toMatch(/set search_path = pg_catalog, public, extensions/);
    expect(body).toContain("publish_theme requires authentication");

    // Exact same title rule as publish_theme_anon (22023), never an 'Untitled' fallback.
    for (const rule of [
      "regexp_replace(trim(coalesce(theme_name, theme_recipe->>'name', '')), '\\s+', ' ', 'g')",
      "char_length(normalized_name) between 2 and 32",
      "normalized_name ~ '^[A-Za-z0-9 .+-]+$'",
      "normalized_name ~ '[A-Za-z]'",
      "normalized_name !~* '(https?://|www\\.|@)'",
      "raise exception 'invalid theme name'",
      "errcode = '22023'",
    ]) {
      expect(body).toContain(rule);
    }
    expect(body).not.toContain("'Untitled'");
    expect(body).not.toContain("left(nullif(trim(coalesce(theme_name");

    // Same reserved-handle denylist and handle format rules, falling back to u-<hash>.
    for (const reserved of [
      "community",
      "admin",
      "official",
      "huefy",
      "anonymous",
      "anon",
      "github",
      "supabase",
    ]) {
      expect(body).toContain(`'${reserved}'`);
    }
    expect(body).toContain("base_handle ~ '^[a-z0-9][a-z0-9._-]*[a-z0-9]$'");
    expect(body).toContain("base_handle !~ '\\.\\.'");
    expect(body).toContain("base_handle := 'u-' || suffix_hash;");

    // Same huefy:handle:<handle> lock as publish_theme_anon, held before the collision check.
    const actorLock = body.indexOf("'huefy:publish:' || actor::text");
    const candidateLock = body.indexOf("'huefy:handle:' || candidate_handle");
    expect(actorLock).toBeGreaterThan(-1);
    expect(actorLock).toBeLessThan(candidateLock);
    expect(candidateLock).toBeLessThan(
      body.indexOf("from public.creator_handles ch where lower(ch.handle) = candidate_handle"),
    );
    expect(body).toContain("and t.owner_user_id is distinct from actor");
    expect(body).toContain("'huefy:handle:' || resolved_handle");
    expect(body.indexOf("'huefy:handle:' || resolved_handle")).toBeLessThan(
      body.indexOf("insert into public.themes (handle, name, recipe, owner_user_id, parent_id)"),
    );
    expect(body).toContain("resolved_parent := null;");

    expect(handleSql).toContain(
      "revoke all on function public.publish_theme(text, jsonb, uuid) from public, anon, authenticated;",
    );
    expect(handleSql).toContain(
      "grant execute on function public.publish_theme(text, jsonb, uuid) to authenticated;",
    );
    expect(handleSql).not.toContain(
      "grant execute on function public.publish_theme(text, jsonb, uuid) to anon",
    );
  });

  it("never exposes delete_token_hash through public feed, detail, profile, or publish RPCs", () => {
    for (const functionName of ["feed_ranked", "theme_detail", "themes_by_handle"]) {
      const fnMatch = baseMigration.match(
        new RegExp(
          `create (?:or replace )?function public\\.${functionName}\\([\\s\\S]*?\\n\\$\\$;`,
        ),
      );
      expect(fnMatch?.[0]).toBeTruthy();
      expect(fnMatch?.[0]).not.toContain("delete_token_hash");
      expect(fnMatch?.[0]).not.toMatch(/select\s+\*/i);
    }

    for (const migrationSql of [anonPublishAndDeleteMigration, anonHandleAndAsciiTitleMigration]) {
      const anonPubReturns = migrationSql.match(
        /create or replace function public\.publish_theme_anon\([\s\S]*?returns table \(([\s\S]*?)\)/,
      )?.[1];
      expect(anonPubReturns).toBeTruthy();
      expect(anonPubReturns).not.toContain("delete_token_hash");

      const anonPubReturning = migrationSql.match(
        /insert into public\.themes \(handle, name, recipe, owner_user_id, parent_id, delete_token_hash\)[\s\S]*?returning([\s\S]*?);/,
      )?.[1];
      expect(anonPubReturning).toBeTruthy();
      expect(anonPubReturning).not.toContain("delete_token_hash");
    }
  });
});
