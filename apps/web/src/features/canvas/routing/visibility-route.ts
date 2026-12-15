import {
  segmentEntersOpenRect,
  smoothOrthogonalPath,
  type RouteCurvePath,
} from "./smooth-path";
import {
  inflateRect,
  type AnchorSide,
  type Point,
  type PortAnchor,
  type Rect,
} from "./types";

export interface VisibilityCurveInput {
  sourcePort: PortAnchor;
  targetPort: PortAnchor;
  sourceRect: Rect;
  targetRect: Rect;
  /** Other cards/sections, excluding source and target. */
  obstacles: Rect[];
  clearance: number;
  /** A* route used to identify the relevant obstacle corridor. */
  referencePath: Point[];
  /** Local routing window; visibility nodes/edges stay inside it. */
  window: Rect;
  /** Extra spacing beyond clearance reserved for rounded corners. */
  curveMargin?: number;
  /** Preferred fillet radius. */
  maxRadius?: number;
}

const DEFAULT_CURVE_MARGIN = 12;
const DEFAULT_MAX_RADIUS = 40;
const PORT_STUB = 18;
const CORNER_PENALTY = 48;
const RELEVANT_SLACK = 56;

function normalFor(side: AnchorSide): Point {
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

function offsetPoint(point: Point, side: AnchorSide, amount: number): Point {
  const normal = normalFor(side);
  return {
    x: point.x + normal.x * amount,
    y: point.y + normal.y * amount,
  };
}

function pointInsideOpenRect(point: Point, rect: Rect): boolean {
  return (
    point.x > rect.x &&
    point.x < rect.x + rect.width &&
    point.y > rect.y &&
    point.y < rect.y + rect.height
  );
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

function segmentClear(
  a: Point,
  b: Point,
  blockers: Rect[],
): boolean {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  for (const rect of blockers) {
    if (
      maxX <= rect.x ||
      minX >= rect.x + rect.width ||
      maxY <= rect.y ||
      minY >= rect.y + rect.height
    ) {
      continue;
    }
    if (segmentEntersOpenRect(a, b, rect)) return false;
  }
  return true;
}

function simplifyPath(input: Point[]): Point[] {
  const deduped: Point[] = [];
  for (const point of input) {
    const last = deduped[deduped.length - 1];
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < 1e-6) {
      continue;
    }
    deduped.push({ x: point.x, y: point.y });
  }
  if (deduped.length <= 2) return deduped;
  const out: Point[] = [deduped[0]!];
  for (let index = 1; index < deduped.length - 1; index += 1) {
    const prev = out[out.length - 1]!;
    const current = deduped[index]!;
    const next = deduped[index + 1]!;
    const ax = current.x - prev.x;
    const ay = current.y - prev.y;
    const bx = next.x - current.x;
    const by = next.y - current.y;
    const lenA = Math.hypot(ax, ay);
    const lenB = Math.hypot(bx, by);
    if (lenA < 1e-9 || lenB < 1e-9) continue;
    const cross = Math.abs(ax * by - ay * bx);
    const dot = ax * bx + ay * by;
    if (cross <= 1e-4 * lenA * lenB && dot > 0) continue;
    out.push(current);
  }
  out.push(deduped[deduped.length - 1]!);
  return out;
}

function relevantObstacles(
  path: Point[],
  expanded: Rect[],
): Rect[] {
  return expanded.filter((rect) => {
    const reach = inflateRect(rect, RELEVANT_SLACK);
    for (let index = 1; index < path.length; index += 1) {
      const a = path[index - 1]!;
      const b = path[index]!;
      if (
        Math.max(a.x, b.x) <= reach.x ||
        Math.min(a.x, b.x) >= reach.x + reach.width ||
        Math.max(a.y, b.y) <= reach.y ||
        Math.min(a.y, b.y) >= reach.y + reach.height
      ) {
        continue;
      }
      if (segmentEntersOpenRect(a, b, reach)) return true;
    }
    return false;
  });
}

interface GraphNode {
  point: Point;
  corner: boolean;
}

function shortestVisiblePath(
  nodes: GraphNode[],
  blockers: Rect[],
): number[] | null {
  const count = nodes.length;
  const dist = new Array<number>(count).fill(Number.POSITIVE_INFINITY);
  const previous = new Array<number>(count).fill(-1);
  const visited = new Array<boolean>(count).fill(false);
  dist[0] = 0;

  for (let iteration = 0; iteration < count; iteration += 1) {
    let current = -1;
    let best = Number.POSITIVE_INFINITY;
    for (let index = 0; index < count; index += 1) {
      if (!visited[index] && dist[index]! < best) {
        best = dist[index]!;
        current = index;
      }
    }
    if (current < 0) break;
    if (current === 1) break;
    visited[current] = true;
    const from = nodes[current]!;
    for (let next = 0; next < count; next += 1) {
      if (visited[next] || next === current) continue;
      const to = nodes[next]!;
      const stepCost =
        Math.hypot(to.point.x - from.point.x, to.point.y - from.point.y) +
        (to.corner ? CORNER_PENALTY : 0);
      if (best + stepCost >= dist[next]!) continue;
      if (!segmentClear(from.point, to.point, blockers)) continue;
      dist[next] = best + stepCost;
      previous[next] = current;
    }
  }

  if (!Number.isFinite(dist[1]!)) return null;
  const indices: number[] = [];
  let cursor = 1;
  while (cursor >= 0) {
    indices.push(cursor);
    cursor = previous[cursor]!;
  }
  indices.reverse();
  return indices;
}

/**
 * Build a clean obstacle-aware cubic curve without threading grid staircases.
 *
 * A* remains the robust fallback/reference path. Around the obstacles close
 * to that route we build a small visibility graph on clearance-inflated corner
 * nodes (with extra margin for rounded corners), find the shortest few-corner
 * corridor, then round its corners with adaptive cubic fillets. Returns null
 * when the corridor is boxed in so the caller can keep the existing fallback.
 */
export function routeVisibilityCurve(
  input: VisibilityCurveInput,
): RouteCurvePath | null {
  const curveMargin = input.curveMargin ?? DEFAULT_CURVE_MARGIN;
  const maxRadius = input.maxRadius ?? DEFAULT_MAX_RADIUS;
  const startStub = offsetPoint(
    input.sourcePort.point,
    input.sourcePort.side,
    PORT_STUB,
  );
  const endStub = offsetPoint(
    input.targetPort.point,
    input.targetPort.side,
    PORT_STUB,
  );

  const expandedAll = input.obstacles
    .map((obstacle) =>
      inflateRect(obstacle, input.clearance + curveMargin),
    )
    .filter((rect) => rectsOverlap(rect, input.window));
  const bodies = [input.sourceRect, input.targetRect];
  const blockers = [...expandedAll, ...bodies];

  if (
    !segmentClear(input.sourcePort.point, startStub, blockers) ||
    !segmentClear(endStub, input.targetPort.point, blockers)
  ) {
    return null;
  }

  const relevant = relevantObstacles(
    input.referencePath,
    expandedAll,
  );
  const seen = new Set<string>();
  const nodes: GraphNode[] = [
    { point: startStub, corner: false },
    { point: endStub, corner: false },
  ];
  const addCorner = (point: Point) => {
    if (
      point.x < input.window.x ||
      point.x > input.window.x + input.window.width ||
      point.y < input.window.y ||
      point.y > input.window.y + input.window.height
    ) {
      return;
    }
    if (blockers.some((rect) => pointInsideOpenRect(point, rect))) {
      return;
    }
    const key = `${Math.round(point.x * 1000)}:${Math.round(point.y * 1000)}`;
    if (seen.has(key)) return;
    seen.add(key);
    nodes.push({ point, corner: true });
  };
  for (const rect of relevant) {
    addCorner({ x: rect.x, y: rect.y });
    addCorner({ x: rect.x + rect.width, y: rect.y });
    addCorner({ x: rect.x, y: rect.y + rect.height });
    addCorner({ x: rect.x + rect.width, y: rect.y + rect.height });
  }
  if (nodes.length === 2) return null;

  const indices = shortestVisiblePath(nodes, blockers);
  if (!indices) return null;
  const rawPoints: Point[] = [
    input.sourcePort.point,
    ...indices.map((index) => nodes[index]!.point),
    input.targetPort.point,
  ];
  const points = simplifyPath(rawPoints);
  if (points.length < 2) return null;

  const curve =
    smoothOrthogonalPath(points, {
      obstacles: input.obstacles,
      clearance: input.clearance,
      bodyObstacles: bodies,
      maxRadius,
    }) ??
    smoothOrthogonalPath(points, {
      obstacles: input.obstacles,
      clearance: input.clearance,
      maxRadius,
    });
  return curve;
}
