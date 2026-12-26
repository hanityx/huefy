export type SurfaceAppearance = "dark" | "light";

export type SurfaceUiPalette = {
  background: string;
  foreground: string;
  selection: string;
  activeLine: string;
};

/**
 * Default editor surface colors for dark and light appearances.
 */
export const SURFACE_DEFAULTS: Readonly<Record<SurfaceAppearance, Readonly<SurfaceUiPalette>>> =
  Object.freeze({
    dark: Object.freeze({
      background: "#121418",
      foreground: "#dde1e7",
      selection: "#262a31",
      activeLine: "#181b20",
    }),
    light: Object.freeze({
      background: "#ffffff",
      foreground: "#14171c",
      selection: "#dde5f2",
      activeLine: "#f5f7fa",
    }),
  });

export const getSurfaceDefaults = (appearance: SurfaceAppearance): SurfaceUiPalette => ({
  ...SURFACE_DEFAULTS[appearance],
});
