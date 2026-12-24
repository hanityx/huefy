import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { findMinimalContrastHex } from "@/shared/domain/colorEngine";
import type { ComposerPalette } from "@/shared/domain/composerPalette";
import { DEFAULT_RECIPE, type RecipeRole } from "@/shared/domain/themeRecipe";
import { tokenKeys, type ThemeAppearance } from "@/shared/model/models";
import type { ColorComposerProps } from "./ColorComposer.types";
import type { PolarPoint } from "./colorComposerGeometry";
import { restoreComposerRemix } from "./colorComposerRecipe";
import {
  DECK_HUE_FAN,
  SEED_STRIDE,
  generateComposerPalette,
  hexToOrbPoint,
  inferAppearanceFromPalette,
  moodFromRadius,
  palettesEqual,
} from "./colorComposerLogic";

type PaletteProps = Pick<
  ColorComposerProps,
  | "paletteOverride"
  | "sourceAppearance"
  | "onPreviewPalette"
  | "onCommitThemePreview"
  | "onLockedRolesChange"
  | "variant"
> & { activeRoleKey: RecipeRole };

type Candidate = { seed: number; hue: number; palette: ComposerPalette };

// Generation checks contrast against its own canvas. A locked canvas replaces
// it, so fit generated text there before overlaying explicit picks and locks.
function fitGeneratedText(palette: ComposerPalette, background?: string): ComposerPalette {
  if (!background || background === palette.background) return palette;
  const fitted = { ...palette, background };
  fitted.foreground = findMinimalContrastHex(palette.foreground, background, 4.5);
  for (const key of tokenKeys) {
    fitted[key] = findMinimalContrastHex(palette[key], background, key === "comment" ? 3.2 : 4.5);
  }
  return fitted;
}

const paletteOrbit = (palette: ComposerPalette, role: RecipeRole): PolarPoint => {
  const { hue, radius } = hexToOrbPoint(palette[role] ?? palette.keyword);
  return { angle: hue, radius };
};

const resolveLockedColors = (
  roles: readonly RecipeRole[],
  palette: ComposerPalette,
): Partial<ComposerPalette> => {
  const resolved: Partial<ComposerPalette> = {};
  for (const role of roles) {
    resolved[role] = palette[role];
  }
  return resolved;
};

function buildRawDeck(
  { angle, radius }: PolarPoint,
  baseSeed: number,
  appearance: ThemeAppearance,
): Candidate[] {
  const mood = moodFromRadius(radius);
  const alternate = mood === "bold" ? "safe" : "bold";
  return DECK_HUE_FAN.map((offset, index) => {
    const seed = (baseSeed + index * SEED_STRIDE) >>> 0;
    const hue = (((angle + offset) % 360) + 360) % 360;
    return {
      seed,
      hue,
      palette: generateComposerPalette(hue, index % 2 ? alternate : mood, seed, appearance),
    };
  });
}

