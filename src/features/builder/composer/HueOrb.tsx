import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { convertOklabToRgb } from "culori";
import { fitSrgbChroma } from "@/shared/domain/colorMath";
import {
  pointerToWheelPercent,
  wheelLightness,
  type WheelPoint,
} from "@/features/builder/composer/colorComposerGeometry";
import {
  DIAL_CENTER,
  MAJOR_TICK_STEP_DEG,
  MINOR_TICK_STEP_DEG,
  computeDialDetent,
} from "@/features/builder/composer/hueOrbDial";
import styles from "./HueOrb.module.css";

const KEY_ENGAGE_MS = 450;
const FIELD_SIZE = 193;
const RIM_SAMPLES = 720;

function paintHueField(canvas: HTMLCanvasElement, lightness: number) {
  const context = canvas.getContext("2d");
  if (!context) return;
  // Interpolate the rim at half-degree intervals, not a gamut search per pixel.
  const edgeLightness = wheelLightness(lightness, 1);
  const rim = Array.from({ length: RIM_SAMPLES + 1 }, (_, i) =>
    fitSrgbChroma(edgeLightness, (i * 360) / RIM_SAMPLES),
  );
  const image = context.createImageData(FIELD_SIZE, FIELD_SIZE);
  const center = FIELD_SIZE / 2;
  for (let y = 0; y < FIELD_SIZE; y++) {
    for (let x = 0; x < FIELD_SIZE; x++) {
      // Hue zero is up. Clockwise motion turns the +a axis towards +b.
      const a = (center - y - 0.5) / center;
      const b = (x + 0.5 - center) / center;
      const turns = Math.atan2(b, a) / (2 * Math.PI);
      const angle = (turns < 0 ? turns + 1 : turns) * RIM_SAMPLES;
      const i = Math.floor(angle);
      const limit = rim[i] + (rim[i + 1] - rim[i]) * (angle - i);
      const l =
        edgeLightness === lightness
          ? lightness
          : wheelLightness(lightness, Math.min(1, Math.sqrt(a * a + b * b)));
      const rgb = convertOklabToRgb({ l, a: a * limit, b: b * limit });
      const offset = (y * FIELD_SIZE + x) * 4;
      image.data[offset] = rgb.r * 255;
      image.data[offset + 1] = rgb.g * 255;
      image.data[offset + 2] = rgb.b * 255;
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
}

export type HueOrbProps = {
  hueAngle: number;
  lightness: number;
  chroma: number;
  isDragging: boolean;
  ariaLabel: string;
  ariaValueText: string;
  seatClassName?: string;
  fieldClassName?: string;
  onDragStart: (point: WheelPoint) => void;
  onDragMove: (point: WheelPoint) => void;
  onDragEnd: (point: WheelPoint) => void;
  onDragCancel: () => void;
  onStepHue: (deltaDegrees: number) => void;
  onStepRadius: (deltaRadius: number) => void;
  onCommit: () => void;
};

const joinClasses = (...parts: Array<string | false | undefined>) =>
  parts.filter(Boolean).join(" ");

function positionHoverSample(event: PointerEvent<HTMLDivElement>) {
  if (event.pointerType === "touch") return;
  // The canvas and glass ignore pointer events, so offsets are local to the dial.
  const { offsetX, offsetY } = event.nativeEvent;
  event.currentTarget.style.setProperty("--orb-pointer", `${offsetX}px ${offsetY}px`);
}

export function HueOrb({
  hueAngle,
  lightness,
  chroma,
  isDragging,
  ariaLabel,
  ariaValueText,
  seatClassName,
  fieldClassName,
  onDragStart,
  onDragMove,
  onDragEnd,
  onDragCancel,
  onStepHue,
  onStepRadius,
  onCommit,
}: HueOrbProps) {
  const field = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (field.current) paintHueField(field.current, lightness);
  }, [lightness]);

  const activePointerIdRef = useRef<number | null>(null);
  const fieldRectRef = useRef<DOMRect | null>(null);
  const pendingPointRef = useRef<WheelPoint | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const keyEngageTimerRef = useRef<number | null>(null);
  const [isKeyEngaged, setIsKeyEngaged] = useState(false);

  const cancelScheduledMove = () => {
    if (animationFrameRef.current !== null) {
      window.cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    pendingPointRef.current = null;
  };

  const pulseKeyEngage = () => {
    setIsKeyEngaged(true);
    if (typeof window === "undefined") return;
    if (keyEngageTimerRef.current !== null) {
      window.clearTimeout(keyEngageTimerRef.current);
    }
    keyEngageTimerRef.current = window.setTimeout(() => {
      setIsKeyEngaged(false);
      keyEngageTimerRef.current = null;
    }, KEY_ENGAGE_MS);
  };

  useEffect(
    () => () => {
      cancelScheduledMove();
      if (keyEngageTimerRef.current !== null && typeof window !== "undefined") {
        window.clearTimeout(keyEngageTimerRef.current);
        keyEngageTimerRef.current = null;
      }
    },
    [],
  );

  const readPoint = (event: PointerEvent<HTMLDivElement>): WheelPoint => {
    const rect = fieldRectRef.current ?? event.currentTarget.getBoundingClientRect();
    return pointerToWheelPercent(
      event.clientX,
      event.clientY,
      rect.left,
      rect.top,
      rect.width,
      rect.height,
    );
  };

  const scheduleMove = (point: WheelPoint) => {
    pendingPointRef.current = point;
    if (animationFrameRef.current !== null) return;
    animationFrameRef.current = window.requestAnimationFrame(() => {
      animationFrameRef.current = null;
      const nextPoint = pendingPointRef.current;
      pendingPointRef.current = null;
      if (nextPoint) {
        onDragMove(nextPoint);
      }
    });
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (activePointerIdRef.current !== null) return;
    activePointerIdRef.current = event.pointerId;
    fieldRectRef.current = event.currentTarget.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    onDragStart(readPoint(event));
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current === null) {
      positionHoverSample(event);
      return;
    }
    if (activePointerIdRef.current !== event.pointerId) return;
    scheduleMove(readPoint(event));
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    positionHoverSample(event);
    cancelScheduledMove();
    const point = readPoint(event);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    activePointerIdRef.current = null;
    fieldRectRef.current = null;
    onDragEnd(point);
  };

  const handlePointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    cancelScheduledMove();
    activePointerIdRef.current = null;
    fieldRectRef.current = null;
    onDragCancel();
  };

  const handleLostPointerCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    cancelScheduledMove();
    activePointerIdRef.current = null;
    fieldRectRef.current = null;
    onDragCancel();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const hueStep = event.shiftKey ? MAJOR_TICK_STEP_DEG : MINOR_TICK_STEP_DEG;
    const radiusStep = event.shiftKey ? 0.12 : 0.04;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      pulseKeyEngage();
      onStepHue(event.key === "ArrowRight" ? hueStep : -hueStep);
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      pulseKeyEngage();
      onStepRadius(event.key === "ArrowUp" ? radiusStep : -radiusStep);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      onCommit();
    }
  };

  const isEngaged = isDragging || isKeyEngaged;
  const detent = computeDialDetent(hueAngle, chroma, isEngaged);

  return (
    <div
      className={joinClasses(styles["hue-orb-seat"], seatClassName)}
      data-dial-engaged={isEngaged ? "true" : "false"}
      data-major-detent={detent.isMajorDetent ? "true" : "false"}
    >
      <svg
        className={joinClasses(styles["hue-orb-dial"], isEngaged && styles["hue-orb-dial-engaged"])}
        aria-hidden="true"
        width="112"
        height="112"
        viewBox="0 0 112 112"
      >
        <circle
          className={styles["hue-orb-ticks-minor"]}
          cx={DIAL_CENTER}
          cy={DIAL_CENTER}
          r="53"
          fill="none"
          strokeWidth="3"
          strokeDasharray="0.8 3.825"
          transform={`rotate(-90.43 ${DIAL_CENTER} ${DIAL_CENTER})`}
        />
        <circle
          className={styles["hue-orb-ticks-major"]}
          cx={DIAL_CENTER}
          cy={DIAL_CENTER}
          r="53"
          fill="none"
          strokeWidth="6"
          strokeDasharray="1.2 12.675"
          transform={`rotate(-90.65 ${DIAL_CENTER} ${DIAL_CENTER})`}
        />
        <g
          className={joinClasses(
            styles["hue-orb-tick-cluster"],
            isEngaged && styles["hue-orb-tick-cluster-engaged"],
          )}
        >
          {detent.illuminatedTicks.map((tick) => (
            <line
              key={tick.offset}
              data-tick-angle={tick.angle}
              data-tick-tier={tick.tier}
              data-tick-kind={tick.isMajor ? "major" : "minor"}
              className={joinClasses(
                styles["hue-orb-tick"],
                styles[`hue-orb-tick-${tick.tier}`],
                tick.isMajor && styles["hue-orb-tick-major"],
                isEngaged && tick.offset === 0 && tick.isMajor && styles["hue-orb-tick-detent"],
              )}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              strokeWidth={tick.strokeWidth}
              strokeLinecap="round"
            />
          ))}
        </g>
        {detent.showNeedle ? (
          <line
            className={joinClasses(
              styles["hue-orb-needle"],
              isEngaged && styles["hue-orb-needle-engaged"],
              isEngaged && detent.isMajorDetent && styles["hue-orb-needle-detent"],
            )}
            x1={detent.needle.x1}
            y1={detent.needle.y1}
            x2={detent.needle.x2}
            y2={detent.needle.y2}
            strokeWidth={detent.needle.strokeWidth}
            strokeLinecap="round"
          />
        ) : null}
      </svg>
      <div
        className={joinClasses(
          styles["color-field"],
          isDragging && styles["color-field-dragging"],
          fieldClassName,
        )}
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(detent.normalizedHue)}
        aria-valuetext={ariaValueText}
        data-active-tick={String(detent.activeTick)}
        data-active-tick-kind={detent.isMajorDetent ? "major" : "minor"}
        data-dragging={isDragging ? "true" : "false"}
        onPointerOver={positionHoverSample}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handleLostPointerCapture}
        onKeyDown={handleKeyDown}
      >
        <canvas ref={field} width={FIELD_SIZE} height={FIELD_SIZE} aria-hidden="true" />
        <span className={styles["orb-glass"]} aria-hidden="true" />
      </div>
    </div>
  );
}
