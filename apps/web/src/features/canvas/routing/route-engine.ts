import {
  directOrthogonalPathFromPoints,
  rankAnchorPairs,
} from "./anchor-selector";
import { gridOrthogonalRouter } from "./grid-orthogonal-router";
import { centerDistance, segmentHitsObstacles } from "./line-clear";
import { simplifyOrthogonalPath } from "./path-simplifier";
import {
  curvePathPolyline,
  smoothOrthogonalPath,
  type RouteCurvePath,
} from "./smooth-path";
import { portPoint, type EdgePorts } from "./ports";
import {
  anchorPoint,
  inflateRect,
  rectsOverlap,
  type AnchorSide,
  type Point,
  type PortAnchor,
  type Rect,
  type RouterStats,
} from "./types";

const CLEARANCE = 16;
const CELL = 16;
const MAX_CELL = 48;
const MAX_GRID_CELLS = 12_000;
/** Below this center distance, prefer a short curve even near clutter. */
const CLOSE_CURVE_PX = 200;
/** Local A* window around the endpoints, before any obstacle expansion. */
export const LOCAL_WINDOW_PAD = 240;
/** One wider retry when the local window is boxed in. */
export const LOCAL_WINDOW_RETRY_PAD = 640;

export interface RouteCardGeometry {
  id: string;
  rect: Rect;
}

export interface RouteEdgeInput {
  id: string;
  source: string;
  target: string;
  ports?: EdgePorts;
}

export interface RouteGeometryInput {
  cards: RouteCardGeometry[];
  sections: Rect[];
  edges: RouteEdgeInput[];
}

export type RouteMode = "curve" | "smooth" | "ortho";

export interface RouteEdgeResult {
  edgeId: string;
  sourceSide: AnchorSide;
  targetSide: AnchorSide;
  ports?: EdgePorts;
  /** Present for `smooth`: a clearance-validated cubic chain. */
  curve?: RouteCurvePath;
  /** Present for `ortho` only; omitted for direct and smooth curves. */
  points?: Point[];
  degraded: boolean;
  mode: RouteMode;
}

export interface RouteEngineOptions {
  /**
   * `false` builds the cheap fallback shown while the exact route runs in a
   * worker: clear pairs stay curves and blocked pairs use a direct L/Z path.
   */
  allowOrthogonal?: boolean;
  /** Override the A* anchor-candidate budget for benchmarks / tuning. */
  maxCandidates?: number;
}

export interface RouteEngineStats extends RouterStats {
  edges: number;
  /** Direct clear curves plus smooth obstacle-avoiding curves. */
  curveEdges: number;
  /** Subset of `curveEdges` produced by smoothing an A* path. */
  smoothEdges: number;
  /** Orthogonal paths (including degraded fallbacks). */
  orthoEdges: number;
  degradedEdges: number;
  /** Non-degraded A* paths whose smoothing check failed. */
  smoothFallbackEdges: number;
}

export interface RouteEngineResult {
  results: RouteEdgeResult[];
  stats: RouteEngineStats;
}

function emptyStats(): RouteEngineStats {
  return {
    edges: 0,
    curveEdges: 0,
    smoothEdges: 0,
    orthoEdges: 0,
    degradedEdges: 0,
    smoothFallbackEdges: 0,
    astarCalls: 0,
    astarExpansions: 0,
    candidatePaths: 0,
    gridCells: 0,
    maxGridCells: 0,
  };
}

export interface RouteWorkerRequest {
  requestId: number;
  geometry: RouteGeometryInput;
}

export interface RouteWorkerResponse {
  requestId: number;
  result: RouteEngineResult;
}

function obstaclesFor(
  cards: Map<string, Rect>,
  sections: Rect[],
  sourceId: string,
  targetId: string,
): Rect[] {
  const out: Rect[] = [];
  for (const [id, rect] of cards) {
    if (id === sourceId || id === targetId) continue;
    out.push(rect);
  }
  out.push(...sections);
  return out;
}

/** Endpoint bounding box plus generous room for an orthogonal detour. */
export function localRouteWindow(
  source: Rect,
  target: Rect,
  padding = LOCAL_WINDOW_PAD,
): Rect {
  const minX = Math.min(source.x, target.x);
  const minY = Math.min(source.y, target.y);
  const maxX = Math.max(source.x + source.width, target.x + target.width);
  const maxY = Math.max(source.y + source.height, target.y + target.height);
  return {
    x: minX - padding,
    y: minY - padding,
    width: maxX - minX + padding * 2,
    height: maxY - minY + padding * 2,
  };
}

/**
 * Obstacles that can influence a path inside `window`. Clearance and one grid
 * cell of margin are included so boundary cells still respect nearby cards.
 */
export function obstaclesInRouteWindow(
  obstacles: Rect[],
  window: Rect,
  clearance: number,
  cell = CELL,
): Rect[] {
  // buildGrid floors the origin and may overshoot the window by up to two
  // cells. Include obstacles in that fringe so a boundary path stays clear.
  const reach = inflateRect(window, clearance + cell * 2);
  return obstacles.filter((obstacle) => rectsOverlap(obstacle, reach));
}

/** Coarser grid for wide spans; capped so build/A* stay bounded. */
export function chooseCellSize(window: Rect): number {
  let cell = CELL;
  while (
    cell < MAX_CELL &&
    (window.width / cell) * (window.height / cell) > MAX_GRID_CELLS
  ) {
    cell += 8;
  }
  return cell;
}

