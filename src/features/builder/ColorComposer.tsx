import { Button, SelectField, SliderField, TextField } from "@/shared/ui";
import { normalizePortableRgb } from "@/shared/infra/portableVsCodeTheme";
import { createPortal } from "react-dom";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { encodeRecipeParam, type RecipeRole, type ThemeRecipe } from "@/shared/domain/themeRecipe";
import {
  PublishApiError,
  publishTheme,
  publishThemeAnon,
  supabaseConfigured,
} from "@/shared/infra/supabaseFeed";
import { probeAnonDeleteTokenStorage } from "@/shared/infra/anonDeleteTokens";
import { isGithubAuthEnabled } from "@/shared/infra/supabaseConfig";
import { buildThemeHref, PRODUCT_ROUTE_CHANGE_EVENT } from "@/product/productRoute";
import {
  buildPublishNoticeHistoryState,
  publishNoticeMessage,
  resolvePublishNotice,
} from "@/product/publishNotice";
import { buildVsCodeApplyDeeplink } from "@/shared/infra/vscodeDeeplink";
import { tokenKeys, type ThemeAppearance } from "@/shared/model/models";
import {
  consumeVerifiedAuthCallback,
  isSignedIn,
  signInWithGitHub,
} from "@/shared/infra/supabaseAuth";
import { ColorComposerActions } from "@/features/builder/ColorComposerActions";
import {
  chipActionKey,
  chipAriaState,
  isChipActivationKey,
  isForceToggleLock,
  resolveChipActivation,
} from "@/features/builder/colorComposerChips";
import { HueOrb } from "@/features/builder/HueOrb";
import type { ColorComposerProps } from "@/features/builder/ColorComposer.types";
import {
  savePendingPublishRecipe,
  takePendingPublishRecipe,
} from "@/features/builder/ColorComposerPublishIntent";
import { useComposerPalette } from "./useComposerPalette";
import { buildComposerRecipe } from "@/features/builder/colorComposerRecipe";
import { composerClass, composerClasses } from "@/features/builder/colorComposerStyles";
import type { WheelPoint } from "./colorComposerGeometry";
import { getComposerDisplayName } from "@/features/builder/colorComposerDisplayName";
import {
  stepRoleWheel,
  getCandidateDisplayName,
  getColorChips,
  getQuickSwatches,
  getWcagMilestone,
  roleOrbPoint,
  resolveRoleWheelEdit,
  wcagContrast,
  type RoleWheelEdit,
  type RoleWheelStep,
} from "@/features/builder/colorComposerLogic";
import {
  copyTextToClipboard,
  useColorComposerShortcuts,
} from "@/features/builder/colorComposerShortcuts";

const ANON_HANDLE_STORAGE_KEY = "huefy:anon-handle:v1";

const sanitizeEnglishTitleInput = (raw: string): string =>
  raw.replace(/[^A-Za-z0-9 .+-]/g, "").slice(0, 32);

const sanitizeEnglishHandleInput = (raw: string): string =>
  raw
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "")
    .slice(0, 24);

const loadSavedAnonHandle = (): string => {
  if (typeof window === "undefined") return "";
  try {
    return sanitizeEnglishHandleInput(window.localStorage.getItem(ANON_HANDLE_STORAGE_KEY) ?? "");
  } catch {
    return "";
  }
};

