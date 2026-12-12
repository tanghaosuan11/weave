import type { Edge, Node } from "@xyflow/react";
import {
  collectCanvasGeometry,
  obstaclesForEdge,
} from "../geometry/node-geometry";
import type { RelationEdgeData } from "../adapter/projector";
import { gridOrthogonalRouter } from "./grid-orthogonal-router";
import {
  sourceHandleId,
  targetHandleId,
  type Point,
  type AnchorSide,
} from "./types";

export interface RoutedRelationData extends RelationEdgeData {
  routePoints?: Point[];
  sourceSide?: AnchorSide;
  targetSide?: AnchorSide;
  routeDegraded?: boolean;
}

const CLEARANCE = 16;
const CELL = 16;

/**
 * Attach orthogonal obstacle-avoiding routes + handle ids to relation edges.
 * Routes sequentially so later edges can penalize crossings with earlier ones.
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

    const routed = gridOrthogonalRouter.route({
      source: sourceRect,
      target: targetRect,
      obstacles: obstaclesForEdge(geometry, edge.source, edge.target),
      clearance: CLEARANCE,
      cellSize: CELL,
      existingRoutes,
    });

    existingRoutes.push(routed.points);
    out.push({
      ...edge,
      sourceHandle: sourceHandleId(routed.sourceSide),
      targetHandle: targetHandleId(routed.targetSide),
      data: {
        ...(edge.data as RelationEdgeData),
        routePoints: routed.points,
        sourceSide: routed.sourceSide,
        targetSide: routed.targetSide,
        routeDegraded: routed.degraded,
      },
    } as Edge<RoutedRelationData>);
  }

  return out;
}

export function geometrySignature(nodes: Node[]): string {
  return collectCanvasGeometry(nodes).signature;
}