function routeWithinWindow(
  source: Rect,
  target: Rect,
  obstacles: Rect[],
  window: Rect,
  existingRoutes: Point[][],
  stats: RouteEngineStats,
  maxCandidates: number | undefined,
  sourcePort?: PortAnchor,
  targetPort?: PortAnchor,
) {
  const cell = chooseCellSize(window);
  return gridOrthogonalRouter.route({
    source,
    target,
    obstacles: obstaclesInRouteWindow(obstacles, window, CLEARANCE, cell),
    bounds: window,
    clearance: CLEARANCE,
    cellSize: cell,
    sourcePort,
    targetPort,
    maxCandidates,
    stats,
    existingRoutes,
  });
}

/**
 * Pure relation routing. No React, DOM or React Flow values enter this module,
 * so it can run on the main thread for the fast fallback and inside a Worker
 * for the exact orthogonal pass.
 */
export function routeRelations(
  input: RouteGeometryInput,
  options: RouteEngineOptions = {},
): RouteEdgeResult[] {
  return routeRelationsDetailed(input, options).results;
}

export function routeRelationsDetailed(
  input: RouteGeometryInput,
  options: RouteEngineOptions = {},
): RouteEngineResult {
  const allowOrthogonal = options.allowOrthogonal !== false;
  const cards = new Map(input.cards.map(({ id, rect }) => [id, rect]));
  const existingRoutes: Point[][] = [];
  const out: RouteEdgeResult[] = [];
  const stats = emptyStats();

  for (const edge of input.edges) {
    const sourceRect = cards.get(edge.source);
    const targetRect = cards.get(edge.target);
    if (!sourceRect || !targetRect) continue;
    stats.edges += 1;

    const obstacles = obstaclesFor(
      cards,
      input.sections,
      edge.source,
      edge.target,
    );
    const fallbackBest = edge.ports
      ? null
      : rankAnchorPairs(sourceRect, targetRect)[0]!;
    const sourceSide = edge.ports?.source.side ?? fallbackBest!.sourceSide;
    const targetSide = edge.ports?.target.side ?? fallbackBest!.targetSide;
    const start = edge.ports
      ? portPoint(sourceRect, edge.ports.source)
      : anchorPoint(sourceRect, sourceSide);
    const end = edge.ports
      ? portPoint(targetRect, edge.ports.target)
      : anchorPoint(targetRect, targetSide);
    const sourcePort = edge.ports
      ? { side: sourceSide, point: start }
      : undefined;
    const targetPort = edge.ports
      ? { side: targetSide, point: end }
      : undefined;
    const close = centerDistance(sourceRect, targetRect) < CLOSE_CURVE_PX;
    const blocked = segmentHitsObstacles(start, end, obstacles, CLEARANCE);

    if (close || !blocked) {
      stats.curveEdges += 1;
      out.push({
        edgeId: edge.id,
        sourceSide,
        targetSide,
        ports: edge.ports,
        degraded: false,
        mode: "curve",
      });
      continue;
    }

    if (!allowOrthogonal) {
      const points = simplifyOrthogonalPath(
        directOrthogonalPathFromPoints(
          start,
          end,
          sourceSide,
          targetSide,
          sourceRect,
          targetRect,
        ),
      );
      stats.orthoEdges += 1;
      stats.degradedEdges += 1;
      out.push({
        edgeId: edge.id,
        sourceSide,
        targetSide,
        ports: edge.ports,
        points,
        degraded: true,
        mode: "ortho",
      });
      continue;
    }

    const window = localRouteWindow(sourceRect, targetRect);
    let routed = routeWithinWindow(
      sourceRect,
      targetRect,
      obstacles,
      window,
      existingRoutes,
      stats,
      options.maxCandidates,
      sourcePort,
      targetPort,
    );

    // A section or crowded area can box in the primary window. One wider
    // retry keeps those edges readable without expanding every ordinary edge.
    if (routed.degraded) {
      const wider = localRouteWindow(
        sourceRect,
        targetRect,
        LOCAL_WINDOW_RETRY_PAD,
      );
      const retry = routeWithinWindow(
        sourceRect,
        targetRect,
        obstacles,
        wider,
        existingRoutes,
        stats,
        options.maxCandidates,
        sourcePort,
        targetPort,
      );
      if (!retry.degraded) routed = retry;
    }

    const routedPorts = edge.ports
      ? {
          ...edge.ports,
          source:
            edge.ports.source.side === routed.sourceSide
              ? edge.ports.source
              : { side: routed.sourceSide, offset: 0.5 },
          target:
            edge.ports.target.side === routed.targetSide
              ? edge.ports.target
              : { side: routed.targetSide, offset: 0.5 },
        }
      : undefined;

    if (!routed.degraded) {
      const curve = smoothOrthogonalPath(routed.points, {
        obstacles,
        clearance: CLEARANCE,
      });
      if (curve) {
        stats.curveEdges += 1;
        stats.smoothEdges += 1;
        existingRoutes.push(curvePathPolyline(curve, 4));
        out.push({
          edgeId: edge.id,
          sourceSide: routed.sourceSide,
          targetSide: routed.targetSide,
          ports: routedPorts,
          curve,
          degraded: false,
          mode: "smooth",
        });
        continue;
      }
      stats.smoothFallbackEdges += 1;
    }

    stats.orthoEdges += 1;
    if (routed.degraded) stats.degradedEdges += 1;
    existingRoutes.push(routed.points);
    out.push({
      edgeId: edge.id,
      sourceSide: routed.sourceSide,
      targetSide: routed.targetSide,
      ports: routedPorts,
      points: routed.points,
      degraded: routed.degraded,
      mode: "ortho",
    });
  }

  return { results: out, stats };
}