const saveAnonHandle = (handle: string): void => {
  if (typeof window === "undefined") return;
  try {
    if (!handle) {
      window.localStorage.removeItem(ANON_HANDLE_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(ANON_HANDLE_STORAGE_KEY, handle);
  } catch {
    /* ignore */
  }
};

export function ColorComposer({
  items,
  paletteOverride,
  activeRoleKey: selectedRole = "keyword",
  originalPalette,
  discardTarget,
  displayNameOverride,
  portableSourceName,
  subtitle,
  variant = "default",
  customActionsSlot,
  dockPinsSlot,
  onSelectRole,
  onLockedRolesChange,
  onAppearanceChange,
  onPreviewPalette,
  onCommitThemePreview,
  onPreviewActiveChange,
  onPinCurrent,
  pinDisabled = false,
  t,
  showShowcaseActions = true,
  openFloatingControls = false,
  floatingControlsOpen = false,
  onCloseFloatingControls,
  shortcutsEnabled = true,
  copyRecipeRef,
  applyExternalPaletteRef,
  publishRef,
}: ColorComposerProps) {
  const {
    seed,
    parentId,
    appearance,
    lockedColors,
    deck,
    remixSource,
    remixReady,
    toggleLock: changeLock,
    previewHarmony,
    previewRoleColor,
    refreshDeck,
    selectCandidate,
    shuffle,
    changeAppearance,
    applyToolPalette,
    resetSuggestions,
  } = useComposerPalette({
    activeRoleKey: selectedRole ?? "keyword",
    paletteOverride,
    onPreviewPalette,
    onCommitThemePreview,
    onLockedRolesChange,
    variant,
  });

  const [isDragging, setIsDragging] = useState(false);
  const [toast, setToast] = useState(() =>
    remixSource ? { text: t("composer.recipeLoaded") } : null,
  );
  const flashToast = useCallback((text: string) => setToast({ text }), []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const composerRootRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);
  const copySeqRef = useRef(0);
  const [copiedHex, setCopiedHex] = useState<{ value: string } | null>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!copiedHex) return;
    // Only this success may clear itself, even if another request has begun.
    const timer = window.setTimeout(() => {
      setCopiedHex((current) => (current === copiedHex ? null : current));
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [copiedHex]);

  const [isExpanded, setIsExpanded] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage?.getItem("huefy.composer.expanded") === "1";
    } catch {
      return false;
    }
  });
  const [validationIntentSubmitted, setValidationIntentSubmitted] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem("huefy.composer.expanded", isExpanded ? "1" : "0");
    } catch {
      // Ignore storage errors inside restricted webviews
    }
  }, [isExpanded]);

  const wheelDrag = useRef<{
    role: RecipeRole;
    selection: RecipeRole | null;
    hex: string;
    edit: RoleWheelEdit | null;
    changed: boolean;
  } | null>(null);
  const lightnessAnchor = useRef<RoleWheelEdit | null>(null);
  const rangeChangedRef = useRef(false);
  const previewActiveRef = useRef(false);

  const setLivePreviewActive = useCallback(
    (active: boolean) => {
      if (previewActiveRef.current === active) return;
      previewActiveRef.current = active;
      onPreviewActiveChange?.(active);
    },
    [onPreviewActiveChange],
  );

  useEffect(() => {
    onAppearanceChange?.(appearance);
  }, [appearance, onAppearanceChange]);

  useEffect(
    () => () => {
      if (previewActiveRef.current) {
        previewActiveRef.current = false;
        onPreviewActiveChange?.(false);
      }
    },
    [onPreviewActiveChange],
  );

  const toggleLock = (role: RecipeRole) => {
    const wasLocked = Boolean(lockedColors[role]);
    changeLock(role);
    const roleLabel = colorChips.find((chip) => chip.key === role)?.label ?? role;
    flashToast(
      wasLocked
        ? t("composer.unlockToast", { role: roleLabel })
        : t("composer.lockToast", { role: roleLabel }),
    );
  };

  /** Shared by click, Enter and Space so pointer and keyboard always agree. */
  const activateChip = (role: RecipeRole, forceToggleLock: boolean) => {
    const activation = resolveChipActivation(
      { selectable: Boolean(onSelectRole), isActive: role === selectedRole },
      forceToggleLock,
    );
    if (activation === "select" && onSelectRole) {
      onSelectRole(role);
      return;
    }
    toggleLock(role);
  };

  const activePalette = paletteOverride;
  const colorChips = getColorChips(activePalette, t);
  // All uses a real, unlocked color as its reference, never a fifteenth swatch.
  const unlockedCount = colorChips.length - Object.keys(lockedColors).length;
  const allLocked = unlockedCount === 0;
  const allRoles = selectedRole === null && !allLocked;
  const activeRoleKey =
    selectedRole ??
    tokenKeys.find((key) => !lockedColors[key]) ??
    colorChips.find(({ key }) => !lockedColors[key])?.key ??
    "keyword";
  const activeRoleIndex = colorChips.findIndex(({ key }) => key === activeRoleKey);
  const activeRoleLabel = colorChips[activeRoleIndex].label;
  const activeRoleHex = activePalette[activeRoleKey].toUpperCase();
  const originalHex = originalPalette?.[activeRoleKey];
  const activeRoleLocked = Boolean(lockedColors[activeRoleKey]);
  const scopeLabel = allRoles ? t("composer.allRoles") : activeRoleLabel;
  const rolesCaption = allRoles
    ? `${scopeLabel} · ${unlockedCount} / ${colorChips.length}`
    : `${activeRoleLabel} · ${activeRoleIndex + 1} / ${colorChips.length}${
        activeRoleLocked ? t("composer.lockedSuffix") : ""
      }`;

  // True sRGB->OKLCH single source of truth for bead, readout, active ring, and Fine-tune row.
  // After a direct edit the exact requested hue is shown while that color is unchanged.
  const [roleWheelEdit, setRoleWheelEdit] = useState<RoleWheelEdit | null>(null);
  const [editingRange, setEditingRange] = useState<"lightness" | "chroma" | null>(null);
  const activeRoleWheelEdit = resolveRoleWheelEdit(activeRoleKey, activeRoleHex, roleWheelEdit);
  const target = activeRoleWheelEdit?.oklch;
  // Use the same lightness for drawing and picking through 8-bit rounding.
  const activeRoleOrb = roleOrbPoint(activeRoleHex, activeRoleWheelEdit);
  const stepActiveRole = (step: RoleWheelStep) => {
    const drag = step.kind === "wheel" ? wheelDrag.current : null;
    const role = activeRoleKey;
    if (drag && (drag.role !== role || drag.selection !== selectedRole)) return;
    const result = stepRoleWheel(
      role,
      drag?.hex ?? activeRoleHex,
      activeRoleLocked,
      drag ? drag.edit : activeRoleWheelEdit,
      step,
    );
    if (result.status === "locked") {
      flashToast(t("composer.wheelLocked", { role: activeRoleLabel }));
      return;
    }
    setRoleWheelEdit(result.edit);
    const isRange = step.kind === "lightness" || step.kind === "chroma";
    setEditingRange(isRange ? step.kind : null);
    if (drag) {
      drag.hex = result.hex;
      drag.edit = result.edit;
    }
    if (result.status === "unchanged") return;
    if (allRoles && !isRange) {
      const { hue, radius } = roleOrbPoint(result.hex, result.edit);
      previewHarmony(role, result.hex, { angle: hue, radius });
    } else {
      previewRoleColor(role, result.hex);
    }
    if (drag) drag.changed = true;
    else if (isRange) rangeChangedRef.current = true;
    else onCommitThemePreview();
  };

  const dragTo = (point: WheelPoint) => {
    if (wheelDrag.current) stepActiveRole({ kind: "wheel", point });
  };
  const finishDrag = (point?: WheelPoint) => {
    const drag = wheelDrag.current;
    if (!drag) return;
    if (point) dragTo(point);
    wheelDrag.current = null;
    setIsDragging(false);
    setLivePreviewActive(false);
    if (!drag.changed) return;
    onCommitThemePreview();
    if (point) {
      const { hue, radius } = roleOrbPoint(drag.hex, drag.edit);
      refreshDeck({ angle: hue, radius });
    }
  };

  const quickItems = useMemo(
    () =>
      items.map((item) => ({
        ...item,
        quickSwatches: getQuickSwatches(item.swatches),
      })),
    [items],
  );

  const activeItem = items.find((item) => item.active) ?? items[0];
  const activeItemLabel = displayNameOverride ?? activeItem?.label;
  const composerDisplayName =
    portableSourceName ?? getComposerDisplayName(activeItemLabel, appearance, t);
  const { hue: wheelAngle, radius: wheelRadius } = activeRoleOrb;
  const hueLabel = Math.round(wheelAngle) % 360;
  const lightnessReadout = Number(activeRoleOrb.lightness.toFixed(2));
  const chromaReadout = Number(activeRoleOrb.chroma.toFixed(2));
  const depthLabel = Math.round((1 - wheelRadius) * 100);
  const chromaMaxValue = Number(activeRoleOrb.maxChroma.toFixed(3));
  // Adjacent range steps can round to the very same 8-bit color. Keep the
  // requested step until blur, then show the value measured from the HEX.
  const lightnessValue = editingRange === "lightness" && target ? target.l : lightnessReadout;
  const chromaValue =
    editingRange === "chroma" && target
      ? Math.min(target.c, chromaMaxValue)
      : Number(activeRoleOrb.chroma.toFixed(3));

  const startSliderDrag = (kind: "lightness" | "chroma") => {
    rangeChangedRef.current = false;
    if (kind === "lightness") {
      lightnessAnchor.current = {
        role: activeRoleKey,
        hex: activeRoleHex,
        oklch: { l: activeRoleOrb.lightness, c: activeRoleOrb.chroma, h: wheelAngle },
      };
    }
    setLivePreviewActive(true);
  };
  const commitRangePreview = () => {
    lightnessAnchor.current = null;
    setLivePreviewActive(false);
    if (!rangeChangedRef.current) return;
    rangeChangedRef.current = false;
    onCommitThemePreview();
  };

  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [publishTitleInput, setPublishTitleInput] = useState("");
  const [publishHandleInput, setPublishHandleInput] = useState("");
  const [publishSubmitting, setPublishSubmitting] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  // Anonymous delete rights live only in browser storage. With neither area
  // writable, a published theme could never be deleted after a reload.
  const [publishStorageBlocked, setPublishStorageBlocked] = useState(false);
  const publishDialogRef = useRef<HTMLDivElement | null>(null);
  const publishIntentRef = useRef(new Map<string, string>());

  useEffect(() => {
    if (!publishDialogOpen || !publishStorageBlocked || typeof window === "undefined") return;
    // Coming back from browser settings: check again so allowing storage unblocks.
    const recheck = () => setPublishStorageBlocked(probeAnonDeleteTokenStorage() === "none");
    window.addEventListener("focus", recheck);
    return () => window.removeEventListener("focus", recheck);
  }, [publishDialogOpen, publishStorageBlocked]);

  useEffect(() => {
    if (!publishDialogOpen || typeof window === "undefined") return;
    publishDialogRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !publishSubmitting) {
        setPublishDialogOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [publishDialogOpen, publishSubmitting]);

  const buildCurrentRecipe = () =>
    buildComposerRecipe({
      hue: Math.round(wheelAngle),
      radius: wheelRadius,
      seed,
      name: composerDisplayName,
      parentId,
      appearance,
      palette: activePalette,
    });

  const publishRecipeToFeed = useCallback(
    async (recipe: ThemeRecipe) => {
      try {
        await publishTheme({
          handle: "",
          name: recipe.name ?? "Untitled",
          recipe,
          parentId: recipe.parentId ?? parentId,
        });
        return t("composer.publishSuccess");
      } catch {
        return t("composer.publishFailed");
      }
    },
    [parentId, t],
  );

  useEffect(() => {
    if (variant === "extension") return;
    if (!supabaseConfigured || !isGithubAuthEnabled() || !isSignedIn()) return;
    if (!consumeVerifiedAuthCallback()) return;
    const pendingRecipe = takePendingPublishRecipe();
    if (!pendingRecipe) return;
    void publishRecipeToFeed(pendingRecipe).then(flashToast);
  }, [flashToast, publishRecipeToFeed, variant]);

  const openPublishFlow = async () => {
    if (!isGithubAuthEnabled()) {
      const suggested = sanitizeEnglishTitleInput(portableSourceName?.trim() ?? "").trim();
      setPublishTitleInput(suggested.length >= 2 && suggested.length <= 32 ? suggested : "");
      setPublishHandleInput(loadSavedAnonHandle());
      setPublishError(null);
      setPublishStorageBlocked(probeAnonDeleteTokenStorage() === "none");
      publishIntentRef.current = new Map();
      setPublishDialogOpen(true);
      return;
    }
    const recipe = buildCurrentRecipe();
    if (!isSignedIn()) {
      savePendingPublishRecipe(recipe);
      try {
        await signInWithGitHub(window.location.href);
      } catch {
        takePendingPublishRecipe();
        flashToast(t("composer.publishFailed"));
      }
      return;
    }
    flashToast(await publishRecipeToFeed(recipe));
  };
  // The mobile sheet replaces the dock actions at <= 640px but opens the same flow.
  useImperativeHandle(publishRef, () => () => {
    void openPublishFlow();
  });

  const submitAnonPublish = async () => {
    if (publishSubmitting) return;
    if (probeAnonDeleteTokenStorage() === "none") {
      setPublishStorageBlocked(true);
      return;
    }
    setPublishStorageBlocked(false);
    const trimmed = sanitizeEnglishTitleInput(publishTitleInput).replace(/\s+/g, " ").trim();
    const cleanedHandle = sanitizeEnglishHandleInput(publishHandleInput);
    if (
      trimmed.length < 2 ||
      trimmed.length > 32 ||
      !/^[A-Za-z0-9 .+-]+$/.test(trimmed) ||
      !/[A-Za-z]/.test(trimmed)
    ) {
      setPublishError(t("publish.errorInvalidTitle"));
      return;
    }
    if (
      cleanedHandle.length > 0 &&
      (!/^[a-z0-9][a-z0-9._-]{0,22}[a-z0-9]$/.test(cleanedHandle) || cleanedHandle.includes(".."))
    ) {
      setPublishError(t("publish.errorInvalidHandle"));
      return;
    }
    setPublishSubmitting(true);
    setPublishError(null);
    try {
      const recipe = buildCurrentRecipe();
      const result = await publishThemeAnon({
        name: trimmed,
        handle: cleanedHandle || undefined,
        recipe: { ...recipe, name: trimmed },
        parentId: recipe.parentId ?? parentId,
        intent: publishIntentRef.current,
      });
      saveAnonHandle(cleanedHandle);
      setPublishDialogOpen(false);
      setPublishTitleInput("");
      const notice = resolvePublishNotice(result.deleteTokenStorage);
      if (notice) {
        const message = publishNoticeMessage(notice);
        flashToast(t(message.key, message.params));
      } else {
        flashToast(t("composer.publishSuccess"));
      }
      if (typeof window !== "undefined") {
        const nextHref = buildThemeHref(result.theme.id);
        // The theme page replaces Studio, so it re-shows the notice from history.
        window.history.pushState(buildPublishNoticeHistoryState(notice), "", nextHref);
        window.dispatchEvent(new Event(PRODUCT_ROUTE_CHANGE_EVENT));
        window.scrollTo({ top: 0, behavior: "auto" });
      }
    } catch (error) {
      if (error instanceof PublishApiError) {
        if (error.code === "invalid_title") {
          setPublishError(t("publish.errorInvalidTitle"));
        } else if (error.code === "title_not_allowed") {
          setPublishError(t("publish.errorTitleNotAllowed"));
        } else if (error.code === "invalid_handle") {
          setPublishError(t("publish.errorInvalidHandle"));
        } else if (error.code === "handle_not_allowed") {
          setPublishError(t("publish.errorHandleNotAllowed"));
        } else if (error.code === "handle_reserved") {
          setPublishError(t("publish.errorHandleReserved"));
        } else if (error.code === "rate_limited") {
          setPublishError(t("publish.errorRateLimited"));
        } else if (error.code === "publish_disabled") {
          setPublishError(t("publish.errorDisabled"));
        } else if (error.code === "publication_removed") {
          setPublishError(t("publish.removed"));
        } else if (error.code === "unconfirmed") {
          setPublishError(t("publish.unconfirmed"));
        } else if (error.code === "storage_unavailable") {
          setPublishStorageBlocked(true);
        } else {
          setPublishError(t("composer.publishFailed"));
        }
      } else {
        setPublishError(t("composer.publishFailed"));
      }
    } finally {
      setPublishSubmitting(false);
    }
  };

  const applyDeckItem = (item: (typeof deck)[number]) => {
    selectCandidate(item);
    flashToast(t("composer.optionApplied"));
  };

  const surprise = () => {
    if (allLocked) return;
    shuffle({ angle: wheelAngle, radius: wheelRadius });
    flashToast(t("composer.candidatesRefreshed"));
  };

  const applyAppearance = (next: ThemeAppearance) => {
    if (next === appearance) return;
    changeAppearance({ angle: wheelAngle, radius: wheelRadius }, next);
  };

  const contrastTarget =
    activeRoleKey === "background" ||
    activeRoleKey === "selection" ||
    activeRoleKey === "activeLine"
      ? activePalette.foreground
      : activePalette.background;
  const contrastRatio = wcagContrast(activeRoleHex, contrastTarget);
  const wcagLevel = getWcagMilestone(contrastRatio);
  const [pulse, setPulse] = useState({ level: wcagLevel, active: false });
  if (pulse.level !== wcagLevel) setPulse({ level: wcagLevel, active: true });
  const wcagPulse = pulse.active;
  useEffect(() => {
    if (!pulse.active) return;
    const timer = window.setTimeout(() => setPulse({ ...pulse, active: false }), 280);
    return () => window.clearTimeout(timer);
  }, [pulse]);

  const isActiveHexCopied = copiedHex?.value === activeRoleHex;

  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const commitActiveHex = (input: HTMLInputElement) => {
    const hex = normalizePortableRgb(input.value);
    setHexDraft(null);
    if (!hex) {
      flashToast(t("studio.portable.invalid"));
      return;
    }
    if (activeRoleLocked || hex === activeRoleHex.toLowerCase()) return;
    previewRoleColor(activeRoleKey, hex);
    onCommitThemePreview();
  };

  const handleCopyActiveHex = async () => {
    const targetHex = activeRoleHex;
    const requestSeq = ++copySeqRef.current;
    setCopiedHex(null);
    const copied = await copyTextToClipboard(targetHex, {
      preferVsCodeBridge: variant === "extension",
    });
    if (!mountedRef.current || copySeqRef.current !== requestSeq) {
      return;
    }
    if (!copied) {
      flashToast(t("composer.copyFailed"));
      return;
    }
    setCopiedHex({ value: targetHex });
    flashToast(t("composer.hexCopied", { hex: targetHex }));
  };

  useColorComposerShortcuts({
    enabled: shortcutsEnabled,
    containerRef: composerRootRef,
    compareGroupLabel: t("studio.compareAria"),
    onShuffle: surprise,
  });

  const currentRecipe = buildCurrentRecipe();
  const locks = Object.keys(lockedColors).join(",");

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
  }, [currentRecipe, isDragging, locks, remixReady, remixSource]);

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
    setToast(null);
    return copyRecipe();
  });
  useImperativeHandle(applyExternalPaletteRef, () => applyToolPalette);

  const copyPalette = () => {
    const json = JSON.stringify(
      {
        name: composerDisplayName,
        palette: activePalette,
      },
      null,
      2,
    );
    void copyTextToClipboard(json, {
      preferVsCodeBridge: variant === "extension",
    }).then((copied) => {
      if (!mountedRef.current) return;
      flashToast(copied ? t("composer.paletteJsonCopied") : t("composer.copyFailed"));
    });
  };

  const vscodeDeeplinkHref = buildVsCodeApplyDeeplink(currentRecipe);
  const vscodeApplyLabel = t(
    portableSourceName ? "composer.openHuefyPaletteInVsCode" : "composer.openInVsCode",
  );
  const markUsable = () => {
    setValidationIntentSubmitted(true);
    flashToast(t("composer.intentRecorded"));
  };

  const openFullControls = () => {
    if (typeof window === "undefined") return;
    if (!openFloatingControls) {
      setIsExpanded((v) => !v);
      return;
    }
    if (floatingControlsOpen) {
      onCloseFloatingControls?.();
      return;
    }
    const openComposerEvent = new CustomEvent("huefy:open-dock", {
      detail: "composer",
      cancelable: true,
    });
    const handled = !window.dispatchEvent(openComposerEvent);
    if (handled) return;

    window.dispatchEvent(new CustomEvent("huefy:open-dock", { detail: "adjust" }));
    setIsExpanded(true);
  };

  const toggleButtonActive = openFloatingControls ? floatingControlsOpen : isExpanded;
  const toggleButtonLabel = floatingControlsOpen
    ? t("composer.returnToDock")
    : toggleButtonActive
      ? t("composer.collapse")
      : t("composer.expand");

  const activeDeckIndex = deck.findIndex((item) => item.seed === seed);
  const displayDeckIndex = activeDeckIndex >= 0 ? activeDeckIndex : 0;
  const activeCandidate = deck[displayDeckIndex];
  const candidateCaption = activeCandidate
    ? t("composer.candidateProgress", {
        name: getCandidateDisplayName(activeCandidate.hue, appearance),
        index: displayDeckIndex + 1,
        total: deck.length,
      })
    : null;

  const feedback = toast && (
    <div role="status" aria-live="polite" className={composerClass("color-composer-toast")}>
      {toast.text}
    </div>
  );
  const composer = (
    <div
      ref={composerRootRef}
      className={composerClasses(
        "color-composer",
        variant === "extension" && "color-composer-extension",
        isDragging && "color-composer-dragging",
        isExpanded && "color-composer-expanded",
      )}
      data-appearance={appearance}
      aria-label={t("composer.ariaLabel")}
      style={
        {
          "--composer-x": `${activeRoleOrb.x}%`,
          "--composer-y": `${activeRoleOrb.y}%`,
          "--composer-a": activeRoleHex,
          "--composer-a-h": `${hueLabel}`,
          "--composer-b": activePalette.function,
          "--composer-c": activePalette.string,
          "--composer-d": activePalette.type,
          "--composer-bg": activePalette.background,
          "--composer-selection": activePalette.selection,
        } as CSSProperties
      }
    >
      <div className={composerClass("color-composer-head")}>
        <div className={composerClass("color-composer-title")}>
          <strong>{composerDisplayName}</strong>
          {subtitle ? (
            <small className={composerClass("color-composer-subtitle")}>{subtitle}</small>
          ) : null}
        </div>
        <div
          className={composerClass("composer-appearance")}
          role="group"
          aria-label={t("composer.appearance")}
        >
          {(["dark", "light"] as const).map((item) => (
            <Button
              key={item}
              variant="ghost"
              size="sm"
              data-active={appearance === item || undefined}
              aria-pressed={appearance === item}
              disabled={Boolean(lockedColors.background) && appearance !== item}
              title={
                lockedColors.background
                  ? t("composer.lockToast", { role: t("quick.background") })
                  : undefined
              }
              onClick={() => applyAppearance(item)}
            >
              {item === "dark" ? t("composer.appearanceDark") : t("composer.appearanceLight")}
            </Button>
          ))}
        </div>
        {variant !== "extension" && (
          <Button
            variant="ghost"
            size="sm"
            className={composerClass("color-composer-reset")}
            data-empty={!discardTarget || undefined}
            disabled={!discardTarget}
            aria-hidden={!discardTarget || undefined}
            tabIndex={discardTarget ? 0 : -1}
            onClick={() => {
              if (!discardTarget) return;
              discardTarget.restore();
              resetSuggestions(discardTarget.palette);
              flashToast(
                t("composer.resetToast", { label: discardTarget.name || t("composer.base") }),
              );
            }}
            aria-label={t("composer.discardChanges")}
            title={t("composer.discardTitle")}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
              <path
                d="M3 6.5a3.5 3.5 0 1 0 1-2.5M3 2v2.5h2.5"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>
          </Button>
        )}
        {openFloatingControls ? (
          <Button
            variant="ghost"
            size="sm"
            className={composerClass("color-composer-toggle")}
            onClick={openFullControls}
            aria-expanded={toggleButtonActive}
            aria-label={toggleButtonLabel}
            title={toggleButtonLabel}
          >
            {floatingControlsOpen ? (
              <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden>
                <rect
                  x="1.75"
                  y="2.25"
                  width="10.5"
                  height="9.5"
                  rx="1.75"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  fill="none"
                />
                <rect x="3.5" y="8.25" width="7" height="1.75" rx="0.6" fill="currentColor" />
              </svg>
            ) : toggleButtonActive ? (
              <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden>
                <path
                  d="M2 8h4v4M12 6H8V2"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </svg>
            ) : (
              <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden>
                <path
                  d="M2 6V2h4M12 8v4H8"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </svg>
            )}
          </Button>
        ) : null}
      </div>

      <HueOrb
        hueAngle={wheelAngle}
        lightness={activeRoleWheelEdit?.pole?.center ?? target?.l ?? activeRoleOrb.lightness}
        chroma={chromaReadout}
        isDragging={isDragging}
        ariaLabel={t("composer.ariaLabel")}
        ariaValueText={
          scopeLabel +
          " · " +
          t("composer.ariaValue", {
            hue: hueLabel,
            depth: depthLabel,
          })
        }
        seatClassName={composerClass("hue-orb-seat")}
        fieldClassName={composerClass("color-field")}
        onDragStart={(point) => {
          if (activeRoleLocked) {
            flashToast(t("composer.wheelLocked", { role: activeRoleLabel }));
            return;
          }
          wheelDrag.current = {
            role: activeRoleKey,
            selection: selectedRole,
            hex: activeRoleHex,
            edit: activeRoleWheelEdit,
            changed: false,
          };
          setIsDragging(true);
          setLivePreviewActive(true);
          dragTo(point);
        }}
        onDragMove={dragTo}
        onDragEnd={finishDrag}
        onDragCancel={() => finishDrag()}
        onStepHue={(deltaDegrees) => stepActiveRole({ kind: "hue", deltaDegrees })}
        onStepRadius={(deltaRadius) => stepActiveRole({ kind: "radius", deltaRadius })}
        onCommit={onCommitThemePreview}
      />

      <div className={composerClass("composer-meta")}>
        <div className={composerClass("composer-meta-head")}>
          {variant === "extension" && onSelectRole && (
            <SelectField
              className={composerClass("composer-role-picker")}
              label={t("composer.rolesHeading")}
              hideLabel
              value={allRoles ? "" : activeRoleKey}
              onChange={(event) => {
                const value = event.currentTarget.value;
                onSelectRole(colorChips.find(({ key }) => key === value)?.key ?? null);
              }}
            >
              <option value="" disabled={allLocked}>
                {t("composer.allRoles")}
              </option>
              {colorChips.map(({ key, label }) => (
                <option key={key} value={key}>
                  {label}
                  {lockedColors[key] ? t("composer.lockedSuffix") : ""}
                </option>
              ))}
            </SelectField>
          )}
          <span className={composerClass("composer-meta-kicker")}>
            {allRoles && `${scopeLabel} · `}
            {activeRoleLabel}
            {originalHex && ` · ${t("studio.edited")}`}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className={composerClasses(
              "composer-meta-lock",
              Boolean(lockedColors[activeRoleKey]) && "composer-meta-lock-active",
            )}
            aria-pressed={Boolean(lockedColors[activeRoleKey])}
            data-locked={Boolean(lockedColors[activeRoleKey]) || undefined}
            data-testid="composer-active-lock"
            aria-label={`${activeRoleLabel} · ${
              lockedColors[activeRoleKey] ? t("quick.unlockToken") : t("quick.lockToken")
            }`}
            title={lockedColors[activeRoleKey] ? t("quick.unlockToken") : t("quick.lockToken")}
            onClick={() => {
              if (allRoles) onSelectRole?.(activeRoleKey);
              toggleLock(activeRoleKey);
            }}
          >
            {lockedColors[activeRoleKey] ? (
              <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
                <rect x="2.5" y="5.5" width="7" height="5" rx="1.2" fill="currentColor" />
                <path
                  d="M4.2 5.5V4a1.8 1.8 0 0 1 3.6 0v1.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
                <rect
                  x="2.5"
                  y="5.5"
                  width="7"
                  height="5"
                  rx="1.2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                />
                <path
                  d="M4.2 5.5V4a1.8 1.8 0 0 1 3.4-.8"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </Button>
        </div>
        <div className={composerClass("composer-hex-row")}>
          <i
            className={composerClass("composer-meta-dot")}
            style={{ background: activeRoleHex }}
            aria-hidden="true"
          />
          <TextField
            hideLabel
            value={hexDraft ?? activeRoleHex}
            onChange={(event) => setHexDraft(event.currentTarget.value)}
            readOnly={activeRoleLocked}
            label={`HEX · ${activeRoleLabel}`}
            title={
              activeRoleLocked ? t("composer.wheelLocked", { role: activeRoleLabel }) : undefined
            }
            spellCheck={false}
            onFocus={(event) => event.currentTarget.select()}
            onBlur={(event) => commitActiveHex(event.currentTarget)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" && event.key !== "Escape") return;
              event.preventDefault();
              event.stopPropagation();
              if (event.key === "Escape") setHexDraft(null);
              else commitActiveHex(event.currentTarget);
            }}
          />
          <Button
            variant="ghost"
            size="sm"
            className={composerClasses(
              "composer-meta-hex",
              isActiveHexCopied && "composer-meta-hex-copied",
            )}
            data-copied={isActiveHexCopied ? "true" : "false"}
            data-hex={activeRoleHex}
            aria-label={t("composer.copyHex", { role: activeRoleLabel, hex: activeRoleHex })}
            title={
              isActiveHexCopied
                ? t("composer.hexCopied", { hex: activeRoleHex })
                : t("composer.copyHex", { role: activeRoleLabel, hex: activeRoleHex })
            }
            onClick={() => void handleCopyActiveHex()}
          >
            <span className={composerClass("composer-meta-copy-icon")} aria-hidden="true">
              {isActiveHexCopied ? (
                <svg width="11" height="11" viewBox="0 0 12 12">
                  <path
                    d="M2.2 6.3 4.8 8.9 9.8 3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <svg width="11" height="11" viewBox="0 0 12 12">
                  <rect
                    x="4"
                    y="4"
                    width="6"
                    height="6"
                    rx="1.2"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.2"
                  />
                  <path
                    d="M8 4V2.8A1.2 1.2 0 0 0 6.8 1.6H2.8A1.2 1.2 0 0 0 1.6 2.8v4A1.2 1.2 0 0 0 2.8 8H4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.2"
                  />
                </svg>
              )}
            </span>
          </Button>
        </div>
        {originalHex ? (
          <small className={composerClass("composer-original")}>
            {t("studio.original")} {originalHex.toUpperCase()}
          </small>
        ) : (
          <div className={composerClass("composer-meta-oklch")} aria-hidden="true">
            <span>
              <small>H</small>
              <em>{hueLabel}°</em>
            </span>
            <span>
              <small>C</small>
              <em>{chromaReadout.toFixed(2)}</em>
            </span>
            <span>
              <small>L</small>
              <em>{lightnessReadout.toFixed(2)}</em>
            </span>
          </div>
        )}
        <span
          className={composerClass("composer-meta-wcag")}
          data-wcag={wcagLevel.toLowerCase()}
          data-wcag-ratio={contrastRatio.toFixed(1)}
        >
          <var data-wcag={wcagLevel.toLowerCase()}>{contrastRatio.toFixed(1)}:1</var>
          <b
            className={composerClasses(
              "composer-wcag-badge",
              wcagPulse && "composer-wcag-badge-pulse",
            )}
            data-wcag={wcagLevel.toLowerCase()}
            data-milestone-pulse={wcagPulse ? "true" : "false"}
          >
            {wcagLevel}
          </b>
        </span>
      </div>

      <div className={composerClass("composer-seed-deck")}>
        <div className={composerClass("composer-seed-deck-head")}>
          <span>{t("composer.candidates")}</span>
          <Button
            variant="ghost"
            size="sm"
            className={composerClass("composer-seed-surprise")}
            disabled={allLocked}
            onClick={surprise}
            aria-label={t("composer.generateCandidates")}
            title={`${t("composer.shuffle")} (Space)`}
          >
            <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden>
              <path
                d="M2 2h2.5L10 10M10 2H7.5M10 2v2.5M2 10h2.5L10 2"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>
            {t("composer.shuffle")}
          </Button>
        </div>
        <div className={composerClass("composer-seed-row")}>
          {deck.map((item, index) => (
            <Button
              key={item.seed}
              variant="ghost"
              size="sm"
              className={composerClasses(
                "composer-seed",
                index === displayDeckIndex && "composer-seed-active",
              )}
              onClick={() => applyDeckItem(item)}
              disabled={allLocked}
              title={t("composer.optionTitle", { index: index + 1 })}
              aria-label={t("composer.applyOption", { index: index + 1 })}
            >
              <span className={composerClass("composer-seed-swatches")}>
                {[
                  item.palette.keyword,
                  item.palette.string,
                  item.palette.function,
                  item.palette.foreground,
                ].map((c, i) => (
                  <i key={`${item.seed}-${i}`} style={{ background: c }} />
                ))}
              </span>
            </Button>
          ))}
        </div>
        {candidateCaption ? (
          <span className={composerClass("composer-seed-caption")}>{candidateCaption}</span>
        ) : null}
      </div>

      <div className={composerClass("composer-tune")} onBlur={() => setEditingRange(null)}>
        <SliderField
          label={t("composer.lightness")}
          displayValue={lightnessValue.toFixed(2)}
          className={composerClass("composer-tune-row")}
          aria-label={t("composer.lightness")}
          title={
            activeRoleLocked ? t("composer.wheelLocked", { role: activeRoleLabel }) : undefined
          }
          min={0}
          max={1}
          step={0.01}
          value={lightnessValue}
          onPointerDown={() => startSliderDrag("lightness")}
          disabled={activeRoleLocked}
          onValueChange={(value) =>
            stepActiveRole({
              kind: "lightness",
              value,
              anchor:
                lightnessAnchor.current?.role === activeRoleKey
                  ? lightnessAnchor.current.oklch
                  : undefined,
            })
          }
          onCommit={commitRangePreview}
        />
        <SliderField
          label={t("composer.chroma")}
          displayValue={`${chromaValue.toFixed(3)} / ${chromaMaxValue.toFixed(3)}`}
          className={composerClass("composer-tune-row")}
          aria-label={t("composer.chroma")}
          title={
            activeRoleLocked ? t("composer.wheelLocked", { role: activeRoleLabel }) : undefined
          }
          min={0}
          max={chromaMaxValue}
          step={0.001}
          value={chromaValue}
          onPointerDown={() => startSliderDrag("chroma")}
          disabled={activeRoleLocked || chromaMaxValue === 0}
          onValueChange={(value) => stepActiveRole({ kind: "chroma", value })}
          onCommit={commitRangePreview}
        />
      </div>

      <div className={composerClass("composer-roles-group")}>
        <div className={composerClass("composer-roles-head")}>
          <span>{t("composer.rolesHeading")}</span>
          {onSelectRole && (
            <Button
              variant="ghost"
              size="sm"
              className={composerClass("composer-all-roles")}
              aria-pressed={allRoles}
              disabled={allLocked}
              onClick={() => onSelectRole(null)}
            >
              {t("composer.allRoles")}
            </Button>
          )}
        </div>
        <div className={composerClass("composer-tokens")}>
          {colorChips.map((chip) => {
            const hex = chip.color.toString().toUpperCase();
            const role = chip.key;
            const locked = Boolean(lockedColors[role]);
            const isActiveRole = role === selectedRole;
            const chipContext = {
              selectable: Boolean(onSelectRole),
              isActive: isActiveRole,
              locked,
            };
            const action = t(chipActionKey(chipContext));
            return (
              <span
                key={chip.key}
                role="button"
                tabIndex={0}
                {...chipAriaState(chipContext)}
                data-active={isActiveRole || undefined}
                data-locked={locked || undefined}
                title={t("composer.chipTitle", { label: chip.label, hex, action })}
                aria-label={t("composer.chipAria", { label: chip.label, hex, action })}
                onClick={(event) => activateChip(role, isForceToggleLock(event))}
                onKeyDown={(event) => {
                  if (!isChipActivationKey(event.key)) return;
                  event.preventDefault();
                  if (event.repeat) return;
                  activateChip(role, isForceToggleLock(event));
                }}
              >
                <i style={{ background: chip.color }} />
                <b>
                  {chip.label}
                  {locked ? t("composer.lockedSuffix") : ""}
                </b>
              </span>
            );
          })}
        </div>
        <span className={composerClass("composer-roles-caption")}>{rolesCaption}</span>
      </div>

      {customActionsSlot ? (
        <div className={composerClass("composer-ext-actions")}>{customActionsSlot}</div>
      ) : (
        showShowcaseActions && (
          <div className={composerClass("composer-inline-column")}>
            {dockPinsSlot}
            <div className={composerClass("composer-inline-actions")}>
              {onPinCurrent && (
                <Button
                  variant="secondary"
                  size="sm"
                  className={composerClass("composer-inline-pin")}
                  onClick={onPinCurrent}
                  disabled={pinDisabled}
                  aria-label={t("quick.pinCurrent")}
                  title={pinDisabled ? t("toast.pinLimit") : t("quick.pinCurrent")}
                >
                  <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
                    <path
                      d="M5 2.5h4l-.6 3.2L10 7.5v1H7.6v3.2L7 12.5l-.6-.8V8.5H4v-1l1.6-1.8L5 2.5Z"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.2"
                      strokeLinejoin="round"
                    />
                  </svg>
                  {t("instant.pin")}
                </Button>
              )}
              {supabaseConfigured && (
                <Button
                  variant="secondary"
                  size="sm"
                  className={composerClass("composer-inline-publish")}
                  onClick={() => void openPublishFlow()}
                  aria-label={
                    !isGithubAuthEnabled() || isSignedIn()
                      ? t("composer.publishToFeed")
                      : t("composer.publishAuthAria")
                  }
                >
                  {t("composer.publishToFeed")}
                </Button>
              )}
              <a href={vscodeDeeplinkHref} className={composerClass("composer-inline-vscode")}>
                <span>{vscodeApplyLabel}</span>
              </a>
            </div>
          </div>
        )
      )}

      {quickItems.length > 0 && (
        <div className={composerClass("composer-presets")}>
          {quickItems.map((item) => (
            <Button
              key={`quick-${item.key}`}
              variant="ghost"
              size="sm"
              aria-label={t("composer.apply", { label: item.label })}
              className={composerClasses(
                "composer-preset",
                item.active && "composer-preset-active",
              )}
              onClick={item.apply}
            >
              <span className={composerClass("composer-preset-swatches")}>
                {item.quickSwatches.map((swatch, index) => (
                  <i key={`${item.key}-${swatch}-${index}`} style={{ background: swatch }} />
                ))}
              </span>
              <span className={composerClass("composer-preset-name")}>{item.label}</span>
            </Button>
          ))}
        </div>
      )}

      <ColorComposerActions
        show={showShowcaseActions && !customActionsSlot}
        validationIntentSubmitted={validationIntentSubmitted}
        showPublish={supabaseConfigured}
        publishLabel={t("composer.publishToFeed")}
        vscodeHref={vscodeDeeplinkHref}
        vscodeLabel={vscodeApplyLabel}
        t={t}
        onShareRecipe={shareRecipe}
        onCopyPalette={copyPalette}
        onMarkUsable={markUsable}
        onPublish={() => void openPublishFlow()}
      />

      {publishDialogOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className={composerClass("publish-dialog-backdrop")}
            data-theme={appearance}
            role="presentation"
            onClick={(event) => {
              if (event.target === event.currentTarget && !publishSubmitting) {
                setPublishDialogOpen(false);
              }
            }}
          >
            <div
              ref={publishDialogRef}
              className={composerClass("publish-dialog")}
              role="dialog"
              aria-modal="true"
              aria-labelledby="huefy-publish-dialog-title"
            >
              <h2 id="huefy-publish-dialog-title" className={composerClass("publish-dialog-title")}>
                {t("publish.modalTitle")}
              </h2>
              <form
                className={composerClass("publish-dialog-form")}
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitAnonPublish();
                }}
              >
                <TextField
                  label={t("publish.titleLabel")}
                  placeholder={t("publish.titlePlaceholder")}
                  value={publishTitleInput}
                  maxLength={32}
                  spellCheck={false}
                  autoCapitalize="words"
                  disabled={publishSubmitting}
                  onBeforeInput={(event) => {
                    const data = (event.nativeEvent as InputEvent).data;
                    if (
                      data &&
                      /[^A-Za-z0-9 .+-]/.test(data) &&
                      sanitizeEnglishTitleInput(data).trim().length === 0
                    ) {
                      event.preventDefault();
                    }
                  }}
                  onChange={(event) => {
                    setPublishTitleInput(sanitizeEnglishTitleInput(event.currentTarget.value));
                    if (publishError) setPublishError(null);
                  }}
                  onCompositionEnd={(event) => {
                    setPublishTitleInput(sanitizeEnglishTitleInput(event.currentTarget.value));
                  }}
                />
                <TextField
                  label={t("publish.handleLabel")}
                  placeholder={t("publish.handlePlaceholder")}
                  value={publishHandleInput}
                  maxLength={24}
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  disabled={publishSubmitting}
                  onBeforeInput={(event) => {
                    const data = (event.nativeEvent as InputEvent).data;
                    if (
                      data &&
                      /[^A-Za-z0-9._@-]/.test(data) &&
                      sanitizeEnglishHandleInput(data).length === 0
                    ) {
                      event.preventDefault();
                    }
                  }}
                  onChange={(event) => {
                    setPublishHandleInput(sanitizeEnglishHandleInput(event.currentTarget.value));
                    if (publishError) setPublishError(null);
                  }}
                  onCompositionEnd={(event) => {
                    setPublishHandleInput(sanitizeEnglishHandleInput(event.currentTarget.value));
                  }}
                />
                {publishStorageBlocked && (
                  <p
                    role="alert"
                    className={composerClass("publish-dialog-error")}
                    data-testid="publish-storage-blocked"
                  >
                    {t("publish.errorStorageUnavailable")}
                  </p>
                )}
                {publishError && (
                  <p role="alert" className={composerClass("publish-dialog-error")}>
                    {publishError}
                  </p>
                )}
                <div className={composerClass("publish-dialog-actions")}>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={publishSubmitting}
                    onClick={() => setPublishDialogOpen(false)}
                  >
                    {t("publish.cancel")}
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    disabled={publishSubmitting || publishStorageBlocked}
                  >
                    {publishSubmitting ? t("publish.submitting") : t("publish.submit")}
                  </Button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {!openFloatingControls && feedback}
    </div>
  );
  return openFloatingControls ? (
    <>
      {composer}
      {feedback}
    </>
  ) : (
    composer
  );
}
