import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultTheme } from "../../../src/shared/model/models";
import { serializeStudioDraftExport } from "../../../src/extension/drafts/studioDraftPayload";
import {
  CLI_VERSION,
  buildFormatFiles,
  emitFiles,
  isCliEntrypoint,
  parseExportArgs,
  parseInstallArgs,
  runCli,
  renderFilesForStdout,
  resolveThemeRow,
  themeFromRecipe,
} from "../../../cli/huefy";

import {
  buildTerminalBundleArchive,
  type TerminalBundleArchivePayload,
} from "../../../src/shared/targets";

const row = {
  id: "theme-1",
  handle: "huefy",
  name: "Coral Pulse",
  install_count: 0,
  like_count: 2087,
  recipe: {
    schema: 1,
    name: "Coral Pulse",
    hue: 12,
    mood: "bold",
    seed: 2131883,
  },
} as const;

describe("huefy install CLI", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("prints CLI_VERSION for --version and -v", async () => {
    expect(CLI_VERSION).toBe("0.1.0");
    const chunks: string[] = [];
    const writeSpy = vi.spyOn(process.stdout, "write").mockImplementation(((
      chunk: string | Uint8Array,
    ) => {
      chunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
      return true;
    }) as typeof process.stdout.write);

    try {
      await runCli(["--version"]);
      await runCli(["-v"]);
    } finally {
      writeSpy.mockRestore();
    }

    expect(chunks).toEqual([`${CLI_VERSION}\n`, `${CLI_VERSION}\n`]);
  });

  it("prefers HUEFY_SUPABASE_* env vars over VITE_SUPABASE_* fallback in install args", () => {
    const keys = [
      "HUEFY_SUPABASE_URL",
      "HUEFY_SUPABASE_ANON_KEY",
      "VITE_SUPABASE_URL",
      "VITE_SUPABASE_ANON_KEY",
    ] as const;
    const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));

    try {
      process.env.HUEFY_SUPABASE_URL = "https://primary.supabase.example";
      process.env.HUEFY_SUPABASE_ANON_KEY = "primary-anon-key";
      process.env.VITE_SUPABASE_URL = "https://fallback.supabase.example";
      process.env.VITE_SUPABASE_ANON_KEY = "fallback-anon-key";

      const primary = parseInstallArgs(["install", "theme-1"]);
      expect(primary.options.supabaseUrl).toBe("https://primary.supabase.example");
      expect(primary.options.supabaseAnonKey).toBe("primary-anon-key");

      delete process.env.HUEFY_SUPABASE_URL;
      delete process.env.HUEFY_SUPABASE_ANON_KEY;

      const fallback = parseInstallArgs(["install", "theme-1"]);
      expect(fallback.options.supabaseUrl).toBe("https://fallback.supabase.example");
      expect(fallback.options.supabaseAnonKey).toBe("fallback-anon-key");
    } finally {
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });

  it("parses install targets and terminal output options", () => {
    const parsed = parseInstallArgs([
      "install",
      "@huefy/Coral-Pulse",
      "--format",
      "kitty",
      "--out",
      "tmp-theme",
    ]);

    expect(parsed.target).toBe("@huefy/Coral-Pulse");
    expect(parsed.options.format).toBe("kitty");
    expect(parsed.options.outDir).toBe("tmp-theme");
  });

  it("never consumes another flag as the output directory", () => {
    expect(() => parseExportArgs(["export", "--default", "--out", "--overwrite"])).toThrow(
      "--out requires a directory path",
    );
    expect(() => parseInstallArgs(["install", "id-1", "--out", "--force"])).toThrow(
      "--out requires a directory path",
    );
    const explicit = parseExportArgs(["export", "--default", "--out", "./--overwrite"]);
    expect(explicit.options.outDir).toBe("./--overwrite");
    expect(explicit.options.overwrite).toBe(false);
  });

  it("derives terminal files from the canonical recipe", () => {
    const theme = themeFromRecipe(row);
    const files = buildFormatFiles(theme, "bundle");

    expect(theme.name).toBe("Coral Pulse");
    expect(files.map((file) => file.filename)).toEqual([
      "coral-pulse.itermcolors",
      "coral-pulse-windows-terminal.json",
      "coral-pulse-alacritty.toml",
      "coral-pulse-kitty.conf",
      "coral-pulse-ghostty.conf",
      "coral-pulse-cmux.conf",
      "coral-pulse-wezterm.toml",
      "coral-pulse-warp.yaml",
    ]);
    expect(files[3].content).toContain("foreground #");
    const archive = JSON.parse(
      buildTerminalBundleArchive(theme).content,
    ) as TerminalBundleArchivePayload;
    expect(
      archive.files.map(({ filename, content, mimeType }) => ({
        filename,
        content,
        type: mimeType,
      })),
    ).toEqual(files);
    expect(archive.targets.flatMap((id) => buildFormatFiles(theme, id))).toEqual(files);
  });

  it("clamps untrusted recipe overrides and metadata in themeFromRecipe", () => {
    const maliciousRecipe = JSON.parse(
      '{"schema":1,"hue":750,"mood":"wild","appearance":"sepia","seed":-5,"overrides":{"__proto__":"#112233","toString":"#445566","background":"not-a-color","keyword":"#7AA2F7"}}',
    );
    const theme = themeFromRecipe({
      id: "row-untrusted",
      name: `  ${"x".repeat(120)}  `,
      recipe: maliciousRecipe,
    });

    expect(theme.name).toHaveLength(96);
    expect(Object.getPrototypeOf(theme.tokens)).toBe(Object.prototype);
    expect(Object.hasOwn(theme.tokens, "__proto__")).toBe(false);
    expect(Object.hasOwn(theme.tokens, "toString")).toBe(false);
    expect(typeof theme.tokens.toString).toBe("function");
    expect(theme.ui.background).toMatch(/^#[0-9a-f]{6}$/);
    expect(theme.tokens.keyword.color).toBe("#7aa2f7");
  });

  it("emits raw parseable content for single-target stdout and named headers for multi-file bundles", () => {
    const theme = themeFromRecipe(row);
    const singleVscode = renderFilesForStdout(buildFormatFiles(theme, "vscode"));
    expect(singleVscode).not.toContain("# --- ");
    expect(() => JSON.parse(singleVscode)).not.toThrow();

    const singleKitty = renderFilesForStdout(buildFormatFiles(theme, "kitty"));
    expect(singleKitty).not.toContain("# --- coral-pulse-kitty.conf ---");
    expect(singleKitty).toContain("color15");

    const multiBundle = renderFilesForStdout(buildFormatFiles(theme, "bundle"));
    expect(multiBundle).toContain("# --- coral-pulse-kitty.conf ---");
    expect(multiBundle).toContain("# --- coral-pulse-ghostty.conf ---");
  });

  it("resolves theme ids through the theme_detail RPC", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify([row]), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(
      resolveThemeRow("theme-1", {
        supabaseUrl: "https://supabase.example",
        supabaseAnonKey: "anon-key",
      }),
    ).resolves.toMatchObject({ id: "theme-1" });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(
      "https://supabase.example/rest/v1/rpc/theme_detail",
    );
    expect(String(fetchSpy.mock.calls[0]?.[0])).not.toContain("/rest/v1/themes?");
    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
      theme: "theme-1",
    });
  });

  it("resolves handle targets through the themes_by_handle RPC", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify([row]), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(
      resolveThemeRow("@huefy/Coral-Pulse", {
        supabaseUrl: "https://supabase.example",
        supabaseAnonKey: "anon-key",
      }),
    ).resolves.toMatchObject({ handle: "huefy", name: "Coral Pulse" });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(
      "https://supabase.example/rest/v1/rpc/themes_by_handle",
    );
    expect(String(fetchSpy.mock.calls[0]?.[0])).not.toContain("/rest/v1/themes?");
    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
      profile_handle: "huefy",
      result_limit: 120,
    });
  });

  it("requires explicit Supabase env for live CLI resolution", async () => {
    await expect(
      resolveThemeRow("theme-1", { supabaseUrl: "", supabaseAnonKey: "" }),
    ).rejects.toThrow("VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY");
  });

  it("recognizes the CLI entrypoint through a symlinked argv path", () => {
    const realpath = (targetPath: string) => targetPath.replace(/^\/tmp\//, "/private/tmp/");

    expect(isCliEntrypoint("file:///private/tmp/huefy.mjs", "/tmp/huefy.mjs", realpath)).toBe(true);
  });

  it("supports vscode, windowsterminal alias, and offline export args", () => {
    const theme = themeFromRecipe(row);
    expect(parseInstallArgs(["install", "id-1", "--format", "vscode"]).options.format).toBe(
      "vscode",
    );
    expect(
      parseInstallArgs(["install", "id-1", "--format", "windowsterminal"]).options.format,
    ).toBe("windowsterminal");

    const parsedExport = parseExportArgs([
      "export",
      "--default",
      "--format",
      "all",
      "--out",
      "out-dir",
    ]);
    expect(parsedExport.source).toBe("--default");
    expect(parsedExport.options.format).toBe("all");
    expect(parsedExport.options.outDir).toBe("out-dir");

    const vscodeFile = buildFormatFiles(theme, "vscode")[0];
    expect(vscodeFile?.filename).toBe("coral-pulse-color-theme.json");
    const vscodeJson = JSON.parse(vscodeFile?.content ?? "{}") as {
      colors: Record<string, string>;
    };
    expect(vscodeJson.colors["terminal.ansiRed"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(vscodeJson.colors["terminalCursor.foreground"]).toBe(theme.ui.foreground);

    const winAlias = buildFormatFiles(theme, "windowsterminal")[0];
    const winLegacy = buildFormatFiles(theme, "windows")[0];
    expect(winAlias).toEqual(winLegacy);

    const nvimDirect = buildFormatFiles(theme, "nvim")[0];
    const neovimAlias = buildFormatFiles(theme, "neovim")[0];
    expect(neovimAlias).toEqual(nvimDirect);
    expect(nvimDirect?.filename).toBe("coral-pulse.lua");
  });

  it("distinguishes non-ASCII Unicode theme names and rejects ambiguous handle matches", async () => {
    const springRow = { ...row, id: "theme-spring", name: "봄" };
    const winterRow = { ...row, id: "theme-winter", name: "겨울" };
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify([springRow, winterRow]), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(
      resolveThemeRow("@huefy/겨울", {
        supabaseUrl: "https://supabase.example",
        supabaseAnonKey: "anon-key",
      }),
    ).resolves.toMatchObject({ id: "theme-winter", name: "겨울" });

    const dupA = { ...row, id: "theme-a", name: "Coral Pulse" };
    const dupB = { ...row, id: "theme-b", name: "Coral-Pulse" };
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify([dupA, dupB]), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(
      resolveThemeRow("@huefy/coral_pulse", {
        supabaseUrl: "https://supabase.example",
        supabaseAnonKey: "anon-key",
      }),
    ).rejects.toThrow(/Ambiguous/i);
  });

  it("splits @handle/name on the first slash only and scans full catalogs past 60 and 120 rows for ambiguity", async () => {
    const slashRow = { ...row, id: "theme-slash", handle: "artist", name: "봄/밤" };
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify([slashRow]), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(
      resolveThemeRow("@artist/봄/밤", {
        supabaseUrl: "https://supabase.example",
        supabaseAnonKey: "anon-key",
      }),
    ).resolves.toMatchObject({ id: "theme-slash", name: "봄/밤" });

    // Catalog of 65 rows with duplicates at #1 and #61 (caught within themes_by_handle limit 120)
    const sixtyFive = Array.from({ length: 65 }, (_, index) => ({
      ...row,
      id: `id-${index + 1}`,
      handle: "prolific",
      name: index === 0 || index === 60 ? "Shared Name" : `Unique ${index + 1}`,
    }));
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(sixtyFive), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(
      resolveThemeRow("@prolific/Shared Name", {
        supabaseUrl: "https://supabase.example",
        supabaseAnonKey: "anon-key",
      }),
    ).rejects.toThrow(/Ambiguous/i);

    // Catalog >= 120 rows: themes_by_handle hits 120-row cap, feed_ranked paginates and finds duplicate at #121
    const first120 = Array.from({ length: 120 }, (_, index) => ({
      ...row,
      id: `id-${index + 1}`,
      handle: "prolific",
      name: index === 0 ? "Dup Beyond Cap" : `Theme ${index + 1}`,
      created_at: `2026-01-01T00:00:${String(index % 60).padStart(2, "0")}Z`,
    }));
    const pageBeyond = [
      {
        ...row,
        id: "id-121",
        handle: "prolific",
        name: "Dup Beyond Cap",
        created_at: "2025-12-31T23:59:59Z",
      },
    ];
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockClear();
    fetchSpy
      .mockResolvedValueOnce(
        new Response(JSON.stringify(first120), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(pageBeyond), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );

    await expect(
      resolveThemeRow("@prolific/Dup Beyond Cap", {
        supabaseUrl: "https://supabase.example",
        supabaseAnonKey: "anon-key",
      }),
    ).rejects.toThrow(/Ambiguous/i);
    expect(String(fetchSpy.mock.calls[1]?.[0])).toBe(
      "https://supabase.example/rest/v1/rpc/feed_ranked",
    );
  });

  it("throws instead of silently returning row 1 when handle pagination does not exhaust the catalog", async () => {
    const first120 = Array.from({ length: 120 }, (_, index) => ({
      ...row,
      id: `cap-id-${index + 1}`,
      handle: "huge",
      name: index === 0 ? "Target Theme" : `Other ${index + 1}`,
      created_at: `2026-01-01T00:00:${String(index % 60).padStart(2, "0")}Z`,
    }));
    const fullPage1 = Array.from({ length: 60 }, (_, index) => ({
      ...row,
      id: `page1-id-${index + 1}`,
      handle: "huge",
      name: `Page1 ${index + 1}`,
      created_at: `2025-12-30T00:00:${String(index % 60).padStart(2, "0")}Z`,
    }));
    const fullPage2 = Array.from({ length: 60 }, (_, index) => ({
      ...row,
      id: `page2-id-${index + 1}`,
      handle: "huge",
      name: `Page2 ${index + 1}`,
      created_at: `2025-12-29T00:00:${String(index % 60).padStart(2, "0")}Z`,
    }));

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify(first120), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(fullPage1), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(fullPage2), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );

    await expect(
      resolveThemeRow("@huge/Target Theme", {
        supabaseUrl: "https://supabase.example",
        supabaseAnonKey: "anon-key",
        maxFeedPages: 2,
      }),
    ).rejects.toThrow(/Cannot verify uniqueness.*pass the theme ID/i);

    // Also throws if server returns a full page missing cursor created_at (cannot advance cursor)
    const missingCursorPage = Array.from({ length: 60 }, (_, index) => ({
      ...row,
      id: `nocursor-id-${index + 1}`,
      handle: "huge",
      name: `NoCursor ${index + 1}`,
    }));
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify(first120), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(missingCursorPage), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );

    await expect(
      resolveThemeRow("@huge/Target Theme", {
        supabaseUrl: "https://supabase.example",
        supabaseAnonKey: "anon-key",
        maxFeedPages: 5,
      }),
    ).rejects.toThrow(/Cannot verify uniqueness.*pass the theme ID/i);
  });
});

