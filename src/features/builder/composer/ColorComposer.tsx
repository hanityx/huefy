import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/shared/ui";
import { buildVsCodeApplyDeeplink } from "@/shared/infra/vscodeDeeplink";
import type { ThemeAppearance } from "@/shared/model/models";
import { ColorComposerActions } from "@/features/builder/composer/ColorComposerActions";
import { HueOrb } from "@/features/builder/composer/HueOrb";
import type { ColorComposerProps } from "@/features/builder/composer/ColorComposer.types";
import { useComposerPalette } from "./useComposerPalette";
import { buildComposerRecipe } from "@/features/builder/composer/colorComposerRecipe";
import { composerClass, composerClasses } from "@/features/builder/composer/colorComposerStyles";
import { getComposerDisplayName } from "@/features/builder/composer/colorComposerDisplayName";
import { getQuickSwatches } from "@/features/builder/composer/colorComposerLogic";
import {
  copyTextToClipboard,
  useColorComposerShortcuts,
} from "@/features/builder/composer/colorComposerShortcuts";
import { buildComposerCssVars, deriveComposerRoleState } from "./composerDerivedState";
import { useComposerWheelControl } from "./useComposerWheelControl";
import {
  createComposerEditHandlers,
  useComposerSessionEffects,
  useMountedRef,
  useTransientToast,
  useWcagMilestonePulse,
} from "./useComposerSessionEffects";
import { ComposerHeader } from "./ComposerHeader";
import { ComposerActiveRoleMeta, ComposerLockIcon } from "./ComposerActiveRoleMeta";
import {
  ComposerCandidateDeck,
  ComposerRoleChips,
  ComposerTuneSliders,
} from "./ComposerPaletteControls";
import { ComposerInlineControls } from "./ComposerInlineControls";

const renderSwatch = (color: string, key?: string) =>
  key !== undefined ? (
    <i key={key} style={{ background: color }} />
  ) : (
    <i style={{ background: color }} />
  );

