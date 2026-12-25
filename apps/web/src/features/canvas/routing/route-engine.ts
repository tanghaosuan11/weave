import {
  directOrthogonalPathFromPoints,
  rankAnchorPairs,
} from "./anchor-selector";
import { countPathCrossings } from "./crossing";
import { relationCurvePath } from "./curve-path";
import { gridOrthogonalRouter } from "./grid-orthogonal-router";
import { centerDistance, segmentHitsObstacles } from "./line-clear";
import { simplifyOrthogonalPath } from "./path-simplifier";
import {
  curvePathBounds,
  curvePathPolyline,
  shortcutPolyline,
  smoothOrthogonalPath,
  type RouteCurvePath,
} from "./smooth-path";
import { routeVisibilityCurve } from "./visibility-route";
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

/**
 * Exact route budgets. Beyond ~120 relations the board is dense enough that
 * four anchor candidates match eight-candidate crossing/quality metrics at
 * roughly two-thirds of the A* cost (see route-benchmark.test.ts).
 */
export const LARGE_BOARD_EDGE_THRESHOLD = 120;
export const LARGE_BOARD_MAX_CANDIDATES = 4;

export function exactRouteOptions(
  geometry: RouteGeometryInput,
): RouteEngineOptions {
  return {
    allowOrthogonal: true,
    ...(geometry.edges.length > LARGE_BOARD_EDGE_THRESHOLD
      ? { maxCandidates: LARGE_BOARD_MAX_CANDIDATES }
      : {}),
  };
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
  /** Proper intersections among final rendered paths. */
  crossings: number;
  /** Paths whose control hull leaves the local routing corridor. */
  outOfBoundsEdges: number;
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
    crossings: 0,
    outOfBoundsEdges: 0,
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

interface QualityPath {
  points: Point[];
  bounds: Rect;
}

function pointsBounds(points: Point[]): Rect {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function boundsWithin(inner: Rect, outer: Rect): boolean {
  const epsilon = 1e-6;
  return (
    inner.x >= outer.x - epsilon &&
    inner.y >= outer.y - epsilon &&
    inner.x + inner.width <= outer.x + outer.width + epsilon &&
    inner.y + inner.height <= outer.y + outer.height + epsilon
  );
}

function boundsOverlap(a: Rect, b: Rect): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

function directCurveGeometry(
  start: Point,
  end: Point,
  sourceSide: AnchorSide,
  targetSide: AnchorSide,
  ports?: EdgePorts,
): RouteCurvePath {
  const curve = relationCurvePath({
    source: start,
    target: end,
    sourceSide,
    targetSide,
    bend: ports?.bend,
  });
  return {
    start: { ...start },
    segments: [
      {
        c1: curve.control1,
        c2: curve.control2,
        end: { ...end },
      },
    ],
  };
}

function recordQualityPath(
  stats: RouteEngineStats,
  qualityPaths: QualityPath[],
  polyline: Point[],
  bounds: Rect,
  allowedBounds: Rect,
): void {
  if (!boundsWithin(bounds, allowedBounds)) stats.outOfBoundsEdges += 1;
  qualityPaths.push({ points: polyline, bounds });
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
  const qualityPaths: QualityPath[] = [];
  const out: RouteEdgeResult[] = [];
  const stats = emptyStats();
  const routedBySource = new Map<string, number>();
  const routedByTarget = new Map<string, number>();

  for (const edge of input.edges) {
    const sourceRect = cards.get(edge.source);
    const targetRect = cards.get(edge.target);
    if (!sourceRect || !targetRect) continue;
    stats.edges += 1;
    // Fan-out/fan-in edges receive progressively wider corner corridors so
    // parallel relations do not merge into one visually ambiguous line.
    const sourceLane = routedBySource.get(edge.source) ?? 0;
    const targetLane = routedByTarget.get(edge.target) ?? 0;
    const lane = Math.min(4, Math.max(sourceLane, targetLane));
    routedBySource.set(edge.source, sourceLane + 1);
    routedByTarget.set(edge.target, targetLane + 1);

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
      const directCurve = directCurveGeometry(
        start,
        end,
        sourceSide,
        targetSide,
        edge.ports,
      );
      const allowedBounds = localRouteWindow(sourceRect, targetRect);
      recordQualityPath(
        stats,
        qualityPaths,
        curvePathPolyline(directCurve, 8),
        curvePathBounds(directCurve),
        allowedBounds,
      );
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
      const window = localRouteWindow(sourceRect, targetRect);
      recordQualityPath(
        stats,
        qualityPaths,
        points,
        pointsBounds(points),
        inflateRect(window, chooseCellSize(window)),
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

    let activeWindow = localRouteWindow(sourceRect, targetRect);
    let routed = routeWithinWindow(
      sourceRect,
      targetRect,
      obstacles,
      activeWindow,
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
      if (!retry.degraded) {
        routed = retry;
        activeWindow = wider;
      }
    }
    // buildGrid snaps its origin and adds a fringe cell; allow that same
    // deterministic slack so grid rounding never counts as a bounds failure.
    const allowedBounds = inflateRect(
      activeWindow,
      chooseCellSize(activeWindow),
    );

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
      const bodyObstacles = [sourceRect, targetRect];
      const visibilityCurve = routeVisibilityCurve({
        sourcePort: {
          side: routed.sourceSide,
          point: routed.points[0]!,
        },
        targetPort: {
          side: routed.targetSide,
          point: routed.points[routed.points.length - 1]!,
        },
        sourceRect,
        targetRect,
        obstacles,
        clearance: CLEARANCE,
        referencePath: routed.points,
        window: activeWindow,
        curveMargin: 12 + lane * 10,
      });
      let curve = visibilityCurve;
      if (!curve) {
        const taut = shortcutPolyline(routed.points, {
          obstacles,
          // Keep a little smoothing margin beyond the hard clearance so a
          // shortcut that grazes an inflated corner can still be filleted.
          clearance: CLEARANCE + 4,
          bodyObstacles,
        });
        curve =
          smoothOrthogonalPath(taut, {
            obstacles,
            clearance: CLEARANCE,
            bodyObstacles,
          }) ??
          smoothOrthogonalPath(taut, {
            obstacles,
            clearance: CLEARANCE,
          });
      }
      if (curve) {
        stats.curveEdges += 1;
        stats.smoothEdges += 1;
        const polyline = curvePathPolyline(curve, 4);
        existingRoutes.push(polyline);
        recordQualityPath(
          stats,
          qualityPaths,
          polyline,
          curvePathBounds(curve),
          allowedBounds,
        );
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
    recordQualityPath(
      stats,
      qualityPaths,
      routed.points,
      pointsBounds(routed.points),
      allowedBounds,
    );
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

  for (let index = 0; index < qualityPaths.length; index += 1) {
    const current = qualityPaths[index]!;
    for (let previous = 0; previous < index; previous += 1) {
      const other = qualityPaths[previous]!;
      if (!boundsOverlap(current.bounds, other.bounds)) continue;
      stats.crossings += countPathCrossings(current.points, other.points);
    }
  }

  return { results: out, stats };
}
