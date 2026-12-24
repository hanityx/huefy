import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ColorComposer } from "@/features/builder/ColorComposer";
import { HistoryButtons } from "@/features/builder/HistoryButtons";
import { useFloatingComposer } from "@/features/builder/useBuilderStudioLayout";
import { useUndoRedoHotkeys } from "@/shared/ui/useUndoRedoHotkeys";
import {
  describeContrastToolsState,
  usePaletteToolPreviews,
} from "@/features/builder/usePaletteToolPreviews";
import { formatContrastRatio } from "@/shared/domain/wcagAutoFix";
import { useDockSheet } from "@/shared/ui/useDockSheet";
import { themeToComposerPalette } from "@/shared/domain/composerPalette";
import {
  analyzeColorBlindConflicts,
  checkSyntaxColorConflicts,
  getContrastRatio,
  simulateColorBlindTheme,
  type ColorBlindMode,
  type WcagTargetLevel,
} from "@/shared/domain/colorEngine";
import {
  DEFAULT_RECIPE,
  parseEncodedRecipe,
  recipeToSlice,
  type RecipeRole,
  type ThemeRecipe,
} from "@/shared/domain/themeRecipe";
import {
  createStudioDraftStore,
  MAX_STUDIO_SAVED_VARIANTS,
  type StudioDraftStore,
} from "@/shared/infra/studioDraftStore";
import {
  buildSettingsSnippet,
  buildVsCodeThemeJson,
  type FineTuneUiRole,
} from "@/shared/infra/vscode";
import { parseVsCodeThemeValue } from "@/shared/infra/vscodeParser";
import {
  copyTextViaVsCode,
  isRunningInVsCodeWebview,
  listInstalledFonts,
  setEditorFont,
  subscribeToHostRevertedMessages,
  subscribeToInstalledFontsMessages,
  subscribeToVsCodeBridgeResultMessages,
  type InstalledFontEntry,
} from "@/shared/infra/vscodeBridge";
import {
  tokenMessageKey,
  translate as translateShared,
  type Locale,
  type MessageKey,
} from "@/shared/model/i18n";
import {
  defaultTheme,
  withPaletteBase,
  tokenKeys,
  type Theme,
  type TokenKey,
} from "@/shared/model/models";
import { SURFACE_DEFAULTS } from "@/shared/model/surfaceDefaults";
import { Button, FineTuneHexField, Toast } from "@/shared/ui";
import {
  loadExtensionStudioLocale,
  translateExtensionStudio,
  type ExtensionStudioCopyKey,
} from "@/product/extensionStudioCopy";
import { CodePreviewCanvas } from "./CodePreviewCanvas";
import { ExtensionFontSwitcher } from "./components/ExtensionFontSwitcher";
import { ExtensionSourcePicker } from "./ExtensionSourcePicker";
import type { PickerItemModel, PickerTab } from "./extensionSourceModel";
import { presentExtensionStudioStatus } from "./extensionStudioStatus";
import styles from "./ExtensionStudio.module.css";

const DEFAULT_EXTENSION_RECIPE: ThemeRecipe = {
  ...DEFAULT_RECIPE,
  name: "Huefy Graphite",
  hue: 222,
  overrides: {
    ...SURFACE_DEFAULTS.dark,
    keyword: "#8ab4f8",
    function: "#5fd4d0",
    string: "#b5e28a",
    number: "#ffb36b",
    comment: "#787e88",
    type: "#f2cf7a",
    variable: "#dde1e7",
    operator: "#9aa4b2",
    property: "#c8d0da",
    error: "#f4707c",
  },
};
type DeeplinkRecipe = {
  sequence: number;
  commandId?: string;
  hostCommandId?: string;
  recipe: string;
};
type ExtSheet = "finetune" | "tools" | "export";
const sheetInitialFocus = (sheet: ExtSheet) =>
  sheet === "finetune"
    ? 'input[type="text"]:not(:disabled)'
    : "button:not(:disabled), input:not(:disabled)";

type FineTuneRole = { kind: "ui"; key: FineTuneUiRole } | { kind: "token"; key: TokenKey };

const EDITOR_ROLES: readonly { key: FineTuneUiRole; labelKey: ExtensionStudioCopyKey }[] = [
  { key: "background", labelKey: "ui.background" },
  { key: "foreground", labelKey: "ui.foreground" },
  { key: "selection", labelKey: "ui.selection" },
  { key: "activeLine", labelKey: "ui.activeLine" },
];

const SYNTAX_COL_1: readonly TokenKey[] = tokenKeys.slice(0, 5);
const SYNTAX_COL_2: readonly TokenKey[] = tokenKeys.slice(5);

const CVD_MODES: readonly { mode: ColorBlindMode; labelKey: MessageKey }[] = [
  { mode: "none", labelKey: "studio.cvdNormal" },
  { mode: "protanopia", labelKey: "studio.cvdProtan" },
  { mode: "deuteranopia", labelKey: "studio.cvdDeutan" },
  { mode: "tritanopia", labelKey: "studio.cvdTritan" },
];

const makeTheme = (recipe: ThemeRecipe): Theme => {
  const { ui, tokens } = recipeToSlice(recipe);
  return {
    ...defaultTheme,
    name: recipe.name ?? "Huefy Theme",
    ui,
    tokens,
  };
};

const nextVariantName = (baseName: string, existing: readonly { name: string }[]): string => {
  let index = existing.length + 1;
  while (existing.some((variant) => variant.name === `${baseName} #${index}`)) index++;
  return `${baseName} #${index}`;
};

type ExtensionStudioProps = {
  isActive?: boolean;
  deeplinkRecipe?: DeeplinkRecipe | null;
  onConsumeDeeplinkRecipe?: (commandId: string, hostCommandId?: string) => void;
  navigation?: ReactNode;
  draftStore?: StudioDraftStore;
};

