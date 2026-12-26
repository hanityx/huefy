import { useCallback, useEffect, useRef, useState } from "react";
import type { RecipeRole } from "@/shared/domain/themeRecipe";
import type { MessageKey } from "@/shared/model/i18n";
import type { WheelPoint } from "@/features/builder/composer/colorComposerGeometry";
import {
  roleOrbPoint,
  resolveRoleWheelEdit,
  stepRoleWheel,
  type RoleWheelEdit,
  type RoleWheelStep,
} from "@/features/builder/composer/colorComposerLogic";
import type { useComposerPalette } from "@/features/builder/composer/useComposerPalette";
import type { ComposerRoleState } from "./composerDerivedState";

type EditingRange = "lightness" | "chroma" | null;
type PaletteControls = Pick<
  ReturnType<typeof useComposerPalette>,
  "previewHarmony" | "previewRoleColor" | "refreshDeck"
>;

function useLivePreviewFlag(onPreviewActiveChange?: (active: boolean) => void) {
  const previewActiveRef = useRef(false);

  const setLivePreviewActive = useCallback(
    (active: boolean) => {
      if (previewActiveRef.current === active) return;
      previewActiveRef.current = active;
      onPreviewActiveChange?.(active);
    },
    [onPreviewActiveChange],
  );

  useEffect(
    () => () => {
      if (previewActiveRef.current) {
        previewActiveRef.current = false;
        onPreviewActiveChange?.(false);
      }
    },
    [onPreviewActiveChange],
  );

  return { previewActiveRef, setLivePreviewActive };
}

function useSliderRangeDrag({
  activeRoleKey,
  activeRoleHex,
  activeRoleOrb,
  wheelAngle,
  setLivePreviewActive,
  onCommitThemePreview,
}: {
  activeRoleKey: RecipeRole;
  activeRoleHex: string;
  activeRoleOrb: ReturnType<typeof roleOrbPoint>;
  wheelAngle: number;
  setLivePreviewActive: (active: boolean) => void;
  onCommitThemePreview: () => void;
}) {
  const lightnessAnchor = useRef<RoleWheelEdit | null>(null);
  const rangeChangedRef = useRef(false);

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

  const getLightnessAnchor = () =>
    lightnessAnchor.current?.role === activeRoleKey ? lightnessAnchor.current.oklch : undefined;

  return { rangeChangedRef, startSliderDrag, commitRangePreview, getLightnessAnchor };
}

function deriveWheelReadouts(
  activeRoleOrb: ReturnType<typeof roleOrbPoint>,
  activeRoleWheelEdit: RoleWheelEdit | null,
  editingRange: EditingRange,
) {
  const target = activeRoleWheelEdit?.oklch;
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
  const orbLightness = activeRoleWheelEdit?.pole?.center ?? target?.l ?? activeRoleOrb.lightness;

  return {
    wheelAngle,
    wheelRadius,
    hueLabel,
    lightnessReadout,
    chromaReadout,
    depthLabel,
    chromaMaxValue,
    lightnessValue,
    chromaValue,
    orbLightness,
  };
}

type UseComposerWheelControlOptions = {
  role: Pick<
    ComposerRoleState,
    "activeRoleKey" | "activeRoleHex" | "activeRoleLabel" | "activeRoleLocked" | "allRoles"
  >;
  selectedRole: RecipeRole | null;
  paletteState: PaletteControls;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
  flashToast: (text: string) => void;
  onCommitThemePreview: () => void;
  onPreviewActiveChange?: (active: boolean) => void;
};

export function useComposerWheelControl({
  role: { activeRoleKey, activeRoleHex, activeRoleLabel, activeRoleLocked, allRoles },
  selectedRole,
  paletteState: { previewHarmony, previewRoleColor, refreshDeck },
  t,
  flashToast,
  onCommitThemePreview,
  onPreviewActiveChange,
}: UseComposerWheelControlOptions) {
  const [isDragging, setIsDragging] = useState(false);
  const [roleWheelEdit, setRoleWheelEdit] = useState<RoleWheelEdit | null>(null);
  const [editingRange, setEditingRange] = useState<EditingRange>(null);
  const { previewActiveRef, setLivePreviewActive } = useLivePreviewFlag(onPreviewActiveChange);

  const wheelDrag = useRef<{
    role: RecipeRole;
    selection: RecipeRole | null;
    hex: string;
    edit: RoleWheelEdit | null;
    changed: boolean;
  } | null>(null);

  // True sRGB->OKLCH single source of truth for bead, readout, active ring, and Fine-tune row.
  // After a direct edit the exact requested hue is shown while that color is unchanged.
  const activeRoleWheelEdit = resolveRoleWheelEdit(activeRoleKey, activeRoleHex, roleWheelEdit);
  // Use the same lightness for drawing and picking through 8-bit rounding.
  const activeRoleOrb = roleOrbPoint(activeRoleHex, activeRoleWheelEdit);
  const readouts = deriveWheelReadouts(activeRoleOrb, activeRoleWheelEdit, editingRange);
  const { rangeChangedRef, startSliderDrag, commitRangePreview, getLightnessAnchor } =
    useSliderRangeDrag({
      activeRoleKey,
      activeRoleHex,
      activeRoleOrb,
      wheelAngle: readouts.wheelAngle,
      setLivePreviewActive,
      onCommitThemePreview,
    });

  const stepActiveRole = (step: RoleWheelStep) => {
    const drag = step.kind === "wheel" ? wheelDrag.current : null;
    if (drag && (drag.role !== activeRoleKey || drag.selection !== selectedRole)) return;
    const result = stepRoleWheel(
      activeRoleKey,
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
      previewHarmony(activeRoleKey, result.hex, { angle: hue, radius });
    } else {
      previewRoleColor(activeRoleKey, result.hex);
    }
    if (drag) drag.changed = true;
    else if (isRange) rangeChangedRef.current = true;
    else onCommitThemePreview();
  };

  const dragTo = (point: WheelPoint) => {
    if (wheelDrag.current) stepActiveRole({ kind: "wheel", point });
  };

  const startDrag = (point: WheelPoint) => {
    if (activeRoleLocked) return flashToast(t("composer.wheelLocked", { role: activeRoleLabel }));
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

  return {
    isDragging,
    previewActiveRef,
    activeRoleOrb,
    ...readouts,
    stepActiveRole,
    stepLightness: (value: number) =>
      stepActiveRole({ kind: "lightness", value, anchor: getLightnessAnchor() }),
    stepChroma: (value: number) => stepActiveRole({ kind: "chroma", value }),
    startDrag,
    dragTo,
    finishDrag,
    startSliderDrag,
    commitRangePreview,
    clearEditingRange: () => setEditingRange(null),
  };
}

export type ComposerWheelControl = ReturnType<typeof useComposerWheelControl>;
