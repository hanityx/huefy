import { validateTheme, validateStudioDraft } from "../extensions/vscode/src/protocol/studioDraft";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { clampRecipe, recipeToSlice, type ThemeRecipe } from "../src/shared/domain/themeRecipe";
import { fetchAndReadWithTimeout } from "../src/shared/infra/fetchAndReadWithTimeout";
import {
  hasConvertibleVsCodePalette,
  parseVsCodeJsonc,
  parseVsCodeThemeValue,
} from "../src/shared/infra/vscodeParser";
import { defaultTheme, type Theme } from "../src/shared/model/models";

export type SupabaseConfig = {
  supabaseUrl: string;
  supabaseAnonKey: string;
};

type ThemeRow = {
  id: string;
  handle: string;
  name: string;
  recipe: ThemeRecipe;
  install_count: number;
  like_count: number;
  created_at?: string | null;
};

const HANDLE_RPC_LIMIT = 120;
const FEED_PAGE_LIMIT = 60;
const MAX_FEED_PAGES = 100;

const normalizeExactUnicode = (value: string) =>
  value.normalize("NFKC").trim().toLocaleLowerCase("en-US");

const normalizeUnicodeSlug = (value: string) =>
  value
    .normalize("NFKC")
    .trim()
    .toLocaleLowerCase("en-US")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");

const normalizeAsciiSlug = (value: string) =>
  value
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const requireSupabaseConfig = ({ supabaseUrl, supabaseAnonKey }: SupabaseConfig) => {
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      "Huefy CLI requires HUEFY_SUPABASE_URL and HUEFY_SUPABASE_ANON_KEY (or VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY)",
    );
  }
};