export function ExtensionStudio({
  isActive = true,
  deeplinkRecipe = null,
  onConsumeDeeplinkRecipe,
  navigation,
  draftStore,
}: ExtensionStudioProps = {}) {
  const [locale] = useState<Locale>(() => loadExtensionStudioLocale());
  const tx = useCallback(
    (key: ExtensionStudioCopyKey, params?: Record<string, string | number>) =>
      translateExtensionStudio(locale, key, params),
    [locale],
  );
  const sharedT = useCallback(
    (key: MessageKey, params?: Record<string, string | number>) =>
      translateShared(locale, key, params),
    [locale],
  );

  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [store] = useState(
    () =>
      draftStore ??
      createStudioDraftStore({
        initialTheme: makeTheme(DEFAULT_EXTENSION_RECIPE),
        onRevert: (reverted) =>
          setStatusFeedback(tx(reverted ? "status.reverted" : "status.nothingToRevert")),
        initialSourceLabel: DEFAULT_EXTENSION_RECIPE.name ?? "Huefy Graphite",
      }),
  );
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);

  const {
    activeSheet,
    bodyRef: sheetBodyRef,
    regionRef: sheetRegionRef,
    openSheet,
    closeSheet,
  } = useDockSheet<ExtSheet>(sheetInitialFocus);
  const sheetId = useId();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<PickerTab>("installed");
  const [compareMode, setCompareMode] = useState<"edited" | "original">("edited");
  const [activeRoleKey, setActiveRoleKey] = useState<RecipeRole | null>(null);
  const [lockedRoles, setLockedRoles] = useState<readonly RecipeRole[]>([]);
  const [wcagTarget, setWcagTarget] = useState<WcagTargetLevel>("AA");
  const [colorBlindMode, setColorBlindMode] = useState<ColorBlindMode>("none");
  const undo = useCallback(() => {
    if (store.undo().changed) setCompareMode("edited");
  }, [store]);
  const redo = useCallback(() => {
    if (store.redo().changed) setCompareMode("edited");
  }, [store]);
  useUndoRedoHotkeys({ enabled: isActive && !pickerOpen, onUndo: undo, onRedo: redo });
  const prevActiveRef = useRef(isActive);
  const toolbarRef = useRef<HTMLElement | null>(null);
  const sourceRegionRef = useRef<HTMLDivElement | null>(null);
  const dockRailRef = useRef<HTMLDivElement | null>(null);
  const dockMountRef = useRef<HTMLDivElement | null>(null);

  // In split editors the toolbar wraps as the draft status and actions change.
  useEffect(() => {
    const toolbar = toolbarRef.current;
    const sheet = sheetRegionRef.current;
    if (!activeSheet || !toolbar || !sheet) return;
    const observer = new ResizeObserver(() => {
      sheet.style.setProperty("--toolbar-bottom", `${toolbar.getBoundingClientRect().bottom}px`);
    });
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, [activeSheet, sheetRegionRef]);

  const handleOpenFloatingComposer = useCallback(() => {
    closeSheet();
    setPickerOpen(false);
  }, [closeSheet]);
  const { composerFloating, closeFloatingComposer: dismissFloatingComposer } = useFloatingComposer({
    enabled: isActive,
    onOpenFloating: handleOpenFloatingComposer,
  });
  const closeFloatingComposer = useCallback(() => {
    const mount = dockMountRef.current;
    const active = document.activeElement;
    const focusWasInComposer = Boolean(mount && active instanceof Node && mount.contains(active));
    dismissFloatingComposer();
    if (!focusWasInComposer) return;
    requestAnimationFrame(() => {
      const current = document.activeElement;
      const hiddenOrDropped =
        !(current instanceof HTMLElement) ||
        current === document.body ||
        current === document.documentElement ||
        !current.getClientRects().length;
      if (!hiddenOrDropped) return;
      dockMountRef.current
        ?.querySelector<HTMLButtonElement>('[class*="color-composer-toggle"]')
        ?.focus({ preventScroll: true });
    });
  }, [dismissFloatingComposer]);
  const [sourceLoadAttempt, setSourceLoadAttempt] = useState<{
    themeId: string | null;
    unavailable: boolean;
  } | null>(null);
  const pendingDeeplinkRef = useRef<{ requestId: string; name: string } | null>(null);
  const copySeqRef = useRef(0);
  const pendingCopyRef = useRef<{ requestId: string; successMessage: string } | null>(null);
  const [installedFonts, setInstalledFonts] = useState<InstalledFontEntry[]>([]);
  const [fontsLoading, setFontsLoading] = useState(() => isRunningInVsCodeWebview());
  const [activeEditorFont, setActiveEditorFont] = useState("");
  const [initialEditorFont, setInitialEditorFont] = useState<{
    rawFontFamily: string;
    hasExplicitSetting: boolean;
    activeFontFamily: string;
  } | null>(null);
  // Host-authoritative restore availability (persisted backup). null = older host/mock bridge.
  const [hostCanRestoreFont, setHostCanRestoreFont] = useState<boolean | null>(null);
  const fontSeqRef = useRef(0);
  const pendingFontRef = useRef<{
    requestId: string;
    family: string;
    isRestore: boolean;
    prevFont: string;
  } | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    store.start();
    const unsubscribeFonts = subscribeToInstalledFontsMessages((message) => {
      if (!mountedRef.current) return;
      setFontsLoading(false);
      if (!message.ok) return;
      setInstalledFonts(message.fonts);
      if (!pendingFontRef.current) {
        setActiveEditorFont(message.activeFontFamily);
      }
      if (typeof message.canRestoreOriginal === "boolean") {
        setHostCanRestoreFont(message.canRestoreOriginal);
      }
      setInitialEditorFont(
        (prev) =>
          prev ?? {
            rawFontFamily: message.rawFontFamily,
            hasExplicitSetting: message.hasExplicitSetting,
            activeFontFamily: message.activeFontFamily,
          },
      );
    });
    const unsubscribeCopyResults = subscribeToVsCodeBridgeResultMessages((message) => {
      if (message.type === "set-editor-font-result") {
        const pendingFont = pendingFontRef.current;
        if (!pendingFont || message.requestId !== pendingFont.requestId) return;
        pendingFontRef.current = null;
        if (message.ok) {
          const nextFamily =
            message.activeFontFamily ?? (pendingFont.isRestore ? "" : pendingFont.family);
          setActiveEditorFont(nextFamily);
          if (typeof message.canRestoreOriginal === "boolean") {
            setHostCanRestoreFont(message.canRestoreOriginal);
          }
          setStatusFeedback(
            message.hasWorkspaceOverride
              ? tx("font.workspaceOverride")
              : pendingFont.isRestore
                ? tx("font.restored")
                : tx("font.applied", { name: nextFamily || pendingFont.family }),
          );
        } else {
          setActiveEditorFont(pendingFont.prevFont);
          setStatusFeedback(tx("font.failed"));
        }
        return;
      }
      if (message.type !== "copy-text-result") return;
      const pending = pendingCopyRef.current;
      if (!pending || message.requestId !== pending.requestId) return;
      pendingCopyRef.current = null;
      if (message.ok) {
        setStatusFeedback(pending.successMessage);
      } else {
        setStatusFeedback(message.error ?? tx("state.hostUnknown"));
      }
    });
    const unsubscribeHostReverted = subscribeToHostRevertedMessages((message) => {
      if (!mountedRef.current) return;
      if (message.reverted !== false) {
        setStatusFeedback(tx("status.reverted"));
      }
    });
    if (isRunningInVsCodeWebview()) {
      listInstalledFonts();
    }
    return () => {
      mountedRef.current = false;
      pendingCopyRef.current = null;
      pendingFontRef.current = null;
      unsubscribeFonts();
      unsubscribeCopyResults();
      unsubscribeHostReverted();
      // React can replay the effect with the same store before unmounting it.
      // Disposing that store permanently disconnects the theme picker and Live.
      queueMicrotask(() => {
        if (!mountedRef.current) store.dispose();
      });
    };
  }, [store, tx]);

  useEffect(() => {
    if (!statusFeedback) return;
    const timeout = window.setTimeout(() => setStatusFeedback(null), 4_000);
    return () => window.clearTimeout(timeout);
  }, [statusFeedback]);

  // Pause live apply + invalidate applied ACK when switching Studio -> Packs while keeping Studio mounted
  useEffect(() => {
    if (prevActiveRef.current && !isActive) {
      store.pauseForViewSwitch();
    }
    prevActiveRef.current = isActive;
  }, [isActive, store]);

  const closeSourcePicker = useCallback(() => {
    setPickerOpen(false);
    sourceRegionRef.current
      ?.querySelector<HTMLButtonElement>('[data-testid="ext-source-trigger"]')
      ?.focus();
  }, []);

  useEffect(() => {
    if (!isActive || (!activeSheet && !pickerOpen && !composerFloating)) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented || event.key !== "Escape") return;
      event.preventDefault();
      if (pickerOpen) closeSourcePicker();
      else if (activeSheet) closeSheet();
      else if (composerFloating) closeFloatingComposer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    activeSheet,
    closeFloatingComposer,
    closeSheet,
    closeSourcePicker,
    composerFloating,
    isActive,
    pickerOpen,
  ]);

  const applyIncomingRecipe = useCallback(
    (recipeParam: string, commandId?: string, hostCommandId?: string) => {
      const markConsumed = () => {
        if (commandId) {
          onConsumeDeeplinkRecipe?.(commandId, hostCommandId);
        }
      };
      const next = parseEncodedRecipe(recipeParam);
      if (!next) {
        pendingDeeplinkRef.current = null;
        markConsumed();
        setStatusFeedback(tx("status.invalidRecipe"));
        return;
      }
      const nextTheme = makeTheme(next);
      const result = store.applyDeeplinkTheme(nextTheme, {
        onDispatched: (dispatched) => {
          if (!dispatched.queued) {
            markConsumed();
          }
          if (!mountedRef.current) return;
          if (dispatched.sent && dispatched.requestId) {
            pendingDeeplinkRef.current = {
              requestId: dispatched.requestId,
              name: nextTheme.name,
            };
            setStatusFeedback(tx("action.applying"));
          } else {
            pendingDeeplinkRef.current = null;
            setStatusFeedback(tx("state.hostUnknown"));
          }
        },
      });
      if (result.queued) {
        setStatusFeedback(tx("action.applying"));
      }
    },
    [onConsumeDeeplinkRecipe, store, tx],
  );

  useEffect(() => {
    if (!deeplinkRecipe) return;
    let active = true;
    queueMicrotask(() => {
      if (active) {
        applyIncomingRecipe(
          deeplinkRecipe.recipe,
          deeplinkRecipe.commandId,
          deeplinkRecipe.hostCommandId,
        );
      }
    });
    return () => {
      active = false;
    };
  }, [applyIncomingRecipe, deeplinkRecipe]);

  const editingTheme = state.editing.theme;
  const sourceTheme = state.source.theme;
  const sourceLabel = state.source.label ?? sourceTheme.name;
  const changedRoleSet = useMemo(
    () => new Set(state.editing.changedRoles),
    [state.editing.changedRoles],
  );
  const changedCount = state.editing.changedRoles.length;
  const composerPalette = useMemo(() => themeToComposerPalette(editingTheme), [editingTheme]);

  const cvdSimulatedTheme = useMemo(
    () =>
      colorBlindMode === "none"
        ? editingTheme
        : simulateColorBlindTheme(editingTheme, colorBlindMode),
    [colorBlindMode, editingTheme],
  );
  const previewTheme = useMemo(() => {
    if (compareMode === "edited") return withPaletteBase(cvdSimulatedTheme, sourceTheme);
    return colorBlindMode === "none"
      ? sourceTheme
      : simulateColorBlindTheme(sourceTheme, colorBlindMode);
  }, [colorBlindMode, compareMode, cvdSimulatedTheme, sourceTheme]);

  const {
    contrast: contrastPreview,
    pair: { theme: pairedPreviewTheme, appearance: targetAppearance, hasChanges: pairHasChanges },
  } = usePaletteToolPreviews(editingTheme, wcagTarget, lockedRoles);
  const contrastTheme = contrastPreview.theme;
  const failingFixes = contrastPreview.fixes;
  const contrastTools = describeContrastToolsState(contrastPreview, sharedT);
  const conflictReport = useMemo(() => checkSyntaxColorConflicts(editingTheme), [editingTheme]);
  const cvdReport = useMemo(
    () =>
      colorBlindMode === "none" ? null : analyzeColorBlindConflicts(editingTheme, colorBlindMode),
    [colorBlindMode, editingTheme],
  );
  const distinguishableSummary = useMemo(() => {
    const total = 45;
    const highs = cvdReport
      ? cvdReport.conflicts.filter((c) => c.severity === "high").length
      : conflictReport.conflicts.filter((c) => c.severity === "high").length;
    return `${Math.max(0, total - highs)} / ${total}`;
  }, [conflictReport.conflicts, cvdReport]);

  const pairedPreviewSwatches = useMemo(
    () => [
      pairedPreviewTheme.ui.background,
      pairedPreviewTheme.tokens.keyword.color,
      pairedPreviewTheme.tokens.function.color,
      pairedPreviewTheme.tokens.string.color,
      pairedPreviewTheme.tokens.number.color,
    ],
    [pairedPreviewTheme],
  );

  useEffect(() => {
    const syncDeeplinkResult = () => {
      const current = store.getState();

      // Reconcile pending deeplink apply ACK strictly from confirmed host apply-result.
      const pendingDeeplink = pendingDeeplinkRef.current;
      if (pendingDeeplink) {
        if (current.hostApply.lastAckedRequestId === pendingDeeplink.requestId) {
          pendingDeeplinkRef.current = null;
          setStatusFeedback(
            current.hostApply.status === "unchanged"
              ? tx("state.unchanged")
              : tx("status.applied", { name: pendingDeeplink.name }),
          );
        } else if (current.hostApply.pendingRequestId !== pendingDeeplink.requestId) {
          pendingDeeplinkRef.current = null;
          if (current.hostApply.status === "error" || current.hostApply.status === "unknown") {
            setStatusFeedback(
              current.hostApply.status === "unknown"
                ? tx("state.hostUnknown")
                : tx("state.notApplied"),
            );
          }
        }
      }
    };
    return store.subscribe(syncDeeplinkResult);
  }, [store, tx]);

  const requestPickerSource = useCallback(
    (themeId: string | null) => {
      const previous = store.getState().snapshotImport;
      closeSourcePicker();
      if (previous.status === "loading" && previous.pendingThemeId === themeId) return;
      const request =
        themeId === null
          ? store.requestActiveThemeSnapshot()
          : store.requestLoadInstalledTheme(themeId);
      setSourceLoadAttempt({ themeId, unavailable: request.requestId === undefined });
    },
    [closeSourcePicker, store],
  );

  const commitPickerItem = useCallback(
    (item: PickerItemModel) => {
      if (item.source === "installed") {
        // An active theme includes the user's customizations, not just the installed file.
        requestPickerSource(item.isHostActive ? null : item.id);
        return;
      }
      try {
        const parsed = parseVsCodeThemeValue(item.sampleValue, editingTheme);
        store.applyImportedSourceTheme(parsed, {
          label: item.label,
          id: item.id,
          kind: "sample",
        });
        setSourceLoadAttempt(null);
        closeSourcePicker();
      } catch {
        setStatusFeedback(tx("status.invalidRecipe"));
      }
    },
    [closeSourcePicker, editingTheme, requestPickerSource, store, tx],
  );

  const failedSourceLoad =
    sourceLoadAttempt && (sourceLoadAttempt.unavailable || state.snapshotImport.status === "error")
      ? sourceLoadAttempt
      : null;

  const copyWithHostAck = useCallback(
    (text: string, successMessage: string) => {
      copySeqRef.current += 1;
      const seq = copySeqRef.current;
      const requestId = `ext-copy-${seq}`;
      setStatusFeedback(null);
      if (isRunningInVsCodeWebview()) {
        pendingCopyRef.current = { requestId, successMessage };
        const sent = copyTextViaVsCode(text, requestId);
        if (!sent) {
          pendingCopyRef.current = null;
          setStatusFeedback(tx("state.hostUnknown"));
        }
        return;
      }
      const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
      if (clipboard && typeof clipboard.writeText === "function") {
        void clipboard
          .writeText(text)
          .then(() => {
            if (mountedRef.current && copySeqRef.current === seq) {
              setStatusFeedback(successMessage);
            }
          })
          .catch(() => {
            if (mountedRef.current && copySeqRef.current === seq) {
              setStatusFeedback(tx("state.hostUnknown"));
            }
          });
      } else {
        setStatusFeedback(tx("state.hostUnknown"));
      }
    },
    [tx],
  );

  const handleOpenFontMenu = useCallback(() => {
    if (!isRunningInVsCodeWebview()) return;
    if (installedFonts.length === 0 && !fontsLoading) {
      setFontsLoading(true);
      listInstalledFonts();
    }
  }, [fontsLoading, installedFonts.length]);

  const handleSelectEditorFont = useCallback(
    (family: string) => {
      const prevFont = activeEditorFont;
      setActiveEditorFont(family);
      if (!isRunningInVsCodeWebview()) return;
      fontSeqRef.current += 1;
      const requestId = `ext-font-${fontSeqRef.current}`;
      pendingFontRef.current = { requestId, family, isRestore: false, prevFont };
      const sent = setEditorFont(family, requestId);
      if (!sent) {
        pendingFontRef.current = null;
        setActiveEditorFont(prevFont);
        setStatusFeedback(tx("font.failed"));
      }
    },
    [activeEditorFont, tx],
  );

  const handleRestoreEditorFont = useCallback(() => {
    // A host with a persisted backup restores the exact pre-Huefy User value itself, even
    // after a panel reopen or restart, so the webview never guesses the original then.
    const hostAuthoritative = hostCanRestoreFont !== null;
    if (!initialEditorFont && !hostAuthoritative) return;
    const prevFont = activeEditorFont;
    const legacyFamily = initialEditorFont?.activeFontFamily ?? "";
    if (!hostAuthoritative) setActiveEditorFont(legacyFamily);
    if (!isRunningInVsCodeWebview()) return;
    fontSeqRef.current += 1;
    const requestId = `ext-font-${fontSeqRef.current}`;
    pendingFontRef.current = {
      requestId,
      family: legacyFamily,
      isRestore: true,
      prevFont,
    };
    const sent = setEditorFont(
      initialEditorFont?.hasExplicitSetting ? initialEditorFont.rawFontFamily : "",
      requestId,
      { restoreRaw: true },
    );
    if (!sent) {
      pendingFontRef.current = null;
      setActiveEditorFont(prevFont);
      setStatusFeedback(tx("font.failed"));
    }
  }, [activeEditorFont, hostCanRestoreFont, initialEditorFont, tx]);

  const canRestoreEditorFont =
    hostCanRestoreFont ??
    Boolean(
      initialEditorFont &&
      activeEditorFont.trim().toLowerCase() !==
        initialEditorFont.activeFontFamily.trim().toLowerCase(),
    );

  const showFontSwitcher = isRunningInVsCodeWebview() || installedFonts.length > 0;

  const handleExportDraftJson = () => {
    copyWithHostAck(store.exportDraftJson(), tx("status.draftJsonCopied"));
  };

  const handleCopySettings = () => {
    copyWithHostAck(buildSettingsSnippet(editingTheme), sharedT("toast.snippetCopied"));
  };

  const handleCopyThemeJson = () => {
    copyWithHostAck(
      JSON.stringify(buildVsCodeThemeJson(editingTheme), null, 2),
      sharedT("composer.paletteJsonCopied"),
    );
  };

  const studioStatus = presentExtensionStudioStatus(
    {
      draft: state.draftPersistence,
      host: state.hostApply,
      changedCount,
      hasVariants: state.savedVariants.length > 0,
      hasSessionEdits: state.editGeneration > 0,
    },
    tx,
  );
  const { recovery } = studioStatus;

  const handleRecovery = () => {
    switch (recovery?.action) {
      case "dismissDraftError":
        store.dismissPersistenceError();
        break;
      case "retryDraft":
        store.retryPersistence();
        break;
      case "retryHost":
        store.retryHostAction();
        break;
    }
  };

  const formatRoleName = (role: string) => {
    if (role === "foreground") return tx("ui.foreground");
    if (role === "background") return tx("ui.background");
    if ((tokenKeys as readonly string[]).includes(role)) {
      return translateShared(locale, tokenMessageKey(role as TokenKey));
    }
    return role;
  };

  const requestPickerThemes = () => {
    const { status } = store.getState().installedThemes;
    if (status === "idle" || status === "error") store.requestInstalledThemes();
  };

  const dockActionButtons = (
    <>
      <Button
        variant="secondary"
        size="sm"
        className={`${styles.liveFixedBtn} ${
          state.hostApply.liveEnabled ? styles.liveFixedBtnOn : ""
        }`}
        aria-pressed={state.hostApply.liveEnabled}
        disabled={studioStatus.busy}
        onClick={() => store.setLiveEnabled(!state.hostApply.liveEnabled)}
      >
        <span
          className={`${styles.liveSwitchTrack} ${
            state.hostApply.liveEnabled ? styles.liveSwitchTrackOn : ""
          }`}
          aria-hidden="true"
        >
          <span className={styles.liveSwitchThumb} />
        </span>
        <span>{studioStatus.live.actionLabel}</span>
      </Button>
      <Button
        variant="secondary"
        size="sm"
        className={styles.secondaryAction}
        disabled={studioStatus.busy}
        title={tx("action.revertHint")}
        onClick={() => store.revertHostTheme()}
      >
        {studioStatus.revertLabel}
      </Button>
      <Button
        variant="primary"
        size="sm"
        className={styles.primaryAction}
        disabled={studioStatus.busy}
        onClick={() => {
          const result = store.applyExplicit();
          if (!result.sent && result.reason === "no-changes") {
            setStatusFeedback(tx("status.noChangesToApply"));
          }
        }}
      >
        <span>{studioStatus.applyLabel}</span>
      </Button>
    </>
  );

  const renderFineTuneRow = ({ kind, key }: FineTuneRole, label: string) => {
    const isToken = kind === "token";
    const hex = isToken ? editingTheme.tokens[key].color : editingTheme.ui[key];
    const isMod = isToken ? changedRoleSet.has(`token.${key}`) : changedRoleSet.has(`ui.${key}`);
    const ratio =
      isToken || key === "foreground" ? getContrastRatio(hex, editingTheme.ui.background) : null;
    const fails = ratio !== null && ratio < 4.5;
    const isAaa = ratio !== null && ratio >= 7.0;
    const commitColor = (next: string) => {
      if (isToken) store.setTokenColor(key, next);
      else store.setUiColor(key, next);
    };
    return (
      <div
        key={key}
        className={`${styles.roleRow} ${activeRoleKey === key ? styles.roleRowActive : ""}`}
      >
        <FineTuneHexField
          label={label}
          hexAriaLabel={sharedT("composer.hexValue", { role: label })}
          pickerAriaLabel={sharedT("composer.colorPicker", { role: label })}
          color={hex}
          hexValidationMessage={tx("error.hexFormat")}
          onCommitColor={commitColor}
          className={styles.roleSwatchField}
          controlsClassName={styles.roleFieldControls}
          colorClassName={styles.roleSwatchColor}
          hexClassName={styles.roleHexInput}
          labelClassName={styles.srOnly}
          middleSlot={
            <Button
              variant="ghost"
              size="sm"
              className={styles.roleName}
              aria-pressed={activeRoleKey === key}
              onClick={() => setActiveRoleKey(key)}
            >
              <span>{label}</span>
              {isMod ? <span className={styles.modifiedDot} /> : null}
            </Button>
          }
        />
        <span className={styles.roleCrGroup}>
          {ratio !== null ? (
            <>
              <span className={`${styles.roleCr} ${fails ? styles.roleCrFail : ""}`}>
                {formatContrastRatio(ratio)}
              </span>
              <span
                className={`${styles.roleGrade} ${fails ? styles.roleGradeFail : styles.roleGradePass}`}
              >
                {fails ? "Fail" : isAaa ? "AAA" : "AA"}
              </span>
            </>
          ) : null}
        </span>
        {isMod ? (
          <Button
            variant="ghost"
            size="sm"
            className={styles.roleResetBtn}
            aria-label={tx("a11y.resetRole", { label })}
            onClick={(event) => {
              event.stopPropagation();
              commitColor(isToken ? sourceTheme.tokens[key].color : sourceTheme.ui[key]);
            }}
          >
            ↺
          </Button>
        ) : (
          <span className={styles.roleResetSpacer} aria-hidden="true" />
        )}
      </div>
    );
  };

  return (
    <div
      className={`${styles.studio} ${composerFloating ? styles.studioComposerFloating : ""}`}
      data-route="extension-studio"
      data-composer-layout={composerFloating ? "side" : "dock"}
    >
      {/* Unified 56px Extension Header */}
      <header ref={toolbarRef} className={styles.toolbar} aria-label={tx("toolbar.aria")}>
        <div ref={sourceRegionRef} className={styles.toolbarLeft}>
          {navigation ? (
            <>
              {navigation}
              <span className={styles.brandDivider} aria-hidden="true" />
            </>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            className={`${styles.baseTrigger} ${pickerOpen ? styles.baseTriggerOpen : ""}`}
            aria-expanded={pickerOpen}
            aria-haspopup="dialog"
            aria-busy={state.snapshotImport.status === "loading" || undefined}
            data-testid="ext-source-trigger"
            onClick={() => {
              const next = !pickerOpen;
              setPickerOpen(next);
              if (next && pickerTab === "installed") requestPickerThemes();
            }}
          >
            <strong className={styles.baseName}>{sourceLabel}</strong>
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <path
                d="M2.2 3.8 5 6.6l2.8-2.8"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </Button>
        </div>

        <div className={styles.toolbarRight}>
          {/* Compact 4-state sync bar */}
          <div className={styles.statusCluster} role="status" aria-live="polite">
            <span className={`${styles.statusItem} ${styles.statusSourceItem}`}>
              <span className={styles.statusKicker}>{tx("state.sourcePrefix")}</span>
              <strong>{sourceLabel}</strong>
            </span>
            <span className={`${styles.statusSep} ${styles.statusSourceItem}`} aria-hidden="true">
              ›
            </span>
            <span
              className={`${styles.statusItem} ${
                studioStatus.draft.danger ? styles.statusDanger : ""
              }`}
            >
              <span
                className={`${styles.stateDot} ${
                  studioStatus.draft.danger ? styles.dotDanger : styles.dotNeutral
                }`}
                aria-hidden="true"
              />
              <span className={styles.statusKicker}>{tx("state.draftLabel")}</span>
              <span className={styles.statusValue}>{studioStatus.draft.text}</span>
            </span>
            <span className={styles.statusSep} aria-hidden="true">
              ›
            </span>
            <span
              className={`${styles.statusItem} ${
                studioStatus.applied.danger ? styles.statusDanger : ""
              }`}
            >
              <span
                className={`${styles.stateDot} ${
                  studioStatus.applied.danger ? styles.dotDanger : styles.dotNeutral
                }`}
                aria-hidden="true"
              />
              <span className={styles.statusKicker}>{tx("state.appliedLabel")}</span>
              <span className={styles.statusValue}>{studioStatus.applied.text}</span>
            </span>
            <span className={styles.statusSep} aria-hidden="true">
              ›
            </span>
            <span className={styles.statusItem}>
              <span
                className={`${styles.stateDot} ${
                  state.hostApply.liveEnabled ? styles.dotLive : styles.dotHollow
                }`}
                aria-hidden="true"
              />
              <span className={styles.statusKicker}>{tx("state.liveLabel")}</span>
              <span className={styles.statusValue}>{studioStatus.live.summaryLabel}</span>
            </span>
          </div>

          <div className={styles.history}>
            <HistoryButtons
              t={sharedT}
              canUndo={state.canUndo}
              canRedo={state.canRedo}
              onUndo={undo}
              onRedo={redo}
              className={styles.historyButton}
            />
          </div>
          <div
            className={styles.abSegmented}
            role="group"
            aria-label={sharedT("studio.compareAria")}
          >
            <Button
              variant="ghost"
              size="sm"
              className={`${styles.abBtn} ${compareMode === "original" ? styles.abBtnActive : ""}`}
              aria-pressed={compareMode === "original"}
              onClick={() => setCompareMode("original")}
            >
              {sharedT("studio.original")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className={`${styles.abBtn} ${styles.abBtnEdited} ${
                compareMode === "edited" ? styles.abBtnActive : ""
              }`}
              aria-pressed={compareMode === "edited"}
              onClick={() => setCompareMode("edited")}
            >
              <span>{sharedT("studio.edited")}</span>
              {changedCount > 0 ? <span className={styles.abBadge}>{changedCount}</span> : null}
            </Button>
          </div>
          {changedCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className={styles.abBtn}
              title={sharedT("composer.discardChanges")}
              onClick={() => store.resetEditingToSource()}
            >
              {tx("action.resetDraft")}
            </Button>
          )}
        </div>
      </header>

      {pickerOpen ? (
        <ExtensionSourcePicker
          isActive={isActive}
          installedThemes={state.installedThemes}
          sourceId={state.source.id}
          tab={pickerTab}
          setTab={setPickerTab}
          locale={locale}
          tx={tx}
          onClose={closeSourcePicker}
          onRequestThemes={requestPickerThemes}
          onUseActive={() => requestPickerSource(null)}
          onCommit={commitPickerItem}
        />
      ) : null}

      {failedSourceLoad ? (
        <div className={styles.errorBanner} role="alert" data-testid="ext-source-load-alert">
          <span className={styles.errorBannerText}>{tx("picker.failedSource")}</span>
          <div className={styles.errorBannerActions}>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => requestPickerSource(failedSourceLoad.themeId)}
            >
              {tx("action.retry")}
            </Button>
          </div>
        </div>
      ) : null}

      {state.hostApply.mismatch && !recovery ? (
        <div className={styles.errorBanner} role="alert" data-testid="ext-host-mismatch-alert">
          <span className={styles.errorBannerText}>
            {state.hostApply.mismatch.activeHostThemeLabel
              ? tx("banner.hostThemeMismatch", {
                  activeTheme: state.hostApply.mismatch.activeHostThemeLabel,
                  sourceTheme: state.hostApply.mismatch.sourceLabel,
                })
              : tx("banner.hostThemeUnknown", {
                  sourceTheme: state.hostApply.mismatch.sourceLabel,
                })}
          </span>
          <div className={styles.errorBannerActions}>
            <Button
              variant="secondary"
              size="sm"
              disabled={studioStatus.busy}
              onClick={() => {
                store.applyExplicit({ forceFullPreview: true });
              }}
            >
              {tx("action.applyFullPreview")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={studioStatus.busy}
              onClick={() => requestPickerSource(null)}
            >
              {tx("picker.useActiveTheme")}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Non-blocking single-sentence error banner — preview flex-shrinks cleanly beneath it */}
      {recovery ? (
        <div className={styles.errorBanner} role="alert">
          <span className={styles.errorBannerText}>{recovery.message}</span>
          <div className={styles.errorBannerActions}>
            <Button variant="secondary" size="sm" onClick={handleRecovery}>
              {recovery.action === "dismissDraftError" ? tx("action.dismiss") : tx("action.retry")}
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportDraftJson}>
              {tx("action.exportJson")}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Main flex workspace: switches cleanly to 2-column split when right panel is open */}
      <div className={styles.stageArea}>
        <div className={styles.workspace}>
          <CodePreviewCanvas
            theme={previewTheme}
            onSelectToken={setActiveRoleKey}
            previewAriaLabel={tx("preview.aria")}
            terminalTabLabel={sharedT("export.category.terminal")}
            terminalPreviewAriaLabel={sharedT("preview.terminalTitle")}
            viewTabsAriaLabel={sharedT("preview.shell.viewTabsAria")}
            fontFamily={activeEditorFont}
            fontControl={
              showFontSwitcher ? (
                <ExtensionFontSwitcher
                  fonts={installedFonts}
                  activeFont={activeEditorFont}
                  loading={fontsLoading}
                  canRestoreOriginal={canRestoreEditorFont}
                  label={tx("font.switcherLabel")}
                  defaultLabel={tx("font.defaultLabel")}
                  loadingLabel={tx("font.loading")}
                  emptyLabel={tx("font.empty")}
                  searchPlaceholder={tx("font.searchPlaceholder")}
                  restoreLabel={tx("font.restoreOriginal")}
                  avoidBottomRef={composerFloating ? undefined : dockRailRef}
                  onOpen={handleOpenFontMenu}
                  onSelectFont={handleSelectEditorFont}
                  onRestoreOriginal={handleRestoreEditorFont}
                />
              ) : null
            }
          />
        </div>

        {/* Floating Bottom Capsule Dock / Right Vertical Composer Panel */}
        <div ref={dockMountRef} className={styles.dockMount} aria-busy={studioStatus.busy}>
          <ColorComposer
            variant="extension"
            openFloatingControls
            floatingControlsOpen={composerFloating}
            onCloseFloatingControls={closeFloatingComposer}
            shortcutsEnabled={isActive && !pickerOpen}
            displayNameOverride={editingTheme.name}
            subtitle={
              changedRoleSet.size > 0
                ? sharedT(
                    changedRoleSet.size === 1
                      ? "composer.fromBaseEditedOne"
                      : "composer.fromBaseEdited",
                    {
                      name: sourceLabel,
                      count: changedRoleSet.size,
                    },
                  )
                : sharedT("composer.fromBase", { name: sourceLabel })
            }
            items={[]}
            paletteOverride={composerPalette}
            originalPalette={
              compareMode === "original" ? themeToComposerPalette(sourceTheme) : undefined
            }
            activeRoleKey={activeRoleKey}
            onSelectRole={setActiveRoleKey}
            onLockedRolesChange={setLockedRoles}
            onPreviewPalette={store.previewPalette}
            onCommitThemePreview={store.commitPalettePreview}
            customActionsSlot={dockActionButtons}
            showShowcaseActions={false}
            t={sharedT}
          />
        </div>
      </div>

      {/* Floating tool rail and non-modal dock sheets */}
      <div className={styles.dockTools}>
        {activeSheet ? (
          <div
            ref={sheetRegionRef}
            id={sheetId}
            className={styles.dockSheet}
            role="region"
            aria-label={
              activeSheet === "finetune"
                ? tx("sheet.fineTune")
                : activeSheet === "tools"
                  ? tx("sheet.tools")
                  : tx("sheet.export")
            }
          >
            <div className={styles.dockSheetHead}>
              <span className={styles.dockSheetTitle}>
                {activeSheet === "finetune"
                  ? tx("sheet.fineTune")
                  : activeSheet === "tools"
                    ? tx("sheet.tools")
                    : tx("sheet.export")}
                {activeSheet === "export" && changedCount > 0 && ` · ${sharedT("studio.edited")}`}
              </span>
              <div className={styles.dockSheetHeadRight}>
                <Button
                  variant="ghost"
                  size="sm"
                  className={styles.dockSheetClose}
                  aria-label={sharedT("dock.closePanel")}
                  onClick={closeSheet}
                >
                  ×
                </Button>
              </div>
            </div>

            <div ref={sheetBodyRef} className={styles.dockSheetBody}>
              {activeSheet === "finetune" ? (
                <div className={styles.finetuneCols}>
                  <section className={styles.finetuneGroup}>
                    <span className={styles.kicker}>{sharedT("studio.groupEditor")}</span>
                    <div className={styles.finetuneList}>
                      {EDITOR_ROLES.map(({ key, labelKey }) =>
                        renderFineTuneRow({ kind: "ui", key }, tx(labelKey)),
                      )}
                    </div>
                  </section>

                  <section className={`${styles.finetuneGroup} ${styles.sheetColDivider}`}>
                    <span className={styles.kicker}>{sharedT("studio.groupSyntax")}</span>
                    <div className={styles.finetuneList}>
                      {SYNTAX_COL_1.map((key) =>
                        renderFineTuneRow({ kind: "token", key }, sharedT(tokenMessageKey(key))),
                      )}
                    </div>
                  </section>

                  <section className={`${styles.finetuneGroup} ${styles.sheetColDivider}`}>
                    <span className={styles.kicker} aria-hidden="true">
                      &nbsp;
                    </span>
                    <div className={styles.finetuneList}>
                      {SYNTAX_COL_2.map((key) =>
                        renderFineTuneRow({ kind: "token", key }, sharedT(tokenMessageKey(key))),
                      )}
                    </div>
                  </section>
                </div>
              ) : null}

              {activeSheet === "tools" ? (
                <div className={styles.toolsGrid}>
                  <section className={styles.toolsCol}>
                    <div className={styles.toolsHead}>
                      <span className={styles.kicker}>{sharedT("studio.toolsContrastTitle")}</span>
                      <div className={styles.toolsSeg}>
                        {(["AA", "AAA"] as const).map((level) => (
                          <Button
                            key={level}
                            variant="ghost"
                            size="sm"
                            className={`${styles.toolsSegBtn} ${
                              wcagTarget === level ? styles.toolsSegBtnActive : ""
                            }`}
                            aria-pressed={wcagTarget === level}
                            onClick={() => setWcagTarget(level)}
                          >
                            {level === "AA" ? "AA 4.5" : "AAA 7.0"}
                          </Button>
                        ))}
                      </div>
                    </div>
                    <div className={styles.toolsList}>
                      {failingFixes.slice(0, 3).map((fix) => (
                        <div key={fix.role} className={styles.toolsRow}>
                          <span className={styles.toolsRowLead}>
                            <span
                              className={styles.toolsMiniSwatch}
                              style={{ "--swatch-color": fix.beforeHex } as CSSProperties}
                              aria-hidden="true"
                            />
                            <span aria-hidden="true">→</span>
                            <span
                              className={styles.toolsMiniSwatch}
                              style={{ "--swatch-color": fix.afterHex } as CSSProperties}
                              aria-hidden="true"
                            />
                            <span>{formatRoleName(fix.role)}</span>
                          </span>
                          <span className={styles.toolsDiff}>
                            <span className={styles.roleCrFail}>
                              {formatContrastRatio(fix.beforeRatio, fix.targetRatio)}
                            </span>
                            <span aria-hidden="true">→</span>
                            <span className={fix.passes ? undefined : styles.roleCrFail}>
                              {formatContrastRatio(fix.afterRatio, fix.targetRatio)}
                            </span>
                          </span>
                        </div>
                      ))}
                      {contrastTools.statusMessage ? (
                        <p
                          className={`${styles.toolsMuted} ${
                            contrastTools.statusTone === "fail" ? styles.roleCrFail : ""
                          }`}
                          role="status"
                        >
                          {contrastTools.statusMessage}
                        </p>
                      ) : null}
                    </div>
                    <div className={styles.toolsBtnRow}>
                      <Button
                        variant="primary"
                        size="sm"
                        className={styles.toolsPrimaryBtn}
                        disabled={!contrastTools.canApply}
                        onClick={() => {
                          if (contrastTools.canApply) store.setEditingTheme(contrastTheme);
                        }}
                      >
                        {contrastTools.buttonLabel}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        className={styles.toolsSecondaryBtn}
                        disabled={!state.editing.hasChangesFromSource}
                        onClick={() => store.resetEditingToSource()}
                      >
                        {sharedT("action.reset")}
                      </Button>
                    </div>
                  </section>

                  <section className={`${styles.toolsCol} ${styles.sheetColDivider}`}>
                    <div className={styles.toolsHead}>
                      <span className={styles.kicker}>
                        {sharedT("studio.toolsSeparationTitle")}
                      </span>
                    </div>
                    <div className={styles.toolsList}>
                      {conflictReport.conflicts.length === 0 ? (
                        <div className={styles.toolsRow}>
                          <span>{sharedT("studio.toolsAllPairs")}</span>
                          <span className={styles.toolsMuted}>{sharedT("studio.toolsClear")}</span>
                        </div>
                      ) : (
                        conflictReport.conflicts.slice(0, 2).map((conflict) => (
                          <div
                            key={`${conflict.roleA}-${conflict.roleB}`}
                            className={styles.toolsRow}
                            title={sharedT("studio.oklabDistance", {
                              distance: conflict.distance.toFixed(2),
                            })}
                          >
                            <span>
                              {formatRoleName(conflict.roleA)} / {formatRoleName(conflict.roleB)}
                            </span>
                            <span className={styles.toolsWarnBadge}>
                              {sharedT("studio.toolsClose")}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                    <div className={styles.pairRow}>
                      <span className={styles.pairPreviewPill} aria-hidden="true">
                        {pairedPreviewSwatches.map((color, idx) => (
                          <span
                            key={`pair-${idx}`}
                            className={styles.pairSwatchDot}
                            style={{ "--swatch-color": color } as CSSProperties}
                          />
                        ))}
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        className={styles.toolsSecondaryBtn}
                        disabled={!pairHasChanges}
                        onClick={() => {
                          if (pairHasChanges) store.setEditingTheme(pairedPreviewTheme);
                        }}
                      >
                        {targetAppearance === "light"
                          ? sharedT("studio.toolsGenerateLight")
                          : sharedT("studio.toolsGenerateDark")}
                      </Button>
                    </div>
                  </section>

                  <section className={`${styles.toolsCol} ${styles.sheetColDivider}`}>
                    <div className={styles.toolsHead}>
                      <span className={styles.kicker}>
                        {sharedT("studio.toolsColorblindTitle")}
                      </span>
                    </div>
                    <div className={styles.cvdGrid}>
                      {CVD_MODES.map(({ mode, labelKey }) => (
                        <Button
                          key={mode}
                          variant="ghost"
                          size="sm"
                          className={`${styles.cvdBtn} ${
                            colorBlindMode === mode ? styles.cvdBtnActive : ""
                          }`}
                          aria-pressed={colorBlindMode === mode}
                          onClick={() => setColorBlindMode(mode)}
                        >
                          {sharedT(labelKey)}
                        </Button>
                      ))}
                    </div>
                    <div className={styles.cvdStrip} aria-hidden="true">
                      {tokenKeys.map((key) => (
                        <span
                          key={`cvd-${key}`}
                          className={styles.cvdStripCell}
                          style={
                            {
                              "--swatch-color": cvdSimulatedTheme.tokens[key].color,
                            } as CSSProperties
                          }
                        />
                      ))}
                    </div>
                    <div className={styles.cvdFoot}>
                      <span>{sharedT("studio.toolsDistinguishable")}</span>
                      <strong>{distinguishableSummary}</strong>
                    </div>
                  </section>
                </div>
              ) : null}

              {activeSheet === "export" ? (
                <div className={styles.exportSheet}>
                  <section className={styles.exportCol}>
                    <span className={styles.kicker}>{tx("sheet.export")}</span>
                    <div className={styles.exportBtnList}>
                      <Button
                        variant="secondary"
                        size="sm"
                        className={styles.toolsSecondaryBtn}
                        onClick={handleCopySettings}
                      >
                        {sharedT("export.primary.settings")}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        className={styles.toolsSecondaryBtn}
                        onClick={handleCopyThemeJson}
                      >
                        {sharedT("composer.copyPalette")}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        className={styles.toolsSecondaryBtn}
                        onClick={handleExportDraftJson}
                      >
                        {tx("action.exportJson")}
                      </Button>
                    </div>
                  </section>

                  <section className={`${styles.exportCol} ${styles.sheetColDivider}`}>
                    <div className={styles.toolsHead}>
                      <span className={styles.kicker}>{tx("variants.title")}</span>
                      <Button
                        variant="secondary"
                        size="sm"
                        className={styles.toolsSecondaryBtn}
                        disabled={state.savedVariants.length >= MAX_STUDIO_SAVED_VARIANTS}
                        onClick={() =>
                          store.saveVariant(nextVariantName(editingTheme.name, state.savedVariants))
                        }
                      >
                        {tx("variants.save")}
                      </Button>
                    </div>
                    {state.savedVariants.length === 0 ? (
                      <p className={styles.toolsMuted}>{tx("variants.empty")}</p>
                    ) : (
                      <div className={styles.variantList}>
                        {state.savedVariants.map((variant) => (
                          <div key={variant.id} className={styles.variantRow}>
                            <Button
                              variant="ghost"
                              size="sm"
                              className={styles.variantLoadBtn}
                              onClick={() => store.loadVariant(variant.id)}
                            >
                              {variant.name}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={tx("a11y.removeVariant", { name: variant.name })}
                              onClick={() => store.removeVariant(variant.id)}
                            >
                              ×
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        <div
          ref={dockRailRef}
          className={styles.dockRail}
          role="toolbar"
          aria-label={sharedT("dock.toolsAria")}
        >
          {(
            [
              ["finetune", tx("sheet.fineTune")],
              ["tools", tx("sheet.tools")],
              ["export", tx("sheet.export")],
            ] as const
          ).map(([id, label]) => (
            <Button
              key={id}
              variant="ghost"
              size="sm"
              aria-expanded={activeSheet === id}
              aria-controls={activeSheet === id ? sheetId : undefined}
              className={`${styles.railBtn} ${activeSheet === id ? styles.railBtnActive : ""}`}
              onClick={(event) => {
                dismissFloatingComposer();
                if (activeSheet === id) closeSheet();
                else openSheet(id, event.currentTarget, event.detail === 0);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      <Toast
        message={statusFeedback ?? ""}
        visible={statusFeedback !== null}
        className={styles.srToast}
      />
    </div>
  );
}