describe("huefy local export workspace", () => {
  it("reports an output-name directory collision before publishing, then retries cleanly", async () => {
    const fixture = await mkdtemp(path.join(tmpdir(), "huefy-output-folder-"));
    try {
      const out = path.join(fixture, "서울 작업 output");
      await mkdir(out);
      await writeFile(path.join(out, "first.conf"), "original\n");
      const collision = path.join(out, "second.conf");
      await mkdir(collision);
      await writeFile(path.join(collision, "existing.txt"), "keep me\n");
      const files = [
        { filename: "first.conf", content: "revised\n" },
        { filename: "second.conf", content: "new\n" },
      ];
      const renameFn = vi.fn(rename);

      await expect(emitFiles(files, out, { overwrite: true, renameFn })).rejects.toThrow(
        /Cannot overwrite a directory with an export file: .*second\.conf.*Choose another --out directory/,
      );
      expect(renameFn).not.toHaveBeenCalled();
      expect(await readFile(path.join(out, "first.conf"), "utf8")).toBe("original\n");
      expect(await readFile(path.join(collision, "existing.txt"), "utf8")).toBe("keep me\n");
      expect((await readdir(out)).sort()).toEqual(["first.conf", "second.conf"]);

      const savedFolder = path.join(fixture, "previous folder");
      await rename(collision, savedFolder);
      await emitFiles(files, out, { overwrite: true, renameFn });
      expect(await readFile(path.join(out, "first.conf"), "utf8")).toBe("revised\n");
      expect(await readFile(path.join(out, "second.conf"), "utf8")).toBe("new\n");
      expect(await readFile(path.join(savedFolder, "existing.txt"), "utf8")).toBe("keep me\n");
      expect((await readdir(out)).sort()).toEqual(["first.conf", "second.conf"]);
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  });
});

describe("huefy standalone VS Code theme conversion", () => {
  it("exports the edited palette from a Studio draft, never the unedited original", async () => {
    const folder = await mkdtemp(path.join(tmpdir(), "huefy-draft-"));
    try {
      const file = path.join(folder, "studio.json");
      const editingTheme = structuredClone(defaultTheme);
      editingTheme.name = "Edited";
      editingTheme.ui.background = "#214365";
      await writeFile(
        file,
        serializeStudioDraftExport({
          version: 1,
          sourceTheme: defaultTheme,
          editingTheme,
          updatedAt: 10,
        }),
      );
      await runCli(["export", file, "--format", "ghostty", "--out", folder]);
      expect(await readFile(path.join(folder, "edited-ghostty.conf"), "utf8")).toContain(
        "background = #214365",
      );
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("exports a portable VS Code JSONC palette with semantic precedence into ordinary target files", async () => {
    const fixture = await mkdtemp(path.join(tmpdir(), "huefy-cli-jsonc-"));
    try {
      const source = path.join(fixture, "작업 팔레트.jsonc");
      const out = path.join(fixture, "local output");
      const jsonc = `{
        // Converted from a single editor theme, not additional files.
        "name": "Mercury Editorial",
        "colors": {
          "editor.background": "#202a38",
          "editor.foreground": "#e4dfd9",
        },
        "tokenColors": [{"scope":["keyword"],"settings":{"foreground":"#ba7a55"}}],
        "semanticTokenColors": {"keyword":{"foreground":"#88d7be"}},
      }`;
      await writeFile(source, "\ufeff" + jsonc);
      await runCli(["export", source, "--format", "all", "--out", out]);
      const files = await readdir(out);
      expect(files).toHaveLength(12);
      expect(files).toContain("mercury-editorial.lua");
      expect(files).toContain("mercury-editorial-zed.json");
      expect(files).toContain("mercury-editorial-wezterm.toml");
      expect(files).toContain("mercury-editorial-warp.yaml");
      const vscode = JSON.parse(
        await readFile(path.join(out, "mercury-editorial-color-theme.json"), "utf8"),
      );
      expect(vscode).toMatchObject({
        name: "Mercury Editorial",
        colors: {
          "editor.background": "#202a38",
          "editor.foreground": "#e4dfd9",
        },
        semanticTokenColors: { keyword: { foreground: "#88d7be" } },
      });
      expect(await readFile(path.join(out, "mercury-editorial-ghostty.conf"), "utf8")).toContain(
        "background = #202a38",
      );
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it.each([
    ['{"name":"Partial","ui":{},"tokens":{}}', /Invalid Huefy theme/],
    ['{"version":2,"sourceTheme":{},"editingTheme":{}}', /Unsupported studio draft/],
    ['{"name":"No palette","colors":{}}', /Unsupported theme/],
    ['{"colors":{"sideBar.titleForeground":"#aabbcc"}}', /Unsupported theme/],
    ['{"colors":{"editor.background":"not a color"}}', /Unsupported theme/],
    [
      '{"tokenColors":[{"scope":"unmapped role","settings":{"foreground":"#dac5a8"}}]}',
      /Unsupported theme/,
    ],
    [
      '{"colors":{"editor.background":"#202a38"},"include":"base-colors.jsonc"}',
      /references companion files/,
    ],
    [
      '{"colors":{"editor.background":"#202a38"},"tokenColors":"token-colors.json"}',
      /references companion files/,
    ],
    ['{"name":"Broken",', /Invalid theme JSON or JSONC/],
  ])(
    "rejects unsupported standalone input without producing files (%s)",
    async (input, message) => {
      const fixture = await mkdtemp(path.join(tmpdir(), "huefy-cli-invalid-palette-"));
      try {
        const source = path.join(fixture, "input.jsonc");
        const out = path.join(fixture, "no output on error");
        await writeFile(source, input);
        await expect(runCli(["export", source, "--format", "all", "--out", out])).rejects.toThrow(
          message,
        );
        await expect(readdir(out)).rejects.toMatchObject({ code: "ENOENT" });
      } finally {
        await rm(fixture, { recursive: true, force: true });
      }
    },
  );
});
