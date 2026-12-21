import type { ReactNode, Ref } from "react";
import type { ComposerPalette } from "@/shared/domain/composerPalette";
import type { RecipeRole, ThemeRecipe } from "@/shared/domain/themeRecipe";
import type { MessageKey } from "@/shared/model/i18n";
import type { ThemeAppearance } from "@/shared/model/models";

type ColorComposerThemeItem = {
  key: string;
  label: string;
  swatches: string[];
  active: boolean;
  apply: () => void;
};

export type ColorComposerProps = {
  items: ColorComposerThemeItem[];
  paletteOverride: ComposerPalette;
  /** null targets the whole palette; it is not a role stored in the recipe. */
  activeRoleKey?: RecipeRole | null;
  originalPalette?: ComposerPalette;
  displayNameOverride?: string;
  portableSourceName?: string;
  subtitle?: string;
  variant?: "default" | "extension";
  hideAppearanceToggle?: boolean;
  customActionsSlot?: ReactNode;
  dockPinsSlot?: ReactNode;
  onSelectRole?: (role: RecipeRole | null) => void;
  onLockedRolesChange?: (lockedRoles: readonly RecipeRole[]) => void;
  onAppearanceChange?: (appearance: ThemeAppearance) => void;
  onPreviewPalette: (palette: ComposerPalette, source?: ThemeRecipe) => void;
  onCommitThemePreview: () => void;
  onPreviewActiveChange?: (active: boolean) => void;
  onPinCurrent?: () => void;
  pinDisabled?: boolean;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
  showShowcaseActions?: boolean;
  openFloatingControls?: boolean;
  showFloatingToggle?: boolean;
  floatingControlsOpen?: boolean;
  onCloseFloatingControls?: () => void;
  shortcutsEnabled?: boolean;
  copyRecipeRef?: Ref<() => Promise<boolean>>;
  /** Applies an external tool palette (e.g. WCAG fix or pair flip) while preserving the composer edit base. */
  applyExternalPaletteRef?: Ref<(palette: ComposerPalette) => void>;
  /** Opens the same publish flow as the dock button (used by the mobile sheet). */
  publishRef?: Ref<() => void>;
};
