import type { Edge, Node } from "@xyflow/react";
import { MarkerType } from "@xyflow/react";
import { collectCanvasGeometry } from "../geometry/node-geometry";
import type { RelationEdgeData } from "../adapter/projector";
import { isDirectedRelation } from "../../knowledge/object-type-meta";
import {
  routeRelations,
  type RouteEdgeResult,
  type RouteGeometryInput,
  type RouteMode,
} from "./route-engine";
import type { RouteCurvePath } from "./smooth-path";
import { allocatePorts, type EdgePorts } from "./ports";
import { relationColor } from "./edge-style";
import {
  sourceHandleId,
  targetHandleId,
  type AnchorSide,
  type Point,
} from "./types";

export interface RoutedRelationData extends RelationEdgeData {
  routePoints?: Point[];
  routeCurve?: RouteCurvePath;
  sourceSide?: AnchorSide;
  targetSide?: AnchorSide;
  ports?: EdgePorts;
  routeDegraded?: boolean;
  /**
   * `curve` = clear dynamic bezier; `smooth` = A* corridor smoothed into a
   * validated cubic chain; `ortho` = polyline fallback.
   */
  routeMode?: RouteMode;
}

/** Everything the scheduler needs for one settled board state. */
export interface RouteRequest {
  /** Geometry + relation revisions; used to coalesce duplicate updates. */
  signature: string;
  edges: Array<Edge<RelationEdgeData>>;
  geometry: RouteGeometryInput;
}

/**
 * React Flow still needs a real handle id to compute an edge anchor. Top and
 * bottom presentation ports use the nearest real left/right handle as their
 * topology anchor; RelationEdge renders from the logical port instead.
 */
function topologyHandleSide(side: AnchorSide): "left" | "right" {
  return side === "left" ? "left" : "right";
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

/** Ports from the currently displayed routed edges, used as stability hints. */
export function previousPortsFromEdges(
  edges: Array<Edge<RelationEdgeData>>,
): Map<string, EdgePorts> {
  const ports = new Map<string, EdgePorts>();
  for (const edge of edges) {
    const edgePorts = (edge.data as RoutedRelationData | undefined)?.ports;
    if (edgePorts) ports.set(edge.id, edgePorts);
  }
  return ports;
}

/** Build the slim, React Flow-free request shared by main thread and Worker. */
export function routeRequestFromNodes(
  nodes: Node[],
  edges: Array<Edge<RelationEdgeData>>,
  previousPorts?: ReadonlyMap<string, EdgePorts>,
): RouteRequest {
  const geometry = collectCanvasGeometry(nodes);
  const cards = [...geometry.cards].map(([id, rect]) => ({ id, rect }));
  const ports = allocatePorts(
    cards,
    edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
    })),
    { previousPorts },
  );
  const portSignature = edges
    .map((edge) => {
      const port = ports.get(edge.id);
      return port
        ? `${edge.id}:${port.source.side}:${port.source.offset.toFixed(3)}:${port.target.side}:${port.target.offset.toFixed(3)}`
        : `${edge.id}:none`;
    })
    .join("|");
  return {
    signature: `${geometry.signature}|${edgeSignature(edges)}|${portSignature}`,
    edges,
    geometry: {
      cards,
      sections: [...geometry.sections.values()],
      edges: edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        ports: ports.get(edge.id),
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
      sourceHandle: sourceHandleId(topologyHandleSide(result.sourceSide)),
      targetHandle: targetHandleId(topologyHandleSide(result.targetSide)),
      markerEnd: directed
        ? {
            type: MarkerType.ArrowClosed,
            width: 14,
            height: 14,
            color: relationColor(base.relationType),
          }
        : undefined,
      data: {
        ...base,
        routePoints: result.points,
        routeCurve: result.curve,
        sourceSide: result.sourceSide,
        targetSide: result.targetSide,
        ports: result.ports,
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