export function ColorComposer(props: ColorComposerProps) {
  const {
    items,
    paletteOverride: activePalette,
    activeRoleKey: selectedRole = "keyword",
    portableSourceName,
    variant = "default",
    t,
    showShowcaseActions = true,
    floatingControlsOpen = false,
    shortcutsEnabled = true,
    onCommitThemePreview,
  } = props;

  const paletteState = useComposerPalette({
    activeRoleKey: selectedRole ?? "keyword",
    paletteOverride: activePalette,
    sourceAppearance: props.sourceAppearance,
    onPreviewPalette: props.onPreviewPalette,
    onCommitThemePreview,
    lockedRoles: props.lockedRoles,
    onLockedRolesChange: props.onLockedRolesChange,
    variant,
  });
  const { appearance, lockedColors, deck, seed, parentId, remixSource } = paletteState;
  const { toast, flashToast, clearToast } = useTransientToast(
    remixSource ? t("composer.recipeLoaded") : null,
  );
  const composerRootRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useMountedRef();
  const copySeqRef = useRef(0);
  const [copiedHex, setCopiedHex] = useState<{ value: string } | null>(null);
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const [validationIntentSubmitted, setValidationIntentSubmitted] = useState(false);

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

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem("huefy.composer.expanded", isExpanded ? "1" : "0");
    } catch {
      // Ignore storage errors inside restricted webviews
    }
  }, [isExpanded]);

  const role = deriveComposerRoleState({
    activePalette,
    originalPalette: props.originalPalette,
    selectedRole,
    lockedColors,
    deck,
    seed,
    appearance,
    t,
  });
  const { activeRoleKey, activeRoleLabel, activeRoleHex, activeRoleLocked } = role;
  const { toggleLock, activateChip, commitActiveHex, handleDiscard } = createComposerEditHandlers({
    role,
    lockedColors,
    selectedRole,
    discardTarget: props.discardTarget,
    onSelectRole: props.onSelectRole,
    changeLock: paletteState.toggleLock,
    previewRoleColor: paletteState.previewRoleColor,
    resetSuggestions: paletteState.resetSuggestions,
    onCommitThemePreview,
    setHexDraft,
    flashToast,
    t,
  });

  const wheel = useComposerWheelControl({
    role,
    selectedRole,
    paletteState,
    t,
    flashToast,
    onCommitThemePreview,
    onPreviewActiveChange: props.onPreviewActiveChange,
  });

  const quickItems = useMemo(
    () => items.map((item) => ({ ...item, quickSwatches: getQuickSwatches(item.swatches) })),
    [items],
  );
  const activeItemLabel =
    props.displayNameOverride ?? (items.find((item) => item.active) ?? items[0])?.label;
  const composerDisplayName =
    portableSourceName ?? getComposerDisplayName(activeItemLabel, appearance, t);

  const buildCurrentRecipe = (point: { hue: number; radius: number } = wheel.activeRoleOrb) =>
    buildComposerRecipe({
      hue: point.hue,
      radius: point.radius,
      seed,
      name: composerDisplayName,
      parentId,
      appearance,
      palette: activePalette,
    });

  const surprise = () => {
    if (role.allLocked) return;
    paletteState.shuffle({ angle: wheel.wheelAngle, radius: wheel.wheelRadius });
    flashToast(t("composer.candidatesRefreshed"));
  };
  const applyAppearance = (next: ThemeAppearance) => {
    if (next !== appearance) {
      paletteState.changeAppearance({ angle: wheel.wheelAngle, radius: wheel.wheelRadius }, next);
    }
  };

  const wcagPulse = useWcagMilestonePulse(role.wcagLevel);
  const isActiveHexCopied = copiedHex?.value === activeRoleHex;

  const handleCopyActiveHex = async () => {
    const targetHex = activeRoleHex;
    const requestSeq = ++copySeqRef.current;
    setCopiedHex(null);
    const copied = await copyTextToClipboard(targetHex, {
      preferVsCodeBridge: variant === "extension",
    });
    if (!mountedRef.current || copySeqRef.current !== requestSeq) return;
    if (!copied) return flashToast(t("composer.copyFailed"));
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
  const { openPublish, shareRecipe, copyPalette, openFullControls } = useComposerSessionEffects({
    props,
    paletteState,
    currentRecipe,
    buildRecipeForPoint: buildCurrentRecipe,
    composerDisplayName,
    activePalette,
    isDragging: wheel.isDragging,
    previewActiveRef: wheel.previewActiveRef,
    mountedRef,
    onExpand: () => setIsExpanded(true),
    flashToast,
    clearToast,
  });

  const vscodeDeeplinkHref = buildVsCodeApplyDeeplink(currentRecipe);
  const vscodeApplyLabel = t(
    portableSourceName ? "composer.openHuefyPaletteInVsCode" : "composer.openInVsCode",
  );

  return (
    <>
      <div
        ref={composerRootRef}
        className={composerClasses(
          "color-composer",
          variant === "extension" && "color-composer-extension",
          wheel.isDragging && "color-composer-dragging",
          isExpanded && "color-composer-expanded",
        )}
        data-appearance={appearance}
        aria-label={t("composer.ariaLabel")}
        style={buildComposerCssVars(
          wheel.activeRoleOrb,
          wheel.hueLabel,
          activeRoleHex,
          activePalette,
        )}
      >
        <ComposerHeader
          title={<strong>{composerDisplayName}</strong>}
          subtitle={props.subtitle}
          appearance={appearance}
          backgroundLocked={Boolean(lockedColors.background)}
          variant={variant}
          hasDiscardTarget={Boolean(props.discardTarget)}
          floatingControlsOpen={floatingControlsOpen}
          toggleButtonLabel={t(floatingControlsOpen ? "composer.returnToDock" : "composer.expand")}
          t={t}
          onApplyAppearance={applyAppearance}
          onDiscard={handleDiscard}
          onToggleFullControls={openFullControls}
        />

        <HueOrb
          hueAngle={wheel.wheelAngle}
          lightness={wheel.orbLightness}
          chroma={wheel.chromaReadout}
          isDragging={wheel.isDragging}
          ariaLabel={t("composer.ariaLabel")}
          ariaValueText={`${role.scopeLabel} · ${t("composer.ariaValue", {
            hue: wheel.hueLabel,
            depth: wheel.depthLabel,
          })}`}
          seatClassName={composerClass("hue-orb-seat")}
          fieldClassName={composerClass("color-field")}
          onDragStart={wheel.startDrag}
          onDragMove={wheel.dragTo}
          onDragEnd={wheel.finishDrag}
          onDragCancel={() => wheel.finishDrag()}
          onStepHue={(deltaDegrees) => wheel.stepActiveRole({ kind: "hue", deltaDegrees })}
          onStepRadius={(deltaRadius) => wheel.stepActiveRole({ kind: "radius", deltaRadius })}
          onCommit={onCommitThemePreview}
        />

        <ComposerActiveRoleMeta
          variant={variant}
          role={role}
          wheel={wheel}
          lockedColors={lockedColors}
          wcagPulse={wcagPulse}
          isActiveHexCopied={isActiveHexCopied}
          hexDraft={hexDraft}
          t={t}
          onSelectRole={props.onSelectRole}
          onHexDraftChange={setHexDraft}
          onCommitActiveHex={commitActiveHex}
          onCopyActiveHex={() => void handleCopyActiveHex()}
          swatchDot={
            <i
              className={composerClass("composer-meta-dot")}
              style={{ background: activeRoleHex }}
              aria-hidden="true"
            />
          }
          lockButton={
            <Button
              variant="ghost"
              size="sm"
              className={composerClasses(
                "composer-meta-lock",
                activeRoleLocked && "composer-meta-lock-active",
              )}
              aria-pressed={activeRoleLocked}
              data-locked={activeRoleLocked || undefined}
              data-testid="composer-active-lock"
              aria-label={`${activeRoleLabel} · ${
                activeRoleLocked ? t("quick.unlockToken") : t("quick.lockToken")
              }`}
              title={activeRoleLocked ? t("quick.unlockToken") : t("quick.lockToken")}
              onClick={() => {
                if (role.allRoles) props.onSelectRole?.(activeRoleKey);
                toggleLock(activeRoleKey);
              }}
            >
              <ComposerLockIcon locked={activeRoleLocked} />
            </Button>
          }
        />

        <ComposerCandidateDeck
          deck={deck}
          role={role}
          t={t}
          renderSwatch={renderSwatch}
          onShuffle={surprise}
          onSelectCandidate={(item) => {
            paletteState.selectCandidate(item);
            flashToast(t("composer.optionApplied"));
          }}
        />

        <ComposerTuneSliders role={role} wheel={wheel} t={t} />

        <ComposerRoleChips
          role={role}
          lockedColors={lockedColors}
          selectedRole={selectedRole}
          t={t}
          renderSwatch={renderSwatch}
          onSelectRole={props.onSelectRole}
          onActivateChip={activateChip}
        />

        <ComposerInlineControls
          customActionsSlot={props.customActionsSlot}
          dockPinsSlot={props.dockPinsSlot}
          showShowcaseActions={showShowcaseActions}
          onPinCurrent={props.onPinCurrent}
          pinDisabled={props.pinDisabled ?? false}
          publishLabel={props.publish?.label}
          onPublish={props.publish ? openPublish : undefined}
          vscodeDeeplinkHref={vscodeDeeplinkHref}
          vscodeApplyLabel={vscodeApplyLabel}
          quickItems={quickItems}
          renderSwatch={renderSwatch}
          t={t}
        />

        <ColorComposerActions
          show={showShowcaseActions && !props.customActionsSlot}
          validationIntentSubmitted={validationIntentSubmitted}
          vscodeHref={vscodeDeeplinkHref}
          vscodeLabel={vscodeApplyLabel}
          t={t}
          onShareRecipe={shareRecipe}
          onCopyPalette={copyPalette}
          onMarkUsable={() => {
            setValidationIntentSubmitted(true);
            flashToast(t("composer.intentRecorded"));
          }}
          onPublish={props.publish ? openPublish : undefined}
        />
      </div>
      {toast && (
        <div role="status" aria-live="polite" className={composerClass("color-composer-toast")}>
          {toast.text}
        </div>
      )}
    </>
  );
}
