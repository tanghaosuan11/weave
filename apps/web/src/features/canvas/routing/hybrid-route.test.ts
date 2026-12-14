import { describe, expect, it } from "vitest";
import {
  applyFastRoutes,
  applyRouteResults,
  routeRequestFromNodes,
} from "./apply-routes";
import { routeRelations } from "./route-engine";
import { centerDistance, segmentHitsObstacles } from "./line-clear";
import type { Node, Edge } from "@xyflow/react";
import type { RelationEdgeData } from "../adapter/projector";

function exactRoutes(
  edges: Array<Edge<RelationEdgeData>>,
  nodes: Node[],
): ReturnType<typeof applyRouteResults> {
  const request = routeRequestFromNodes(nodes, edges);
  return applyRouteResults(
    edges,
    routeRelations(request.geometry, { allowOrthogonal: true }),
  );
}

function relationEdge(revision = "r1-rev"): Edge<RelationEdgeData> {
  return {
    id: "e1",
    source: "a",
    target: "b",
    type: "relation",
    data: {
      relationId: "r1",
      relationRevision: revision,
      relationType: "related_to",
      reviewStatus: "unreviewed",
    },
  };
}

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

describe("hybrid exact routing", () => {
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

    const routed = exactRoutes(edges, nodes);
    expect(routed[0]?.data?.routeMode).toBe("curve");
    expect(routed[0]?.data?.routePoints).toBeUndefined();
    expect(routed[0]?.markerEnd).toBeUndefined();
    expect(routed[0]?.data?.ports).toMatchObject({
      source: { side: "right" },
      target: { side: "left" },
    });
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

    const routed = exactRoutes(edges, nodes);
    expect(routed[0]?.data?.routeMode).toBe("ortho");
    expect(routed[0]?.data?.routePoints?.length).toBeGreaterThanOrEqual(2);
    expect(routed[0]?.markerEnd).toBeTruthy();
  });

  it("keeps close cards on a curve", () => {
    const a = { x: 0, y: 0, width: 100, height: 80 };
    const b = { x: 40, y: 100, width: 100, height: 80 };
    expect(centerDistance(a, b)).toBeLessThan(200);
  });

  it("uses vertical logical ports with valid React Flow handles", () => {
    const nodes = [card("a", 0, 0), card("b", 0, 300)];
    const routed = exactRoutes([relationEdge()], nodes);

    expect(routed[0]?.data?.ports).toMatchObject({
      source: { side: "bottom" },
      target: { side: "top" },
    });
    expect(routed[0]?.sourceHandle).toBe("s-right");
    expect(routed[0]?.targetHandle).toBe("t-right");
  });

  it("avoids blockers on a large adaptive-grid span", () => {
    const blocker = { x: 800, y: 800, width: 200, height: 200 };
    const nodes = [
      card("a", 0, 0),
      card("b", 1800, 1800),
      card("block", blocker.x, blocker.y, blocker.width, blocker.height),
    ];
    const routed = exactRoutes([relationEdge()], nodes);
    const points = routed[0]?.data?.routePoints ?? [];

    expect(routed[0]?.data?.routeMode).toBe("ortho");
    expect(points.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < points.length; i += 1) {
      expect(
        segmentHitsObstacles(points[i - 1]!, points[i]!, [blocker], 8),
      ).toBe(false);
    }
  });

  it("does not tunnel past a card adjacent to the source", () => {
    const blocker = { x: 120, y: -20, width: 160, height: 220 };
    const nodes = [
      card("a", 0, 0),
      card("b", 1800, 1800),
      card("block", blocker.x, blocker.y, blocker.width, blocker.height),
    ];
    const routed = exactRoutes([relationEdge()], nodes);
    const points = routed[0]?.data?.routePoints ?? [];

    expect(routed[0]?.data?.routeMode).toBe("ortho");
    expect(routed[0]?.data?.routeDegraded).toBe(false);
    for (let i = 1; i < points.length; i += 1) {
      expect(
        segmentHitsObstacles(points[i - 1]!, points[i]!, [blocker], 8),
      ).toBe(false);
    }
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

describe("route request signature", () => {
  it("is stable across equivalent snapshot refreshes", () => {
    const nodes = [card("a", 0, 0), card("b", 400, 0)];
    const first = routeRequestFromNodes(nodes, [relationEdge()]);
    const second = routeRequestFromNodes(
      nodes.map((node) => ({ ...node, position: { ...node.position } })),
      [relationEdge()],
    );

    expect(second.signature).toBe(first.signature);
  });

  it("changes when relation revisions change", () => {
    const nodes = [card("a", 0, 0), card("b", 400, 0)];
    const first = routeRequestFromNodes(nodes, [relationEdge("rev-1")]);
    const second = routeRequestFromNodes(nodes, [relationEdge("rev-2")]);

    expect(second.signature).not.toBe(first.signature);
  });

  it("changes when card geometry moves", () => {
    const edges = [relationEdge()];
    const first = routeRequestFromNodes(
      [card("a", 0, 0), card("b", 400, 0)],
      edges,
    );
    const second = routeRequestFromNodes(
      [card("a", 0, 0), card("b", 440, 0)],
      edges,
    );

    expect(second.signature).not.toBe(first.signature);
  });
});
