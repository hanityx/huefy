import { useCallback, useMemo, useState, useSyncExternalStore, type RefObject } from "react";
import {
  simulateColorBlindTheme,
  type ColorBlindMode,
  type WcagTargetLevel,
} from "@/shared/domain/colorEngine";
import { recipeToTheme, type RecipeRole } from "@/shared/domain/themeRecipe";
import {
  createStudioDraftStore,
  type StudioDraftState,
  type StudioDraftStore,
} from "@/extension/drafts/studioDraftStore";
import { buildSettingsSnippet, buildVsCodeThemeJson } from "@/shared/infra/vscode";
import { parseVsCodeThemeValue } from "@/shared/infra/vscodeParser";
import { translate as translateShared, type Locale, type MessageKey } from "@/shared/model/i18n";
import { withLockedRoles, withPaletteBase, type Theme } from "@/shared/model/models";
import {
  loadExtensionStudioLocale,
  translateExtensionStudio,
  type ExtensionStudioCopyKey,
} from "@/extension/extensionStudioCopy";
import type { PickerItemModel, PickerTab } from "../extensionSourceModel";
import { presentExtensionStudioStatus } from "../extensionStudioStatus";
import { DEFAULT_EXTENSION_RECIPE, type StudioTranslate } from "./studioConstants";

export function useExtensionStudioState(draftStore?: StudioDraftStore) {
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
        initialTheme: recipeToTheme(DEFAULT_EXTENSION_RECIPE),
        onRevert: (reverted) =>
          setStatusFeedback(tx(reverted ? "status.reverted" : "status.nothingToRevert")),
        initialSourceLabel: DEFAULT_EXTENSION_RECIPE.name ?? "Huefy Graphite",
      }),
  );
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);

  const [compareMode, setCompareMode] = useState<"edited" | "original">("edited");
  const [activeRoleKey, setActiveRoleKey] = useState<RecipeRole | null>(null);
  const [wcagTarget, setWcagTarget] = useState<WcagTargetLevel>("AA");
  const [colorBlindMode, setColorBlindMode] = useState<ColorBlindMode>("none");

  const undo = useCallback(() => {
    if (store.undo().changed) setCompareMode("edited");
  }, [store]);
  const redo = useCallback(() => {
    if (store.redo().changed) setCompareMode("edited");
  }, [store]);

  const editingTheme = state.editing.theme;
  const sourceTheme = state.source.theme;
  const sourceLabel = state.source.label ?? sourceTheme.name;
  const changedRoleSet = useMemo(
    () => new Set(state.editing.changedRoles),
    [state.editing.changedRoles],
  );
  const changedCount = state.editing.changedRoles.length;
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

  const handleRecovery = useCallback(() => {
    const action = studioStatus.recovery?.action;
    if (action === "dismissDraftError") store.dismissPersistenceError();
    else if (action === "retryDraft") store.retryPersistence();
    else if (action === "retryHost") store.retryHostAction();
  }, [store, studioStatus.recovery?.action]);

  return {
    locale,
    tx,
    sharedT,
    statusFeedback,
    setStatusFeedback,
    store,
    state,
    compareMode,
    setCompareMode,
    activeRoleKey,
    setActiveRoleKey,
    wcagTarget,
    setWcagTarget,
    colorBlindMode,
    setColorBlindMode,
    undo,
    redo,
    editingTheme,
    sourceTheme,
    sourceLabel,
    changedRoleSet,
    changedCount,
    cvdSimulatedTheme,
    previewTheme,
    studioStatus,
    handleRecovery,
  };
}

export function useExtensionSourcePicker({
  store,
  snapshotStatus,
  editingTheme,
  sourceRegionRef,
  tx,
  setStatusFeedback,
}: {
  store: StudioDraftStore;
  snapshotStatus: StudioDraftState["snapshotImport"]["status"];
  editingTheme: Theme;
  sourceRegionRef: RefObject<HTMLDivElement | null>;
  tx: StudioTranslate;
  setStatusFeedback: (message: string | null) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<PickerTab>("installed");
  const [sourceLoadAttempt, setSourceLoadAttempt] = useState<{
    themeId: string | null;
    unavailable: boolean;
  } | null>(null);

  const closeSourcePicker = useCallback(() => {
    setPickerOpen(false);
    sourceRegionRef.current
      ?.querySelector<HTMLButtonElement>('[data-testid="ext-source-trigger"]')
      ?.focus();
  }, [sourceRegionRef]);

  const requestPickerThemes = useCallback(() => {
    const { status } = store.getState().installedThemes;
    if (status === "idle" || status === "error") store.requestInstalledThemes();
  }, [store]);

  const togglePicker = useCallback(() => {
    const next = !pickerOpen;
    setPickerOpen(next);
    if (next && pickerTab === "installed") requestPickerThemes();
  }, [pickerOpen, pickerTab, requestPickerThemes]);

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
        const parsed = parseVsCodeThemeValue(item.sampleValue, withLockedRoles(editingTheme, []));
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
    [closeSourcePicker, editingTheme, requestPickerSource, setStatusFeedback, store, tx],
  );

  const failedSourceLoad =
    sourceLoadAttempt && (sourceLoadAttempt.unavailable || snapshotStatus === "error")
      ? sourceLoadAttempt
      : null;

  return {
    pickerOpen,
    setPickerOpen,
    pickerTab,
    setPickerTab,
    failedSourceLoad,
    closeSourcePicker,
    requestPickerThemes,
    togglePicker,
    requestPickerSource,
    commitPickerItem,
  };
}

export function buildExportHandlers({
  store,
  editingTheme,
  tx,
  sharedT,
  copyWithHostAck,
}: {
  store: StudioDraftStore;
  editingTheme: Theme;
  tx: StudioTranslate;
  sharedT: (key: MessageKey, params?: Record<string, string | number>) => string;
  copyWithHostAck: (text: string, successMessage: string) => void;
}) {
  return {
    handleExportDraftJson: () =>
      copyWithHostAck(store.exportDraftJson(), tx("status.draftJsonCopied")),
    handleCopySettings: () =>
      copyWithHostAck(buildSettingsSnippet(editingTheme), sharedT("toast.snippetCopied")),
    handleCopyThemeJson: () =>
      copyWithHostAck(
        JSON.stringify(buildVsCodeThemeJson(editingTheme), null, 2),
        sharedT("composer.paletteJsonCopied"),
      ),
  };
}
