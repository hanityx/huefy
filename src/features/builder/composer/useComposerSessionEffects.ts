import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { ComposerPalette } from "@/shared/domain/composerPalette";
import { encodeRecipeParam, type RecipeRole, type ThemeRecipe } from "@/shared/domain/themeRecipe";
import { normalizePortableRgb } from "@/shared/infra/portableVsCodeTheme";
import type { MessageKey } from "@/shared/model/i18n";
import { resolveChipActivation } from "@/features/builder/composer/colorComposerChips";
import { roleOrbPoint } from "@/features/builder/composer/colorComposerLogic";
import { copyTextToClipboard } from "@/features/builder/composer/colorComposerShortcuts";
import type { ColorComposerProps } from "@/features/builder/composer/ColorComposer.types";
import type { useComposerPalette } from "@/features/builder/composer/useComposerPalette";
import type { ComposerRoleState } from "./composerDerivedState";

export function useMountedRef() {
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  return mountedRef;
}

export function useTransientToast(initialText: string | null) {
  const [toast, setToast] = useState<{ text: string } | null>(() =>
    initialText ? { text: initialText } : null,
  );
  const flashToast = useCallback((text: string) => setToast({ text }), []);
  const clearToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  return { toast, flashToast, clearToast };
}

export function useWcagMilestonePulse(wcagLevel: string) {
  const [pulse, setPulse] = useState({ level: wcagLevel, active: false });
  if (pulse.level !== wcagLevel) setPulse({ level: wcagLevel, active: true });

  useEffect(() => {
    if (!pulse.active) return;
    const timer = window.setTimeout(() => setPulse({ ...pulse, active: false }), 280);
    return () => window.clearTimeout(timer);
  }, [pulse]);

  return pulse.active;
}

export function createComposerEditHandlers({
  role,
  lockedColors,
  selectedRole,
  discardTarget,
  onSelectRole,
  changeLock,
  previewRoleColor,
  resetSuggestions,
  onCommitThemePreview,
  setHexDraft,
  flashToast,
  t,
}: {
  role: Pick<
    ComposerRoleState,
    "colorChips" | "activeRoleKey" | "activeRoleHex" | "activeRoleLocked"
  >;
  lockedColors: Partial<Record<RecipeRole, string>>;
  selectedRole: RecipeRole | null;
  discardTarget?: ColorComposerProps["discardTarget"];
  onSelectRole?: (role: RecipeRole | null) => void;
  changeLock: (role: RecipeRole) => void;
  previewRoleColor: (role: RecipeRole, hex: string) => void;
  resetSuggestions: (palette: ComposerPalette) => void;
  onCommitThemePreview: () => void;
  setHexDraft: (value: string | null) => void;
  flashToast: (text: string) => void;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
}) {
  const toggleLock = (targetRole: RecipeRole) => {
    const wasLocked = Boolean(lockedColors[targetRole]);
    changeLock(targetRole);
    const roleLabel = role.colorChips.find((chip) => chip.key === targetRole)?.label ?? targetRole;
    flashToast(
      wasLocked
        ? t("composer.unlockToast", { role: roleLabel })
        : t("composer.lockToast", { role: roleLabel }),
    );
  };

  /** Shared by click, Enter and Space so pointer and keyboard always agree. */
  const activateChip = (targetRole: RecipeRole, forceToggleLock: boolean) => {
    const activation = resolveChipActivation(
      { selectable: Boolean(onSelectRole), isActive: targetRole === selectedRole },
      forceToggleLock,
    );
    if (activation === "select" && onSelectRole) return onSelectRole(targetRole);
    toggleLock(targetRole);
  };

  const commitActiveHex = (input: HTMLInputElement) => {
    const hex = normalizePortableRgb(input.value);
    setHexDraft(null);
    if (!hex) return flashToast(t("studio.portable.invalid"));
    if (role.activeRoleLocked || hex === role.activeRoleHex.toLowerCase()) return;
    previewRoleColor(role.activeRoleKey, hex);
    onCommitThemePreview();
  };

  const handleDiscard = () => {
    if (!discardTarget) return;
    discardTarget.restore();
    resetSuggestions(discardTarget.palette);
    flashToast(t("composer.resetToast", { label: discardTarget.name || t("composer.base") }));
  };

  return { toggleLock, activateChip, commitActiveHex, handleDiscard };
}

