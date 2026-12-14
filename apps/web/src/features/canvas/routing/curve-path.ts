import type { PortSide } from "./ports";
import type { Point } from "./types";

export interface RelationCurveInput {
  source: Point;
  target: Point;
  sourceSide: PortSide;
  targetSide: PortSide;
  bend?: -1 | 0 | 1;
}

export interface RelationCurve {
  path: string;
  labelX: number;
  labelY: number;
  control1: Point;
  control2: Point;
}

const MIN_CONTROL = 24;
const MAX_CONTROL = 160;
const CONTROL_FACTOR = 0.32;
const MAX_BOW = 14;

function sideNormal(side: PortSide): Point {
  switch (side) {
    case "left":
      return { x: -1, y: 0 };
    case "right":
      return { x: 1, y: 0 };
    case "top":
      return { x: 0, y: -1 };
    case "bottom":
      return { x: 0, y: 1 };
  }
}

/**
 * Presentation-only cubic curve. Direction is derived from the logical port
 * sides; `bend` gives parallel/reciprocal edges opposite bows. Obstacle
 * avoidance is not attempted here.
 */
export function relationCurvePath(input: RelationCurveInput): RelationCurve {
  const { source, target, sourceSide, targetSide } = input;
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const distance = Math.hypot(dx, dy);
  const control = Math.min(
    MAX_CONTROL,
    Math.max(MIN_CONTROL, distance * CONTROL_FACTOR),
  );
  const sourceNormal = sideNormal(sourceSide);
  const targetNormal = sideNormal(targetSide);
  const control1: Point = {
    x: source.x + sourceNormal.x * control,
    y: source.y + sourceNormal.y * control,
  };
  const control2: Point = {
    x: target.x + targetNormal.x * control,
    y: target.y + targetNormal.y * control,
  };

  const nearlyHorizontal = Math.abs(dy) <= Math.max(12, distance * 0.12);
  const nearlyVertical = Math.abs(dx) <= Math.max(12, distance * 0.12);
  const bend = input.bend ?? 1;
  if (bend !== 0 && (nearlyHorizontal || nearlyVertical)) {
    // Short aligned edges get a small bow; long ones get a larger but capped
    // bow. Opposite bend values keep reciprocal/parallel edges apart.
    const bow = Math.min(MAX_BOW, Math.max(5, distance * 0.025));
    if (nearlyHorizontal) {
      control1.y += bow * bend;
      control2.y += bow * bend;
    } else {
      control1.x += bow * bend;
      control2.x += bow * bend;
    }
  }

  const labelX = (source.x + 3 * control1.x + 3 * control2.x + target.x) / 8;
  const labelY = (source.y + 3 * control1.y + 3 * control2.y + target.y) / 8;

  return {
    path: `M ${source.x} ${source.y} C ${control1.x} ${control1.y}, ${control2.x} ${control2.y}, ${target.x} ${target.y}`,
    labelX,
    labelY,
    control1,
    control2,
  };
}
