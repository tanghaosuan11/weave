import type { Edge, Node } from "@xyflow/react";
import { MarkerType } from "@xyflow/react";
import {
  collectCanvasGeometry,
  obstaclesForEdge,
} from "../geometry/node-geometry";
import type { RelationEdgeData } from "../adapter/projector";
import { rankAnchorPairs } from "./anchor-selector";
import { gridOrthogonalRouter } from "./grid-orthogonal-router";
import { centerDistance, segmentHitsObstacles } from "./line-clear";
import {
  anchorPoint,
  sourceHandleId,
  targetHandleId,
  type Point,
  type AnchorSide,
} from "./types";
import { isDirectedRelation } from "../../knowledge/object-type-meta";

export interface RoutedRelationData extends RelationEdgeData {
  routePoints?: Point[];
  sourceSide?: AnchorSide;
  targetSide?: AnchorSide;
  routeDegraded?: boolean;
  /** `curve` = clear bezier; `ortho` = obstacle-avoiding polyline. */
  routeMode?: "curve" | "ortho";
}

const CLEARANCE = 16;
const CELL = 16;
/** Below this center distance, prefer a short curve even near clutter. */
const CLOSE_CURVE_PX = 200;

/**
 * Hybrid edge routing:
 * - clear / close pairs → left/right handles + bezier (no frozen polyline)
 * - blocked corridor → orthogonal obstacle-avoiding path
 * Directed relations keep an arrow; symmetric `related_to` does not.
 */
export function applyOrthogonalRoutes(
  edges: Array<Edge<RelationEdgeData>>,
  nodes: Node[],
): Array<Edge<RoutedRelationData>> {
  const geometry = collectCanvasGeometry(nodes);
  if (geometry.cards.size === 0) {
    return edges as Array<Edge<RoutedRelationData>>;
  }

  const existingRoutes: Point[][] = [];
  const out: Array<Edge<RoutedRelationData>> = [];

  for (const edge of edges) {
    const sourceRect = geometry.cards.get(edge.source);
    const targetRect = geometry.cards.get(edge.target);
    if (!sourceRect || !targetRect) {
      out.push(edge as Edge<RoutedRelationData>);
      continue;
    }

    const obstacles = obstaclesForEdge(geometry, edge.source, edge.target);
    const base = edge.data as RelationEdgeData;
    const directed = isDirectedRelation(base.relationType);
    const markerEnd = directed
      ? { type: MarkerType.ArrowClosed, width: 14, height: 14 }
      : undefined;

    const ranked = rankAnchorPairs(sourceRect, targetRect);
    const best = ranked[0]!;
    const start = anchorPoint(sourceRect, best.sourceSide);
    const end = anchorPoint(targetRect, best.targetSide);
    const close = centerDistance(sourceRect, targetRect) < CLOSE_CURVE_PX;
    const blocked = segmentHitsObstacles(start, end, obstacles, CLEARANCE);

    if (close || !blocked) {
      out.push({
        ...edge,
        sourceHandle: sourceHandleId(best.sourceSide),
        targetHandle: targetHandleId(best.targetSide),
        markerEnd,
        data: {
          ...base,
          routePoints: undefined,
          sourceSide: best.sourceSide,
          targetSide: best.targetSide,
          routeDegraded: false,
          routeMode: "curve",
        },
      } as Edge<RoutedRelationData>);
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
      ...edge,
      sourceHandle: sourceHandleId(routed.sourceSide),
      targetHandle: targetHandleId(routed.targetSide),
      markerEnd,
      data: {
        ...base,
        routePoints: routed.points,
        sourceSide: routed.sourceSide,
        targetSide: routed.targetSide,
        routeDegraded: routed.degraded,
        routeMode: "ortho",
      },
    } as Edge<RoutedRelationData>);
  }

  return out;
}

export function geometrySignature(nodes: Node[]): string {
  return collectCanvasGeometry(nodes).signature;
}
