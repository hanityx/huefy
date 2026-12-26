export const DIAL_CENTER = 56;
export const MINOR_TICK_STEP_DEG = 5;
export const MAJOR_TICK_STEP_DEG = 15;
const NEUTRAL_CHROMA_THRESHOLD = 0.02;

const NEEDLE_INNER_RADIUS = 48.5;
export const NEEDLE_OUTER_RADIUS = 55.2;
export const MAJOR_DETENT_ELONGATION_PX = 1.5;
const MINOR_ACTIVE_ELONGATION_PX = 0.7;

const MINOR_TICK_INNER_RADIUS = 51.5;
const MINOR_TICK_OUTER_RADIUS = 54.5;
const MAJOR_TICK_INNER_RADIUS = 50.0;
const MAJOR_TICK_OUTER_RADIUS = 56.0;

const CLUSTER_OFFSETS = [-10, -5, 0, 5, 10] as const;

type DialTickTier = "center" | "near" | "far";

type IlluminatedDialTick = {
  angle: number;
  offset: (typeof CLUSTER_OFFSETS)[number];
  isMajor: boolean;
  tier: DialTickTier;
  innerRadius: number;
  outerRadius: number;
  x1: string;
  y1: string;
  x2: string;
  y2: string;
  strokeWidth: number;
};

type DialNeedleGeometry = {
  x1: string;
  y1: string;
  x2: string;
  y2: string;
  outerRadius: number;
  strokeWidth: number;
};

type DialDetentState = {
  normalizedHue: number;
  activeTick: number;
  isMajorDetent: boolean;
  showNeedle: boolean;
  needle: DialNeedleGeometry;
  illuminatedTicks: IlluminatedDialTick[];
};

const normalizeHueAngle = (hueAngle: number): number => {
  if (!Number.isFinite(hueAngle)) return 0;
  return ((hueAngle % 360) + 360) % 360;
};

export const snapToMinorTick = (hueAngle: number): number => {
  const normalized = normalizeHueAngle(hueAngle);
  return (Math.round(normalized / MINOR_TICK_STEP_DEG) * MINOR_TICK_STEP_DEG) % 360;
};

export const isMajorDialTick = (tickAngle: number): boolean =>
  normalizeHueAngle(tickAngle) % MAJOR_TICK_STEP_DEG === 0;

const radialSegment = (angleDeg: number, innerRadius: number, outerRadius: number) => {
  const radians = (angleDeg * Math.PI) / 180;
  const sin = Math.sin(radians);
  const cos = Math.cos(radians);
  return {
    x1: (DIAL_CENTER + innerRadius * sin).toFixed(1),
    y1: (DIAL_CENTER - innerRadius * cos).toFixed(1),
    x2: (DIAL_CENTER + outerRadius * sin).toFixed(1),
    y2: (DIAL_CENTER - outerRadius * cos).toFixed(1),
  };
};

export const computeDialDetent = (
  hueAngle: number,
  chroma: number,
  engaged: boolean,
): DialDetentState => {
  const normalizedHue = normalizeHueAngle(hueAngle);
  const activeTick = snapToMinorTick(normalizedHue);
  const isMajorDetent = isMajorDialTick(activeTick);
  const showNeedle = engaged || chroma >= NEUTRAL_CHROMA_THRESHOLD;

  const needleOuterRadius =
    engaged && isMajorDetent
      ? NEEDLE_OUTER_RADIUS + MAJOR_DETENT_ELONGATION_PX
      : NEEDLE_OUTER_RADIUS;
  const needleSegment = radialSegment(normalizedHue, NEEDLE_INNER_RADIUS, needleOuterRadius);

  const illuminatedTicks: IlluminatedDialTick[] = CLUSTER_OFFSETS.map((offset) => {
    const angle = normalizeHueAngle(activeTick + offset);
    const isMajor = isMajorDialTick(angle);
    const tier: DialTickTier =
      offset === 0 ? "center" : Math.abs(offset) === MINOR_TICK_STEP_DEG ? "near" : "far";
    const innerRadius = isMajor ? MAJOR_TICK_INNER_RADIUS : MINOR_TICK_INNER_RADIUS;
    const baseOuter = isMajor ? MAJOR_TICK_OUTER_RADIUS : MINOR_TICK_OUTER_RADIUS;
    const elongation =
      engaged && offset === 0
        ? isMajor
          ? MAJOR_DETENT_ELONGATION_PX
          : MINOR_ACTIVE_ELONGATION_PX
        : 0;
    const outerRadius = baseOuter + elongation;
    const seg = radialSegment(angle, innerRadius, outerRadius);
    const strokeWidth = isMajor
      ? offset === 0 && engaged
        ? 1.85
        : 1.45
      : offset === 0 && engaged
        ? 1.3
        : 1.05;

    return {
      angle,
      offset,
      isMajor,
      tier,
      innerRadius,
      outerRadius,
      ...seg,
      strokeWidth,
    };
  });

  return {
    normalizedHue,
    activeTick,
    isMajorDetent,
    showNeedle,
    needle: {
      ...needleSegment,
      outerRadius: needleOuterRadius,
      strokeWidth: engaged ? 2.0 : 1.75,
    },
    illuminatedTicks,
  };
};
