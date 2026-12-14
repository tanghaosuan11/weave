import {
  directOrthogonalPath,
  rankAnchorPairs,
} from "./anchor-selector";
import { gridOrthogonalRouter } from "./grid-orthogonal-router";
import { centerDistance, segmentHitsObstacles } from "./line-clear";
import { simplifyOrthogonalPath } from "./path-simplifier";
import {
  anchorPoint,
  type AnchorSide,
  type Point,
  type Rect,
} from "./types";

const CLEARANCE = 16;
const CELL = 16;
/** Below this center distance, prefer a short curve even near clutter. */
const CLOSE_CURVE_PX = 200;

export interface RouteCardGeometry {
  id: string;
  rect: Rect;
}

export interface RouteEdgeInput {
  id: string;
  source: string;
  target: string;
}

export interface RouteGeometryInput {
  cards: RouteCardGeometry[];
  sections: Rect[];
  edges: RouteEdgeInput[];
}

export interface RouteEdgeResult {
  edgeId: string;
  sourceSide: AnchorSide;
  targetSide: AnchorSide;
  /** Omitted for `curve`; polyline for `ortho`. */
  points?: Point[];
  degraded: boolean;
  mode: "curve" | "ortho";
}

export interface RouteEngineOptions {
  /**
   * `false` builds the cheap fallback shown while the exact route runs in a
   * worker: clear pairs stay curves and blocked pairs use a direct L/Z path.
   */
  allowOrthogonal?: boolean;
}

export interface RouteWorkerRequest {
  requestId: number;
  geometry: RouteGeometryInput;
}

export interface RouteWorkerResponse {
  requestId: number;
  results: RouteEdgeResult[];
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

/**
 * Pure relation routing. No React, DOM or React Flow values enter this module,
 * so it can run on the main thread for the fast fallback and inside a Worker
 * for the exact orthogonal pass.
 */
export function routeRelations(
  input: RouteGeometryInput,
  options: RouteEngineOptions = {},
): RouteEdgeResult[] {
  const allowOrthogonal = options.allowOrthogonal !== false;
  const cards = new Map(input.cards.map(({ id, rect }) => [id, rect]));
  const existingRoutes: Point[][] = [];
  const out: RouteEdgeResult[] = [];

  for (const edge of input.edges) {
    const sourceRect = cards.get(edge.source);
    const targetRect = cards.get(edge.target);
    if (!sourceRect || !targetRect) continue;

    const obstacles = obstaclesFor(
      cards,
      input.sections,
      edge.source,
      edge.target,
    );
    const best = rankAnchorPairs(sourceRect, targetRect)[0]!;
    const start = anchorPoint(sourceRect, best.sourceSide);
    const end = anchorPoint(targetRect, best.targetSide);
    const close = centerDistance(sourceRect, targetRect) < CLOSE_CURVE_PX;
    const blocked = segmentHitsObstacles(start, end, obstacles, CLEARANCE);

    if (close || !blocked) {
      out.push({
        edgeId: edge.id,
        sourceSide: best.sourceSide,
        targetSide: best.targetSide,
        degraded: false,
        mode: "curve",
      });
      continue;
    }

    if (!allowOrthogonal) {
      const points = simplifyOrthogonalPath(
        directOrthogonalPath(
          sourceRect,
          targetRect,
          best.sourceSide,
          best.targetSide,
        ),
      );
      out.push({
        edgeId: edge.id,
        sourceSide: best.sourceSide,
        targetSide: best.targetSide,
        points,
        degraded: true,
        mode: "ortho",
      });
      continue;
    }

    const routed = gridOrthogonalRouter.route({
      source: sourceRect,
      target: targetRect,
      obstacles,
      clearance: CLEARANCE,
      cellSize: CELL,
      existingRoutes,
    });

    existingRoutes.push(routed.points);
    out.push({
      edgeId: edge.id,
      sourceSide: routed.sourceSide,
      targetSide: routed.targetSide,
      points: routed.points,
      degraded: routed.degraded,
      mode: "ortho",
    });
  }

  return out;
}
