import { describe, expect, it } from "vitest";
import {
  applyFastRoutes,
  applyOrthogonalRoutes,
  routeRequestFromNodes,
} from "./apply-routes";
import { centerDistance, segmentHitsObstacles } from "./line-clear";
import type { Node, Edge } from "@xyflow/react";
import type { RelationEdgeData } from "../adapter/projector";

function card(
  id: string,
  x: number,
  y: number,
  width = 120,
  height = 80,
): Node {
  return {
    id,
    type: "knowledge",
    position: { x, y },
    measured: { width, height },
    data: {},
  };
}

describe("segmentHitsObstacles", () => {
  it("detects a blocker on the open segment", () => {
    expect(
      segmentHitsObstacles(
        { x: 0, y: 40 },
        { x: 300, y: 40 },
        [{ x: 120, y: 0, width: 80, height: 80 }],
        8,
      ),
    ).toBe(true);
  });

  it("passes a clear corridor", () => {
    expect(
      segmentHitsObstacles(
        { x: 0, y: 40 },
        { x: 300, y: 40 },
        [{ x: 120, y: 120, width: 80, height: 80 }],
        8,
      ),
    ).toBe(false);
  });
});

describe("hybrid applyOrthogonalRoutes", () => {
  it("uses a curve when the path is clear", () => {
    const nodes = [card("a", 0, 0), card("b", 320, 0)];
    const edges: Array<Edge<RelationEdgeData>> = [
      {
        id: "e1",
        source: "a",
        target: "b",
        type: "relation",
        data: {
          relationId: "r1",
          relationRevision: "r1-rev",
          relationType: "related_to",
          reviewStatus: "unreviewed",
        },
      },
    ];

    const routed = applyOrthogonalRoutes(edges, nodes);
    expect(routed[0]?.data?.routeMode).toBe("curve");
    expect(routed[0]?.data?.routePoints).toBeUndefined();
    expect(routed[0]?.markerEnd).toBeUndefined();
  });

  it("uses orthogonal routing when blocked and keeps directed arrows", () => {
    const nodes = [
      card("a", 0, 0),
      card("b", 360, 0),
      card("block", 140, -20, 120, 120),
    ];
    const edges: Array<Edge<RelationEdgeData>> = [
      {
        id: "e1",
        source: "a",
        target: "b",
        type: "relation",
        data: {
          relationId: "r1",
          relationRevision: "r1-rev",
          relationType: "supports",
          reviewStatus: "unreviewed",
        },
      },
    ];

    const routed = applyOrthogonalRoutes(edges, nodes);
    expect(routed[0]?.data?.routeMode).toBe("ortho");
    expect(routed[0]?.data?.routePoints?.length).toBeGreaterThanOrEqual(2);
    expect(routed[0]?.markerEnd).toBeTruthy();
  });

  it("keeps close cards on a curve", () => {
    const a = { x: 0, y: 0, width: 100, height: 80 };
    const b = { x: 40, y: 100, width: 100, height: 80 };
    expect(centerDistance(a, b)).toBeLessThan(200);
  });

  it("builds a cheap orthogonal fallback without running A*", () => {
    const nodes = [
      card("a", 0, 0),
      card("b", 360, 0),
      card("block", 140, -20, 120, 120),
    ];
    const edges: Array<Edge<RelationEdgeData>> = [
      {
        id: "e1",
        source: "a",
        target: "b",
        type: "relation",
        data: {
          relationId: "r1",
          relationRevision: "r1-rev",
          relationType: "supports",
          reviewStatus: "unreviewed",
        },
      },
    ];

    const routed = applyFastRoutes(routeRequestFromNodes(nodes, edges));
    expect(routed[0]?.data?.routeMode).toBe("ortho");
    expect(routed[0]?.data?.routeDegraded).toBe(true);
    expect(routed[0]?.data?.routePoints?.length).toBeGreaterThanOrEqual(2);
  });
});
