import type { ReactNode } from "react";
import type { ComposerPalette } from "@/shared/domain/composerPalette";
import type { ColorBlindMode } from "@/shared/domain/colorEngine";
import type { ThemeRecipe } from "@/shared/domain/themeRecipe";
import type { PortableSourceRoleState } from "@/shared/infra/portableVsCodeTheme";
import type { MessageKey, MessageParams } from "@/shared/model/i18n";
import type {
  PortableSourceEdits,
  PortableSourceRole,
  Theme,
  ThemeAppearance,
  ThemeRole,
  TokenKey,
} from "@/shared/model/models";
import type { PreviewPresetId } from "@/shared/model/preview";

export type PortableSourceEditor = {
  active: boolean;
  sourceName: string | null;
  editable: Record<PortableSourceRole, PortableSourceRoleState> | null;
  diverged: boolean;
  resumeUnavailable: boolean;
  baselineUnavailable: boolean;
  storageIssue: boolean;
  edits: PortableSourceEdits;
  importOriginal: (document: Record<string, unknown>, label: string, id: string) => boolean;
  editOriginal: (role: PortableSourceRole, raw: string) => boolean;
  downloadOriginal: () => boolean;
};

// Each group is what its owner hook in src/app returns. Hand a group only to the
// part that uses it instead of unpacking it in BuilderPanel.
export type BuilderPanelProps = {
  t: (key: MessageKey, params?: MessageParams) => string;
  theme: Theme;
  /** The unedited source: what Original shows and Reset returns to. */
  reference: {
    theme: Theme;
    discardPalette: () => void;
    loadReferenceJson: (raw: string) => void;
  };
  history: { canUndo: boolean; undo: () => void };
  pins: {
    items: Theme[];
    pinCurrent: () => void;
    applyPin: (index: number) => void;
    removePin: (index: number) => void;
  };
  mutations: {
    setUiColor: (key: keyof Theme["ui"], color: string) => void;
    setTokenColor: (key: TokenKey, color: string) => void;
    setLockedRoles: (roles: readonly ThemeRole[]) => void;
    applyPopularTheme: (raw: string, label: string) => void;
  };
  /** Colors shown during a drag; the commit makes them one undo step. */
  previewSession: {
    previewPalette: (
      palette: ComposerPalette,
      source?: ThemeRecipe,
      lockedRoles?: readonly ThemeRole[],
    ) => void;
    commitThemePreview: () => void;
  };
  samples: {
    previewPresetId: PreviewPresetId;
    switchPreviewPreset: (id: PreviewPresetId) => void;
    resetPreviewText: () => void;
    /** Saved with the sample; choosing a token saves both again. */
    setActiveTokenKey: (key: TokenKey) => void;
  };
  portableSource: PortableSourceEditor;
  comparingOriginal: boolean;
  colorBlindMode: ColorBlindMode;
  onSetColorBlindMode: (mode: ColorBlindMode) => void;
  onAppearanceChange: (appearance: ThemeAppearance) => void;
  onPreviewActiveChange: (active: boolean) => void;
  onExportThemeJson: () => void;
  preview: ReactNode;
  exportSlot: ReactNode;
};
