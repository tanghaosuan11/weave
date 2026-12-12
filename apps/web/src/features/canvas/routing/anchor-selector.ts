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

  // Facing bonuses
  if (sourceSide === "right" && targetSide === "left" && tcx >= scx) score -= 80;
  if (sourceSide === "left" && targetSide === "right" && tcx <= scx) score -= 80;
  if (sourceSide === "bottom" && targetSide === "top" && tcy >= scy) score -= 80;
  if (sourceSide === "top" && targetSide === "bottom" && tcy <= scy) score -= 80;

  // Penalize backsides / same-side exits
  if (sourceSide === targetSide) score += 40;
  if (sourceSide === "right" && targetSide === "right") score += 30;
  if (sourceSide === "left" && targetSide === "left") score += 30;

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
  const start = anchorPoint(source, sourceSide);
  const end = anchorPoint(target, targetSide);
  const stub = 16;

  const leave = offsetAlongSide(start, sourceSide, stub);
  const enter = offsetAlongSide(end, targetSide, -stub);

  if (leave.x === enter.x || leave.y === enter.y) {
    return [start, leave, enter, end];
  }

  // Prefer one elbow through mid
  const mid: Point = { x: leave.x, y: enter.y };
  // If that would go through source/target roughly, try the other elbow
  if (pointInRect(mid, source) || pointInRect(mid, target)) {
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