type UseComposerSessionEffectsOptions = {
  props: Pick<
    ColorComposerProps,
    | "variant"
    | "floatingControlsOpen"
    | "onCloseFloatingControls"
    | "onAppearanceChange"
    | "publish"
    | "publishRef"
    | "copyRecipeRef"
    | "applyExternalPaletteRef"
    | "t"
  >;
  paletteState: Pick<
    ReturnType<typeof useComposerPalette>,
    "appearance" | "lockedColors" | "remixSource" | "remixReady" | "applyToolPalette"
  >;
  currentRecipe: ThemeRecipe;
  buildRecipeForPoint: (point: { hue: number; radius: number }) => ThemeRecipe;
  composerDisplayName: string;
  activePalette: ComposerPalette;
  isDragging: boolean;
  previewActiveRef: RefObject<boolean>;
  mountedRef: RefObject<boolean>;
  onExpand: () => void;
  flashToast: (text: string) => void;
  clearToast: () => void;
};

export function useComposerSessionEffects({
  props: {
    variant = "default",
    floatingControlsOpen = false,
    onCloseFloatingControls,
    onAppearanceChange,
    publish,
    publishRef,
    copyRecipeRef,
    applyExternalPaletteRef,
    t,
  },
  paletteState: { appearance, lockedColors, remixSource, remixReady, applyToolPalette },
  currentRecipe,
  buildRecipeForPoint,
  composerDisplayName,
  activePalette,
  isDragging,
  previewActiveRef,
  mountedRef,
  onExpand,
  flashToast,
  clearToast,
}: UseComposerSessionEffectsOptions) {
  useEffect(() => {
    onAppearanceChange?.(appearance);
  }, [appearance, onAppearanceChange]);

  const locks = Object.keys(lockedColors).join(",");
  // Changing focus is not a new gallery color. Both dock and mobile use Keyword.
  const openPublish = () =>
    publish?.open(buildRecipeForPoint(roleOrbPoint(activePalette.keyword, null)));
  useImperativeHandle(publishRef, () => openPublish);

  // A reload of this history entry must not replay the incoming palette over later
  // edits. Keep the draft local to the entry; opening the original link starts fresh.
  useEffect(() => {
    // A chunk recovery can reload between the preview request and the parent's
    // next render. Never save the previous palette under the incoming link.
    if (!remixSource || !remixReady || isDragging || previewActiveRef.current) return;
    if (new URLSearchParams(window.location.search).get("recipe") !== remixSource) return;
    const recipe = encodeRecipeParam(currentRecipe);
    const state = window.history?.state;
    const saved = state?.huefyRemix;
    if (saved?.source === remixSource && saved.recipe === recipe && saved.locks === locks) return;
    try {
      window.history.replaceState(
        { ...state, huefyRemix: { source: remixSource, recipe, locks } },
        "",
      );
    } catch {
      // Restricted history storage must not prevent editing or sharing.
    }
  }, [currentRecipe, isDragging, locks, previewActiveRef, remixReady, remixSource]);

  const copyRecipe = async () => {
    const url = new URL(window.location.pathname, window.location.origin);
    if (new URLSearchParams(window.location.search).get("v") === "studio") {
      url.searchParams.set("v", "studio");
    }
    url.searchParams.set("recipe", encodeRecipeParam(currentRecipe));
    if (locks) url.searchParams.set("locks", locks);
    return copyTextToClipboard(url.toString(), {
      preferVsCodeBridge: variant === "extension",
    }).catch(() => false);
  };

  const shareRecipe = async () => {
    const copied = await copyRecipe();
    if (mountedRef.current) {
      flashToast(copied ? t("composer.recipeLinkCopied") : t("composer.copyFailed"));
    }
  };

  // The mobile action reports its own result in the button, outside the dock.
  useImperativeHandle(copyRecipeRef, () => () => {
    clearToast();
    return copyRecipe();
  });
  useImperativeHandle(applyExternalPaletteRef, () => applyToolPalette);

  const copyPalette = () => {
    const json = JSON.stringify({ name: composerDisplayName, palette: activePalette }, null, 2);
    void copyTextToClipboard(json, {
      preferVsCodeBridge: variant === "extension",
    }).then((copied) => {
      if (!mountedRef.current) return;
      flashToast(copied ? t("composer.paletteJsonCopied") : t("composer.copyFailed"));
    });
  };

  const openFullControls = () => {
    if (typeof window === "undefined") return;
    if (floatingControlsOpen) {
      onCloseFloatingControls?.();
      return;
    }
    const openComposerEvent = new CustomEvent("huefy:open-dock", {
      detail: "composer",
      cancelable: true,
    });
    if (!window.dispatchEvent(openComposerEvent)) return;

    window.dispatchEvent(new CustomEvent("huefy:open-dock", { detail: "adjust" }));
    onExpand();
  };

  return { openPublish, shareRecipe, copyPalette, openFullControls };
}
