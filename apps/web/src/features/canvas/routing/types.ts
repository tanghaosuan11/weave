/** Pure geometry types for edge routing — no React / React Flow imports. */

export type AnchorSide = "top" | "right" | "bottom" | "left";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface RouterStats {
  astarCalls: number;
  astarExpansions: number;
  candidatePaths: number;
  gridCells: number;
  maxGridCells: number;
}

export interface PortAnchor {
  point: Point;
  side: AnchorSide;
}

export interface RouterInput {
  source: Rect;
  target: Rect;
  /** Other cards/sections (source/target should already be excluded). */
  obstacles: Rect[];
  /** Extra padding around obstacles (px). */
  clearance: number;
  /** Logical presentation ports; when present, routing starts/ends there. */
  sourcePort?: PortAnchor;
  targetPort?: PortAnchor;
  cellSize?: number;
  maxCandidates?: number;
  /** Optional counters for benchmarks / the dev perf HUD. */
  stats?: RouterStats;
  /** Already-routed polylines — used for crossing penalty. */
  existingRoutes?: Point[][];
  /**
   * Explicit search window. When omitted, the router derives bounds from the
   * endpoints and every obstacle; callers can pass a local window to keep A*
   * from scanning the whole board.
   */
  bounds?: Rect;
}

export interface RouterOutput {
  sourceSide: AnchorSide;
  targetSide: AnchorSide;
  points: Point[];
  /** True when we fell back to a non-avoiding orthogonal path. */
  degraded: boolean;
}

export interface EdgeRouter {
  route(input: RouterInput): RouterOutput;
}

/** Cards only expose left/right connection handles. */
export const ANCHOR_SIDES: AnchorSide[] = ["left", "right"];

export function inflateRect(rect: Rect, pad: number): Rect {
  return {
    x: rect.x - pad,
    y: rect.y - pad,
    width: rect.width + pad * 2,
    height: rect.height + pad * 2,
  };
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

export function anchorPoint(rect: Rect, side: AnchorSide): Point {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  switch (side) {
    case "top":
      return { x: cx, y: rect.y };
    case "right":
      return { x: rect.x + rect.width, y: cy };
    case "bottom":
      return { x: cx, y: rect.y + rect.height };
    case "left":
      return { x: rect.x, y: cy };
  }
}

export function sideToPosition(side: AnchorSide): "top" | "right" | "bottom" | "left" {
  return side;
}

/** RF handle ids — must match KnowledgeNode Handle `id`s. */
export function sourceHandleId(side: AnchorSide): string {
  return `s-${side}`;
}

export function targetHandleId(side: AnchorSide): string {
  return `t-${side}`;
}
