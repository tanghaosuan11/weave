import type { Edge, Node } from "@xyflow/react";
import { MarkerType } from "@xyflow/react";
import { collectCanvasGeometry } from "../geometry/node-geometry";
import type { RelationEdgeData } from "../adapter/projector";
import { isDirectedRelation } from "../../knowledge/object-type-meta";
import {
  routeRelations,
  type RouteEdgeResult,
  type RouteGeometryInput,
} from "./route-engine";
import {
  sourceHandleId,
  targetHandleId,
  type AnchorSide,
  type Point,
} from "./types";

export interface RoutedRelationData extends RelationEdgeData {
  routePoints?: Point[];
  sourceSide?: AnchorSide;
  targetSide?: AnchorSide;
  routeDegraded?: boolean;
  /** `curve` = clear bezier; `ortho` = obstacle-avoiding polyline. */
  routeMode?: "curve" | "ortho";
}

/** Everything the scheduler needs for one settled board state. */
export interface RouteRequest {
  /** Geometry + relation revisions; used to coalesce duplicate updates. */
  signature: string;
  edges: Array<Edge<RelationEdgeData>>;
  geometry: RouteGeometryInput;
}

function edgeSignature(edges: Array<Edge<RelationEdgeData>>): string {
  return edges
    .map((edge) => {
      const revision = (edge.data as RelationEdgeData | undefined)
        ?.relationRevision;
      return `${edge.id}:${edge.source}:${edge.target}:${revision ?? ""}`;
    })
    .join("|");
}

/** Build the slim, React Flow-free request shared by main thread and Worker. */
export function routeRequestFromNodes(
  nodes: Node[],
  edges: Array<Edge<RelationEdgeData>>,
): RouteRequest {
  const geometry = collectCanvasGeometry(nodes);
  return {
    signature: `${geometry.signature}|${edgeSignature(edges)}`,
    edges,
    geometry: {
      cards: [...geometry.cards].map(([id, rect]) => ({ id, rect })),
      sections: [...geometry.sections.values()],
      edges: edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
      })),
    },
  };
}

export function applyRouteResults(
  edges: Array<Edge<RelationEdgeData>>,
  results: RouteEdgeResult[],
): Array<Edge<RoutedRelationData>> {
  if (results.length === 0) return edges as Array<Edge<RoutedRelationData>>;
  const byId = new Map(results.map((result) => [result.edgeId, result]));

  return edges.map((edge) => {
    const result = byId.get(edge.id);
    if (!result) return edge as Edge<RoutedRelationData>;
    const base = edge.data as RelationEdgeData;
    const directed = isDirectedRelation(base.relationType);
    return {
      ...edge,
      sourceHandle: sourceHandleId(result.sourceSide),
      targetHandle: targetHandleId(result.targetSide),
      markerEnd: directed
        ? { type: MarkerType.ArrowClosed, width: 14, height: 14 }
        : undefined,
      data: {
        ...base,
        routePoints: result.points,
        sourceSide: result.sourceSide,
        targetSide: result.targetSide,
        routeDegraded: result.degraded,
        routeMode: result.mode,
      },
    } as Edge<RoutedRelationData>;
  });
}

/** Cheap route for immediate feedback while the exact pass is running. */
export function applyFastRoutes(
  request: RouteRequest,
): Array<Edge<RoutedRelationData>> {
  return applyRouteResults(
    request.edges,
    routeRelations(request.geometry, { allowOrthogonal: false }),
  );
}

/**
 * Synchronous exact router, kept for tests and callers that do not need the
 * Worker path. Obstacle-avoiding A* runs here.
 */
export function applyOrthogonalRoutes(
  edges: Array<Edge<RelationEdgeData>>,
  nodes: Node[],
): Array<Edge<RoutedRelationData>> {
  const request = routeRequestFromNodes(nodes, edges);
  return applyRouteResults(
    edges,
    routeRelations(request.geometry, { allowOrthogonal: true }),
  );
}

export function geometrySignature(nodes: Node[]): string {
  return collectCanvasGeometry(nodes).signature;
}
