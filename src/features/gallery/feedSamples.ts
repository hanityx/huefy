import { hexToOklch } from "@/shared/domain/colorMath";
import { recipeToPalette, type ThemeRecipe } from "@/shared/domain/themeRecipe";
import {
  FEED_CATALOG_ITEMS,
  FEED_CATALOG_SIZE,
  findCatalogThemeById,
  findCatalogThemesByHandle,
  type FeedHueTag,
  type FeedSpecimenKey,
} from "@/shared/domain/feedCatalog";
import { normalizeFeedSearchQuery } from "@/features/gallery/feedSearch";

export {
  FEED_CATALOG_ITEMS,
  FEED_CATALOG_SIZE,
  findCatalogThemeById,
  findCatalogThemesByHandle,
  type FeedHueTag,
  type FeedSpecimenKey,
};

export type FeedItem = {
  id?: string;
  hueTag?: FeedHueTag;
  specimen?: FeedSpecimenKey;
  trendingRank?: number;
  popularRank?: number;
  recentRank?: number;
  recipe: ThemeRecipe;
  handle: string;
  likes: number;
  installs: number;
};

type SampleSort = "Trending" | "Recent" | "Popular";

export type SampleFilters = {
  mood?: "all" | "safe" | "bold";
  hueMin?: number | null;
  hueMax?: number | null;
  hueWrap?: boolean;
  monoOnly?: boolean;
  hueTag?: FeedHueTag | null;
  query?: string;
};

export const sortSampleItems = (items: FeedItem[], sort: SampleSort): FeedItem[] => {
  const list = [...items];
  if (sort === "Popular") {
    list.sort(
      (a, b) =>
        b.likes - a.likes ||
        (b.popularRank ?? 0) - (a.popularRank ?? 0) ||
        b.recipe.seed - a.recipe.seed,
    );
  } else if (sort === "Trending") {
    list.sort(
      (a, b) =>
        b.likes - a.likes ||
        (b.trendingRank ?? 0) - (a.trendingRank ?? 0) ||
        (b.recipe.seed % 900) - (a.recipe.seed % 900) ||
        b.recipe.seed - a.recipe.seed,
    );
  } else {
    list.sort((a, b) => (b.recentRank ?? 0) - (a.recentRank ?? 0) || b.recipe.seed - a.recipe.seed);
  }
  return list;
};

export const buildSampleFeedItems = (count = FEED_CATALOG_SIZE): FeedItem[] => {
  const safeCount = Math.max(0, Math.floor(count));
  if (safeCount <= FEED_CATALOG_ITEMS.length) {
    return FEED_CATALOG_ITEMS.slice(0, safeCount).map((item) => ({
      ...item,
      recipe: {
        ...item.recipe,
        overrides: item.recipe.overrides ? { ...item.recipe.overrides } : undefined,
      },
    }));
  }

  const base = FEED_CATALOG_ITEMS.map((item) => ({
    ...item,
    recipe: {
      ...item.recipe,
      overrides: item.recipe.overrides ? { ...item.recipe.overrides } : undefined,
    },
  }));
  const extra: FeedItem[] = [];
  for (let index = 0; index < safeCount - base.length; index += 1) {
    const template = FEED_CATALOG_ITEMS[index % FEED_CATALOG_ITEMS.length];
    const edition = Math.floor(index / FEED_CATALOG_ITEMS.length) + 2;
    const seed = (template.recipe.seed ^ (0x9e3779b1 + index * 0x45d9f3b)) >>> 0 || 1;
    extra.push({
      ...template,
      id: `${template.id}-v${edition}`,
      trendingRank: -1 - index,
      popularRank: -1 - index,
      recentRank: -1 - index,
      recipe: {
        ...template.recipe,
        name: `${template.recipe.name} ${edition}`,
        seed,
        overrides: template.recipe.overrides ? { ...template.recipe.overrides } : undefined,
      },
      likes: 0,
      installs: 0,
    });
  }
  return [...base, ...extra];
};

export const SAMPLE = buildSampleFeedItems();

const MONO_CORE_SYNTAX_ROLES = [
  "keyword",
  "function",
  "string",
  "number",
  "comment",
  "type",
  "variable",
  "operator",
  "property",
] as const;

export const isMonoFeedItem = (item: FeedItem): boolean => {
  if (item.hueTag) return item.hueTag === "mono";
  const palette = recipeToPalette(item.recipe);
  const coreLowChroma = MONO_CORE_SYNTAX_ROLES.every(
    (role) => hexToOklch(palette[role]).c <= 0.065,
  );
  if (!coreLowChroma) return false;
  return hexToOklch(palette.error).c <= 0.11;
};

export const matchesFilters = (item: FeedItem, filters: SampleFilters): boolean => {
  const mood = filters.mood ?? "all";
  if (mood !== "all" && item.recipe.mood !== mood) return false;

  if (filters.hueTag) {
    if (item.hueTag !== filters.hueTag) return false;
  } else if (filters.monoOnly) {
    if (!isMonoFeedItem(item)) return false;
  } else {
    const hasHueMin = filters.hueMin !== null && filters.hueMin !== undefined;
    const hasHueMax = filters.hueMax !== null && filters.hueMax !== undefined;
    if ((hasHueMin || hasHueMax) && isMonoFeedItem(item)) {
      return false;
    }
    if (hasHueMin && hasHueMax && filters.hueWrap && filters.hueMin! > filters.hueMax!) {
      if (item.recipe.hue < filters.hueMin! && item.recipe.hue > filters.hueMax!) {
        return false;
      }
    } else {
      if (hasHueMin && item.recipe.hue < filters.hueMin!) return false;
      if (hasHueMax && item.recipe.hue > filters.hueMax!) return false;
    }
  }

  const query = normalizeFeedSearchQuery(filters.query).toLowerCase();
  if (query) {
    const haystack = [
      item.recipe.name ?? "",
      item.handle,
      item.id ?? "",
      item.hueTag ?? "",
      item.recipe.appearance ?? "",
      item.specimen ?? "",
    ]
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(query)) return false;
  }

  return true;
};