// The host owns the visible colors. Only regenerate suggestions on an external
// edit, release or explicit command; a drag must not generate six extra themes.
export function useComposerPalette({
  activeRoleKey,
  paletteOverride,
  sourceAppearance,
  onPreviewPalette,
  onCommitThemePreview,
  onLockedRolesChange,
  variant,
}: PaletteProps) {
  const [remix] = useState(() =>
    variant === "extension" || typeof window === "undefined"
      ? null
      : restoreComposerRemix(window.location.search, window.history?.state?.huefyRemix),
  );
  const [seed, setSeed] = useState(remix?.recipe.seed ?? DEFAULT_RECIPE.seed);
  const [parentId, setParentId] = useState(remix?.recipe.id ?? remix?.recipe.parentId ?? null);
  // Store only which roles are locked; resolve locked hex values dynamically from
  // the live visible palette so source switches, undo, Fine-tune, or draft resets
  // never leave stale lock colors behind.
  const [lockedRoleList, setLockedRoleList] = useState<RecipeRole[]>(() =>
    remix?.locks ? (Object.keys(remix.locks) as RecipeRole[]) : [],
  );
  const [appearance, setAppearance] = useState<ThemeAppearance>(() =>
    remix
      ? (remix.recipe.appearance ?? inferAppearanceFromPalette(remix.palette))
      : (sourceAppearance ?? inferAppearanceFromPalette(paletteOverride)),
  );
  const [rawDeck, setRawDeck] = useState(() =>
    buildRawDeck(paletteOrbit(remix?.palette ?? paletteOverride, activeRoleKey), seed, appearance),
  );

  const [lastInput, setLastInput] = useState({ palette: paletteOverride, sourceAppearance });
  const [lastPreview, setLastPreview] = useState(remix?.palette ?? paletteOverride);

  const lockedColors = resolveLockedColors(lockedRoleList, paletteOverride);
  const lockedBackground = lockedRoleList.includes("background")
    ? paletteOverride.background
    : undefined;
  const changed = !palettesEqual(lastInput.palette, paletteOverride);
  const modeChanged = sourceAppearance !== lastInput.sourceAppearance;
  if (changed || modeChanged) setLastInput({ palette: paletteOverride, sourceAppearance });
  const external = changed && !palettesEqual(lastPreview, paletteOverride);
  if (external || lockedBackground || modeChanged) {
    const next = sourceAppearance ?? inferAppearanceFromPalette(paletteOverride);
    if (external || next !== appearance) {
      setAppearance(next);
      setLastPreview(paletteOverride);
      setRawDeck(buildRawDeck(paletteOrbit(paletteOverride, activeRoleKey), seed, next));
    }
  }

  const fittedDeck = useMemo(
    () =>
      lockedBackground
        ? rawDeck.map((item) => ({
            ...item,
            palette: fitGeneratedText(item.palette, lockedBackground),
          }))
        : rawDeck,
    [rawDeck, lockedBackground],
  );
  const deck = fittedDeck.map((candidate) => ({
    ...candidate,
    palette: { ...candidate.palette, ...lockedColors },
  }));

  useLayoutEffect(() => {
    onLockedRolesChange?.(lockedRoleList);
  }, [lockedRoleList, onLockedRolesChange]);

  // Apply the exact shared colors once, before the first interactive frame.
  // Never re-generate a saved palette from its seed, or replay over later edits.
  const applied = useRef(false);
  const [remixReady, setRemixReady] = useState(false);
  useLayoutEffect(() => {
    if (!remix || applied.current) return;
    applied.current = true;
    // A restored history entry may be an Undo back to a draft with legacy locks.
    // Reapplying it over an identical palette would clear them and add a false Undo.
    if (!remix.resumed || !palettesEqual(paletteOverride, remix.palette)) {
      onPreviewPalette(remix.palette, remix.sourceRecipe);
      onCommitThemePreview();
    }
    setRemixReady(true);
  }, [onCommitThemePreview, onPreviewPalette, paletteOverride, remix]);

  const toggleLock = (role: RecipeRole) => {
    setLockedRoleList((current) =>
      current.includes(role) ? current.filter((item) => item !== role) : [...current, role],
    );
  };

  const preview = (palette: ComposerPalette) => {
    const next = { ...palette, ...lockedColors };
    setLastPreview(next);
    onPreviewPalette(next);
  };

  const previewHarmony = (role: RecipeRole, hex: string, orbit: PolarPoint) => {
    // Follow a hand-edited background when returning to All, without switching
    // the whole Studio between dark and light during a single-role drag.
    const nextAppearance = sourceAppearance ?? inferAppearanceFromPalette(paletteOverride);
    if (nextAppearance !== appearance) setAppearance(nextAppearance);
    const colors = generateComposerPalette(
      orbit.angle,
      moodFromRadius(orbit.radius),
      seed,
      nextAppearance,
      "harmonized",
    );
    // The generator varies hue and contrast. Keep the picked color itself exact.
    preview({ ...fitGeneratedText(colors, lockedBackground), [role]: hex });
  };

  const refreshDeck = (orbit: PolarPoint) => setRawDeck(buildRawDeck(orbit, seed, appearance));

  /** One role changes; every other visible color stays exactly as shown. */
  const previewRoleColor = (role: RecipeRole, hex: string) => {
    if (lockedColors[role]) return;
    preview({ ...paletteOverride, [role]: hex });
  };

  const selectCandidate = (item: Candidate) => {
    setSeed(item.seed);
    preview(item.palette);
    onCommitThemePreview();
  };

  const shuffle = (orbit: PolarPoint) => {
    const nextSeed = Math.floor(Math.random() * 0xffffffff) >>> 0;
    setParentId(null);
    setSeed(nextSeed);
    // Card 1 is exactly the new preview. Generate it only once.
    const options = buildRawDeck(orbit, nextSeed, appearance);
    setRawDeck(options);
    preview(fitGeneratedText(options[0].palette, lockedBackground));
    onCommitThemePreview();
  };

  const changeAppearance = (orbit: PolarPoint, next: ThemeAppearance) => {
    setAppearance(next);
    const options = buildRawDeck(orbit, seed, next);
    setRawDeck(options);
    preview(options[0].palette);
    onCommitThemePreview();
  };

  /** Tools use the same locks as the wheel and suggestions. */
  const applyToolPalette = (palette: ComposerPalette) => {
    const next = { ...palette, ...lockedColors };
    const nextAppearance = inferAppearanceFromPalette(next);
    setAppearance(nextAppearance);
    setLastPreview(next);
    setRawDeck(buildRawDeck(paletteOrbit(next, activeRoleKey), seed, nextAppearance));
    onPreviewPalette(next);
    onCommitThemePreview();
  };

  // The host restores colors and history. A resumed Remix's current recipe
  // may already contain edits, so use the incoming recipe for suggestions.
  const resetSuggestions = (palette: ComposerPalette) => {
    const source = remix?.sourceRecipe;
    const nextSeed = source?.seed ?? DEFAULT_RECIPE.seed;
    const nextAppearance = source?.appearance ?? inferAppearanceFromPalette(palette);
    setSeed(nextSeed);
    setParentId(source?.id ?? source?.parentId ?? null);
    setAppearance(nextAppearance);
    setLastPreview(palette);
    setRawDeck(buildRawDeck(paletteOrbit(palette, activeRoleKey), nextSeed, nextAppearance));
  };

  return {
    seed,
    parentId,
    appearance,
    lockedColors,
    lockedRoles: lockedRoleList,
    deck,
    remixSource: remix?.source,
    remixReady,
    toggleLock,
    previewHarmony,
    previewRoleColor,
    refreshDeck,
    selectCandidate,
    shuffle,
    changeAppearance,
    applyToolPalette,
    resetSuggestions,
  };
}
