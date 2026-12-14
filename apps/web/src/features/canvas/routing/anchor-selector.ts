import {
  ANCHOR_SIDES,
  anchorPoint,
  type AnchorSide,
  type Point,
  type Rect,
} from "./types";

function manhattan(a: Point, b: Point): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/** Lower is better — prefer facing sides and short Manhattan distance. */
export function scoreAnchorPair(
  source: Rect,
  target: Rect,
  sourceSide: AnchorSide,
  targetSide: AnchorSide,
): number {
  const sp = anchorPoint(source, sourceSide);
  const tp = anchorPoint(target, targetSide);
  let score = manhattan(sp, tp);

  const scx = source.x + source.width / 2;
  const scy = source.y + source.height / 2;
  const tcx = target.x + target.width / 2;
  const tcy = target.y + target.height / 2;

  // Facing bonuses (left/right handles only)
  if (sourceSide === "right" && targetSide === "left" && tcx >= scx) score -= 80;
  if (sourceSide === "left" && targetSide === "right" && tcx <= scx) score -= 80;

  // Prefer shorter vertical travel when cards stack (still via side exits)
  score += Math.abs(tcy - scy) * 0.15;

  // Penalize same-side exits
  if (sourceSide === targetSide) score += 40;

  return score;
}

export interface AnchorCandidate {
  sourceSide: AnchorSide;
  targetSide: AnchorSide;
  score: number;
}

/** Rank all side pairs; caller tries top-N with the router. */
export function rankAnchorPairs(source: Rect, target: Rect): AnchorCandidate[] {
  const pairs: AnchorCandidate[] = [];
  for (const sourceSide of ANCHOR_SIDES) {
    for (const targetSide of ANCHOR_SIDES) {
      pairs.push({
        sourceSide,
        targetSide,
        score: scoreAnchorPair(source, target, sourceSide, targetSide),
      });
    }
  }
  pairs.sort((a, b) => a.score - b.score);
  return pairs;
}

/** Simple L/Z orthogonal path with no obstacle avoidance (fallback). */
export function directOrthogonalPath(
  source: Rect,
  target: Rect,
  sourceSide: AnchorSide,
  targetSide: AnchorSide,
): Point[] {
  return directOrthogonalPathFromPoints(
    anchorPoint(source, sourceSide),
    anchorPoint(target, targetSide),
    sourceSide,
    targetSide,
    source,
    target,
  );
}

/** Port-aware fallback: endpoints are explicit, rects only guide elbow choice. */
export function directOrthogonalPathFromPoints(
  start: Point,
  end: Point,
  sourceSide: AnchorSide,
  targetSide: AnchorSide,
  source?: Rect,
  target?: Rect,
): Point[] {
  const stub = 16;

  const leave = offsetAlongSide(start, sourceSide, stub);
  const enter = offsetAlongSide(end, targetSide, -stub);

  if (leave.x === enter.x || leave.y === enter.y) {
    return [start, leave, enter, end];
  }

  // Prefer one elbow through mid
  const mid: Point = { x: leave.x, y: enter.y };
  // If that would go through source/target roughly, try the other elbow
  if (
    (source && pointInRect(mid, source)) ||
    (target && pointInRect(mid, target))
  ) {
    return [start, leave, { x: enter.x, y: leave.y }, enter, end];
  }
  return [start, leave, mid, enter, end];
}

function offsetAlongSide(point: Point, side: AnchorSide, amount: number): Point {
  switch (side) {
    case "top":
      return { x: point.x, y: point.y - amount };
    case "bottom":
      return { x: point.x, y: point.y + amount };
    case "left":
      return { x: point.x - amount, y: point.y };
    case "right":
      return { x: point.x + amount, y: point.y };
  }
}

function pointInRect(p: Point, r: Rect): boolean {
  return (
    p.x >= r.x &&
    p.x <= r.x + r.width &&
    p.y >= r.y &&
    p.y <= r.y + r.height
  );
}
