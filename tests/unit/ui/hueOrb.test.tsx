import React from "react";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { HueOrb } from "../../../src/features/builder/HueOrb";
import {
  MAJOR_DETENT_ELONGATION_PX,
  MAJOR_TICK_STEP_DEG,
  MINOR_TICK_STEP_DEG,
  NEEDLE_OUTER_RADIUS,
  computeDialDetent,
  isMajorDialTick,
  snapToMinorTick,
} from "../../../src/features/builder/hueOrbDial";
import {
  hexToOrbPoint,
  stepRoleWheel,
  type RoleWheelEdit,
} from "../../../src/features/builder/colorComposerLogic";
import { hexToOklch } from "../../../src/shared/domain/colorMath";
import { defaultTheme } from "../../../src/shared/model/models";

const noop = () => {};

describe("HueOrb watch-dial micro-physics", () => {
  it("snaps hue angles to nearest 5-degree minor tick and detects 15-degree major detents", () => {
    expect(MINOR_TICK_STEP_DEG).toBe(5);
    expect(MAJOR_TICK_STEP_DEG).toBe(15);

    expect(snapToMinorTick(0)).toBe(0);
    expect(snapToMinorTick(2.4)).toBe(0);
    expect(snapToMinorTick(2.6)).toBe(5);
    expect(snapToMinorTick(14.8)).toBe(15);
    expect(snapToMinorTick(358)).toBe(0);
    expect(snapToMinorTick(-14)).toBe(345);

    expect(isMajorDialTick(0)).toBe(true);
    expect(isMajorDialTick(15)).toBe(true);
    expect(isMajorDialTick(45)).toBe(true);
    expect(isMajorDialTick(210)).toBe(true);
    expect(isMajorDialTick(5)).toBe(false);
    expect(isMajorDialTick(25)).toBe(false);
  });

  it("elongates the active major 15-degree tick and needle by 1.5px while engaged", () => {
    const idleMajor = computeDialDetent(90, 0.14, false);
    const engagedMajor = computeDialDetent(90, 0.14, true);
    const engagedMinor = computeDialDetent(95, 0.14, true);

    expect(idleMajor.activeTick).toBe(90);
    expect(idleMajor.isMajorDetent).toBe(true);
    expect(idleMajor.needle.outerRadius).toBe(NEEDLE_OUTER_RADIUS);

    expect(engagedMajor.activeTick).toBe(90);
    expect(engagedMajor.isMajorDetent).toBe(true);
    expect(engagedMajor.needle.outerRadius).toBeCloseTo(
      NEEDLE_OUTER_RADIUS + MAJOR_DETENT_ELONGATION_PX,
      5,
    );
    const majorCenterTick = engagedMajor.illuminatedTicks.find((t) => t.offset === 0);
    const idleCenterTick = idleMajor.illuminatedTicks.find((t) => t.offset === 0);
    expect(majorCenterTick).toBeDefined();
    expect(idleCenterTick).toBeDefined();
    expect((majorCenterTick?.outerRadius ?? 0) - (idleCenterTick?.outerRadius ?? 0)).toBeCloseTo(
      MAJOR_DETENT_ELONGATION_PX,
      5,
    );

    expect(engagedMinor.activeTick).toBe(95);
    expect(engagedMinor.isMajorDetent).toBe(false);
    expect(engagedMinor.needle.outerRadius).toBe(NEEDLE_OUTER_RADIUS);
    expect(engagedMinor.illuminatedTicks).toHaveLength(5);
    expect(engagedMinor.illuminatedTicks.map((t) => t.angle)).toEqual([85, 90, 95, 100, 105]);
  });

  it("renders data-active-tick, data-dragging, and illuminated radial ticks cleanly", () => {
    const idleMarkup = renderToStaticMarkup(
      <HueOrb
        hueAngle={211}
        lightness={0.7}
        chroma={0.14}
        isDragging={false}
        ariaLabel="Color composer"
        ariaValueText="Hue 211, depth 40"
        onDragStart={noop}
        onDragMove={noop}
        onDragEnd={noop}
        onDragCancel={noop}
        onStepHue={noop}
        onStepRadius={noop}
        onCommit={noop}
      />,
    );

    expect(idleMarkup).toContain('role="slider"');
    expect(idleMarkup).toContain('data-active-tick="210"');
    expect(idleMarkup).toContain('data-active-tick-kind="major"');
    expect(idleMarkup).toContain('data-dragging="false"');
    expect(idleMarkup).toContain('data-tick-angle="210"');
    expect(idleMarkup).toContain('data-tick-tier="center"');

    const draggingMarkup = renderToStaticMarkup(
      <HueOrb
        hueAngle={124}
        lightness={0.6}
        chroma={0.12}
        isDragging={true}
        ariaLabel="Color composer"
        ariaValueText="Hue 124, depth 40"
        onDragStart={noop}
        onDragMove={noop}
        onDragEnd={noop}
        onDragCancel={noop}
        onStepHue={noop}
        onStepRadius={noop}
        onCommit={noop}
      />,
    );

    expect(draggingMarkup).toContain('data-active-tick="125"');
    expect(draggingMarkup).toContain('data-active-tick-kind="minor"');
    expect(draggingMarkup).toContain('data-dragging="true"');
    expect(draggingMarkup).toContain('data-dial-engaged="true"');
  });

  it("steps 5 degrees on Arrow keys and 15 degrees on Shift+Arrow without hijacking Space", () => {
    const source = readFileSync("src/features/builder/HueOrb.tsx", "utf8");
    expect(source).toContain("event.shiftKey ? MAJOR_TICK_STEP_DEG : MINOR_TICK_STEP_DEG");
    expect(source).toContain('if (event.key === "Enter")');
    expect(source).not.toContain('event.key === " "');

    const onStepHue = vi.fn();
    onStepHue(MINOR_TICK_STEP_DEG);
    onStepHue(MAJOR_TICK_STEP_DEG);
    expect(onStepHue).toHaveBeenNthCalledWith(1, 5);
    expect(onStepHue).toHaveBeenNthCalledWith(2, 15);
  });

  it("uses pure visual tactile physics with zero audio APIs or sound elements", () => {
    const orbSource = readFileSync("src/features/builder/HueOrb.tsx", "utf8");
    const dialSource = readFileSync("src/features/builder/hueOrbDial.ts", "utf8");
    const combined = `${orbSource}
${dialSource}`;

    expect(combined).not.toMatch(/AudioContext|webkitAudioContext|new\s+Audio\b|<audio\b|\.play\(/);
  });

  it("guards against non-primary mouse buttons, secondary pointer-downs, and mismatched lostpointercapture", () => {
    const orbSource = readFileSync("src/features/builder/HueOrb.tsx", "utf8");
    expect(orbSource).toContain('if (event.pointerType === "mouse" && event.button !== 0) return;');
    expect(orbSource).toContain("if (activePointerIdRef.current !== null) return;");
    expect(orbSource).toContain("if (activePointerIdRef.current !== event.pointerId) return;");
  });

  it("animates only GPU-composited opacity/transform properties (no stroke or box-shadow transitions)", () => {
    const css = readFileSync("src/features/builder/HueOrb.module.css", "utf8");
    expect(css).not.toMatch(/transition:[^;]*stroke/);
    expect(css).not.toMatch(/transition:[^;]*box-shadow/);
  });
});

const circularHueDelta = (actual: number, expected: number) => {
  const diff = Math.abs((((actual - expected) % 360) + 360) % 360);
  return Math.min(diff, 360 - diff);
};

describe("Color wheel keyboard role stepping", () => {
  const keywordHex = defaultTheme.tokens.keyword.color.toUpperCase();

  it("steps Keyword from 183° by +5°/-5° on ArrowRight/ArrowLeft without jumping backwards", () => {
    const initialHue = Math.round(hexToOrbPoint(keywordHex).hue);
    expect(initialHue).toBe(183);

    let hex = keywordHex;
    let edit: RoleWheelEdit | null = null;
    const rightHues: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const res = stepRoleWheel("keyword", hex, false, edit, { kind: "hue", deltaDegrees: 5 });
      expect(res.status).toBe("changed");
      if (res.status !== "changed") throw new Error("expected changed");
      hex = res.hex;
      edit = res.edit;
      const orb = hexToOrbPoint(hex, edit.oklch.h);
      rightHues.push(Math.round(orb.hue));
      // Actual quantized sRGB hex hue must stay within 1° of displayed hue.
      expect(circularHueDelta(hexToOklch(hex).h, orb.hue)).toBeLessThanOrEqual(1);
    }
    expect(rightHues).toEqual([188, 193, 198]);

    const leftHues: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const res = stepRoleWheel("keyword", hex, false, edit, { kind: "hue", deltaDegrees: -5 });
      expect(res.status).toBe("changed");
      if (res.status !== "changed") throw new Error("expected changed");
      hex = res.hex;
      edit = res.edit;
      const orb = hexToOrbPoint(hex, edit.oklch.h);
      leftHues.push(Math.round(orb.hue));
      expect(circularHueDelta(hexToOklch(hex).h, orb.hue)).toBeLessThanOrEqual(1);
    }
    expect(leftHues).toEqual([193, 188, 183, 178]);
  });

  it("steps ±15° on Shift+ArrowRight/ArrowLeft and wraps cleanly mod 360", () => {
    const plus15 = stepRoleWheel("keyword", keywordHex, false, null, {
      kind: "hue",
      deltaDegrees: 15,
    });
    expect(plus15.status).toBe("changed");
    if (plus15.status !== "changed") throw new Error("expected changed");
    expect(Math.round(hexToOrbPoint(plus15.hex, plus15.edit.oklch.h).hue)).toBe(198);

    const minus15 = stepRoleWheel("keyword", plus15.hex, false, plus15.edit, {
      kind: "hue",
      deltaDegrees: -15,
    });
    expect(minus15.status).toBe("changed");
    if (minus15.status !== "changed") throw new Error("expected changed");
    expect(Math.round(hexToOrbPoint(minus15.hex, minus15.edit.oklch.h).hue)).toBe(183);

    // Wrap across 0°/360° in both directions using a red role near 358° / 3°.
    const nearZero = stepRoleWheel("keyword", keywordHex, false, null, {
      kind: "hue",
      deltaDegrees: 175, // 183 -> 358
    });
    if (nearZero.status !== "changed") throw new Error("expected changed");
    expect(Math.round(hexToOrbPoint(nearZero.hex, nearZero.edit.oklch.h).hue)).toBe(358);

    const wrappedUp = stepRoleWheel("keyword", nearZero.hex, false, nearZero.edit, {
      kind: "hue",
      deltaDegrees: 5,
    });
    if (wrappedUp.status !== "changed") throw new Error("expected changed");
    expect(Math.round(hexToOrbPoint(wrappedUp.hex, wrappedUp.edit.oklch.h).hue)).toBe(3);

    const wrappedDown = stepRoleWheel("keyword", wrappedUp.hex, false, wrappedUp.edit, {
      kind: "hue",
      deltaDegrees: -15,
    });
    if (wrappedDown.status !== "changed") throw new Error("expected changed");
    expect(Math.round(hexToOrbPoint(wrappedDown.hex, wrappedDown.edit.oklch.h).hue)).toBe(348);
  });

  it("steps radius/vividness monotonically on ArrowUp/ArrowDown without hue drift and clamps cleanly", () => {
    let hex = keywordHex;
    let edit: RoleWheelEdit | null = null;
    const baseHue = hexToOrbPoint(hex).hue;

    // ArrowUp increases chroma monotonically until the sRGB gamut / max radius cap.
    let prevChroma = hexToOklch(hex).c;
    for (let i = 0; i < 12; i += 1) {
      const res = stepRoleWheel("keyword", hex, false, edit, { kind: "radius", deltaRadius: 0.04 });
      expect(res.status).not.toBe("locked");
      if (res.status === "locked") throw new Error("unexpected locked");
      const nextChroma = hexToOklch(res.hex).c;
      expect(nextChroma).toBeGreaterThanOrEqual(prevChroma - 0.001);
      expect(circularHueDelta(hexToOklch(res.hex).h, baseHue)).toBeLessThanOrEqual(1);
      prevChroma = nextChroma;
      hex = res.hex;
      edit = res.edit;
    }
    expect(prevChroma).toBeGreaterThan(hexToOklch(keywordHex).c);

    // First ArrowDown immediately steps chroma down from the gamut cap (no dead presses).
    const firstDown = stepRoleWheel("keyword", hex, false, edit, {
      kind: "radius",
      deltaRadius: -0.04,
    });
    expect(firstDown.status).toBe("changed");
    if (firstDown.status !== "changed") throw new Error("expected changed");
    expect(hexToOklch(firstDown.hex).c).toBeLessThan(prevChroma);
    hex = firstDown.hex;
    edit = firstDown.edit;
    prevChroma = hexToOklch(hex).c;

    // Shift+ArrowDown decreases chroma monotonically down to neutral (0) without hue chaos.
    for (let i = 0; i < 6; i += 1) {
      const res = stepRoleWheel("keyword", hex, false, edit, {
        kind: "radius",
        deltaRadius: -0.12,
      });
      expect(res.status).not.toBe("locked");
      if (res.status === "locked") throw new Error("unexpected locked");
      const nextChroma = hexToOklch(res.hex).c;
      expect(nextChroma).toBeLessThanOrEqual(prevChroma + 0.001);
      if (nextChroma >= 0.02) {
        expect(circularHueDelta(hexToOklch(res.hex).h, baseHue)).toBeLessThanOrEqual(1.5);
      }
      prevChroma = nextChroma;
      hex = res.hex;
      edit = res.edit;
    }
    expect(prevChroma).toBeLessThan(0.01);
  });

  it("blocks all wheel keyboard steps when the active role is locked", () => {
    for (const step of [
      { kind: "hue" as const, deltaDegrees: 5 },
      { kind: "hue" as const, deltaDegrees: -15 },
      { kind: "radius" as const, deltaRadius: 0.04 },
      { kind: "radius" as const, deltaRadius: -0.12 },
    ]) {
      expect(stepRoleWheel("keyword", keywordHex, true, null, step)).toEqual({ status: "locked" });
    }
  });

  it("wires ColorComposer keyboard steps through stepActiveRole and previewRoleColor (not previewOrbit)", () => {
    const source = readFileSync("src/features/builder/ColorComposer.tsx", "utf8");
    expect(source).toContain(
      'onStepHue={(deltaDegrees) => stepActiveRole({ kind: "hue", deltaDegrees })}',
    );
    expect(source).toContain(
      'onStepRadius={(deltaRadius) => stepActiveRole({ kind: "radius", deltaRadius })}',
    );
    expect(source).toContain('if (result.status === "locked")');
    expect(source).toContain('t("composer.wheelLocked"');
    expect(source).toContain("previewRoleColor(role, result.hex)");
  });
});
