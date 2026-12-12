import type { Edge } from "@xyflow/react";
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
import type { Node } from "@xyflow/react";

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
 * Pure function of current RF node geometry + projected edges.
 */
export function applyOrthogonalRoutes(
  edges: Array<Edge<RelationEdgeData>>,
  nodes: Node[],
): Array<Edge<RoutedRelationData>> {
  const geometry = collectCanvasGeometry(nodes);
  if (geometry.cards.size === 0) {
    return edges as Array<Edge<RoutedRelationData>>;
  }

  return edges.map((edge) => {
    const sourceRect = geometry.cards.get(edge.source);
    const targetRect = geometry.cards.get(edge.target);
    if (!sourceRect || !targetRect) {
      return edge as Edge<RoutedRelationData>;
    }

    const routed = gridOrthogonalRouter.route({
      source: sourceRect,
      target: targetRect,
      obstacles: obstaclesForEdge(geometry, edge.source, edge.target),
      clearance: CLEARANCE,
      cellSize: CELL,
    });

    return {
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
    } as Edge<RoutedRelationData>;
  });
}

export function geometrySignature(nodes: Node[]): string {
  return collectCanvasGeometry(nodes).signature;
}