const requestRpc = async <T>(
  functionName: string,
  body: Record<string, unknown>,
  options: SupabaseConfig,
): Promise<T> => {
  requireSupabaseConfig(options);
  return fetchAndReadWithTimeout(
    `${options.supabaseUrl}/rest/v1/rpc/${functionName}`,
    {
      method: "POST",
      headers: {
        apikey: options.supabaseAnonKey,
        Authorization: `Bearer ${options.supabaseAnonKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
    async (res) => {
      if (!res.ok) throw new Error(`Huefy ${functionName} request failed: ${res.status}`);
      return (await res.json()) as T;
    },
  );
};

export const resolveThemeRow = async (
  target: string,
  options: SupabaseConfig & {
    maxFeedPages?: number;
  },
): Promise<ThemeRow> => {
  if (target.startsWith("@")) {
    const handleTarget = target.slice(1);
    const slashIndex = handleTarget.indexOf("/");
    const handle = slashIndex === -1 ? handleTarget : handleTarget.slice(0, slashIndex);
    const rawName = slashIndex === -1 ? undefined : handleTarget.slice(slashIndex + 1);
    if (!handle || (slashIndex !== -1 && !rawName)) {
      throw new Error("Handle target must look like @handle or @handle/theme-name");
    }

    const initialRows = await requestRpc<ThemeRow[]>(
      "themes_by_handle",
      {
        profile_handle: handle,
        result_limit: HANDLE_RPC_LIMIT,
      },
      options,
    );

    const rowsById = new Map<string, ThemeRow>();
    for (const row of initialRows) {
      rowsById.set(row.id, row);
    }

    // themes_by_handle is SQL-capped at 120 rows. When checking uniqueness for a
    // named theme on a prolific handle (>= 120 themes), paginate through feed_ranked
    // ("recent") via keyset cursor until exhausted; never silently assume uniqueness
    // if pagination stops before exhausting the handle catalog.
    let catalogExhausted = initialRows.length < HANDLE_RPC_LIMIT;
    if (rawName && !catalogExhausted) {
      const maxPages = Math.max(1, options.maxFeedPages ?? MAX_FEED_PAGES);
      let cursorCreatedAt: string | null = null;
      let cursorId: string | null = null;

      for (let page = 0; page < maxPages; page += 1) {
        const feedRows: ThemeRow[] = await requestRpc<ThemeRow[]>(
          "feed_ranked",
          {
            feed_sort: "recent",
            result_limit: FEED_PAGE_LIMIT,
            cursor_created_at: cursorCreatedAt,
            cursor_id: cursorId,
            search_query: handle,
          },
          options,
        );

        if (feedRows.length === 0) {
          catalogExhausted = true;
          break;
        }
        for (const row of feedRows) {
          if (row.handle === handle && !rowsById.has(row.id)) {
            rowsById.set(row.id, row);
          }
        }
        if (feedRows.length < FEED_PAGE_LIMIT) {
          catalogExhausted = true;
          break;
        }

        const last = feedRows[feedRows.length - 1];
        if (!last?.created_at || !last.id) break;
        if (last.created_at === cursorCreatedAt && last.id === cursorId) break;
        cursorCreatedAt = last.created_at;
        cursorId = last.id;
      }
    }

    const rows = Array.from(rowsById.values());
    if (!rawName) {
      const match = rows[0];
      if (!match) throw new Error(`No Huefy theme found for ${target}`);
      return match;
    }

    const exactQuery = normalizeExactUnicode(rawName);
    const unicodeSlugQuery = normalizeUnicodeSlug(rawName);
    const asciiSlugQuery = normalizeAsciiSlug(rawName);

    let matches: ThemeRow[] = [];
    if (exactQuery) {
      matches = rows.filter((row) => normalizeExactUnicode(row.name) === exactQuery);
    }
    if (matches.length === 0 && unicodeSlugQuery) {
      matches = rows.filter((row) => normalizeUnicodeSlug(row.name) === unicodeSlugQuery);
    }
    if (matches.length === 0 && asciiSlugQuery) {
      matches = rows.filter((row) => normalizeAsciiSlug(row.name) === asciiSlugQuery);
    }

    if (matches.length > 1) {
      throw new Error(
        `Ambiguous Huefy theme name for ${target} (${matches.length} matches); pass the theme ID instead`,
      );
    }
    if (!catalogExhausted) {
      throw new Error(
        `Cannot verify uniqueness for ${target} because handle catalog pagination did not complete; pass the theme ID instead`,
      );
    }
    const match = matches[0];
    if (!match) throw new Error(`No Huefy theme found for ${target}`);
    return match;
  }

  const rows = await requestRpc<ThemeRow[]>("theme_detail", { theme: target }, options);
  const match = rows[0];
  if (!match) throw new Error(`No Huefy theme found for id ${target}`);
  return match;
};

export const themeFromRecipe = (row: Pick<ThemeRow, "id" | "name" | "recipe">): Theme => {
  const recipe = clampRecipe({ ...row.recipe, id: row.id, name: row.name || row.recipe.name });
  const slice = recipeToSlice(recipe);
  return {
    name: recipe.name ?? "Huefy Theme",
    ...slice,
    typography: { ...defaultTheme.typography },
    meta: defaultTheme.meta,
  };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isRecipeObject = (value: unknown): value is ThemeRecipe =>
  isRecord(value) &&
  value.schema === 1 &&
  typeof value.hue === "number" &&
  typeof value.seed === "number";

export const loadLocalTheme = async (source: string): Promise<Theme> => {
  if (source === "--default") {
    return defaultTheme;
  }
  const raw = await readFile(source, "utf8");
  let parsed: unknown;
  try {
    parsed = parseVsCodeJsonc(raw);
  } catch {
    throw new Error("Invalid theme JSON or JSONC in " + source);
  }

  if (isRecord(parsed) && "sourceTheme" in parsed && "editingTheme" in parsed) {
    const result = validateStudioDraft(parsed);
    if (!result.ok) throw new Error(result.error);
    return result.draft.editingTheme;
  }
  if (isRecord(parsed) && isRecord(parsed.ui) && isRecord(parsed.tokens)) {
    const theme = validateTheme({
      ...parsed,
      typography: parsed.typography ?? defaultTheme.typography,
      meta: parsed.meta ?? defaultTheme.meta,
    });
    if (!theme) throw new Error("Invalid Huefy theme in " + source);
    return theme;
  }
  if (isRecipeObject(parsed)) {
    return themeFromRecipe({
      id: parsed.id ?? "local-recipe",
      name: parsed.name || "Huefy Theme",
      recipe: parsed,
    });
  }
  if (isRecord(parsed) && isRecipeObject(parsed.recipe)) {
    return themeFromRecipe({
      id: typeof parsed.id === "string" ? parsed.id : "local-recipe",
      name: typeof parsed.name === "string" ? parsed.name : parsed.recipe.name || "Huefy Theme",
      recipe: parsed.recipe,
    });
  }
  if (isRecord(parsed)) {
    if (
      (typeof parsed.include === "string" && parsed.include.trim()) ||
      (typeof parsed.tokenColors === "string" && parsed.tokenColors.trim())
    ) {
      throw new Error(
        "The VS Code theme in " +
          source +
          " references companion files. Export or provide one self-contained theme JSON/JSONC.",
      );
    }
    if (hasConvertibleVsCodePalette(parsed)) {
      const fallbackName = path.basename(source).replace(/\.jsonc?$/i, "");
      return parseVsCodeThemeValue(parsed, {
        ...defaultTheme,
        name: fallbackName || defaultTheme.name,
      });
    }
  }
  throw new Error(
    "Unsupported theme or recipe JSON in " +
      source +
      ". Provide a Huefy theme/recipe or a standalone VS Code theme with editor or syntax colors.",
  );
};
