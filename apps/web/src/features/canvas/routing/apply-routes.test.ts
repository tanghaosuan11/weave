import { describe, expect, it } from "vitest";
import type { Edge } from "@xyflow/react";
import type { RelationEdgeData } from "../adapter/projector";
import { applyRouteResults } from "./apply-routes";
import type { RouteEdgeResult } from "./route-engine";

function relationEdge(
  id: string,
  relationType: RelationEdgeData["relationType"] = "causes",
): Edge<RelationEdgeData> {
  return {
    id,
    source: `${id}-source`,
    target: `${id}-target`,
    type: "relation",
    data: {
      relationId: `relation-${id}`,
      relationRevision: "rev-1",
      relationType,
      reviewStatus: "unreviewed",
    },
  };
}

function result(edgeId: string, offset = 0): RouteEdgeResult {
  return {
    edgeId,
    sourceSide: "right",
    targetSide: "left",
    ports: {
      source: { side: "right", offset: 0.5 },
      target: { side: "left", offset: 0.5 },
    },
    curve: {
      start: { x: 0, y: 0 },
      segments: [
        {
          c1: { x: 10, y: 0 },
          c2: { x: 20, y: offset },
          end: { x: 30, y: offset },
        },
      ],
    },
    degraded: false,
    mode: "curve",
  };
}

describe("applyRouteResults", () => {
  it("keeps edge references stable when a route pass reproduces the same path", () => {
    const edges = [relationEdge("e1"), relationEdge("e2")];
    const first = applyRouteResults(edges, [result("e1"), result("e2")]);
    expect(first).not.toBe(edges);
    expect(first[0]).not.toBe(edges[0]);
    expect(first[0]!.data?.routeMode).toBe("curve");
    expect(first[0]!.markerEnd).toBeTruthy();

    // A new pass returns fresh objects with identical geometry.
    const second = applyRouteResults(first, [result("e1"), result("e2")]);
    expect(second).toBe(first);
    expect(second[0]).toBe(first[0]);
    expect(second[1]).toBe(first[1]);
  });

  it("replaces only edges whose route actually changed", () => {
    const edges = [relationEdge("e1"), relationEdge("e2")];
    const first = applyRouteResults(edges, [result("e1"), result("e2")]);
    const second = applyRouteResults(first, [
      result("e1", 24),
      result("e2"),
    ]);

    expect(second).not.toBe(first);
    expect(second[0]).not.toBe(first[0]);
    expect(second[0]!.data?.routeCurve).toEqual(result("e1", 24).curve);
    expect(second[1]).toBe(first[1]);
  });

  it("returns the same array when every result matches", () => {
    const edges = [relationEdge("e1", "related_to")];
    const first = applyRouteResults(edges, [result("e1")]);
    const second = applyRouteResults(first, [result("e1")]);
    expect(second).toBe(first);
    expect(first[0]!.markerEnd).toBeUndefined();
  });
});
