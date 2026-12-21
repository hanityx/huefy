export type WheelPoint = { x: number; y: number };
export type PolarPoint = { angle: number; radius: number };

const roundCoord = (value: number) => Number(value.toFixed(2));

// A fixed-lightness slice contains just one color at either pole. Keep that
// neutral at the center, opening up to pastel tints or deep shades at the rim.
export function wheelLightness(center: number, radius: number): number {
  if (center === 1) return 1 - 0.2 * radius * (2 - radius);
  if (center === 0) return 0.38 * Math.sqrt(radius);
  return center;
}

export const polarFromPoint = (px: number, py: number): PolarPoint => {
  const dx = px - 50;
  const dy = py - 50;
  const radius = Math.min(50, Math.sqrt(dx * dx + dy * dy)) / 50;
  let angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
  if (angle < 0) angle += 360;
  return { angle, radius };
};

export const pointerToWheelPercent = (
  clientX: number,
  clientY: number,
  rectLeft: number,
  rectTop: number,
  rectWidth: number,
  rectHeight: number,
): WheelPoint => {
  if (rectWidth <= 0 || rectHeight <= 0) return { x: 50, y: 50 };
  return {
    x: roundCoord(((clientX - rectLeft) / rectWidth) * 100),
    y: roundCoord(((clientY - rectTop) / rectHeight) * 100),
  };
};
