import { describe, expect, it } from "vitest";
import type { Edge, Node } from "@xyflow/react";
import type { RelationType } from "@thinking/core";
import type { RelationEdgeData } from "../adapter/projector";
import {
  applyRouteResults,
  previousPortsFromEdges,
  routeRequestFromNodes,
} from "./apply-routes";
import {
  chooseCellSize,
  localRouteWindow,
  routeRelationsDetailed,
} from "./route-engine";
import {
  curvePathBounds,
  curvePathHitsObstacles,
} from "./smooth-path";
import { portPoint } from "./ports";
import { inflateRect } from "./types";

function card(
  id: string,
  x: number,
  y: number,
  width = 200,
  height = 120,
): Node {
  return {
    id,
    type: "knowledge",
    position: { x, y },
    measured: { width, height },
    style: { width, height },
    data: {},
  };
}

function relation(
  id: string,
  source: string,
  target: string,
  type: RelationType = "related_to",
): Edge<RelationEdgeData> {
  return {
    id,
    source,
    target,
    type: "relation",
    data: {
      relationId: id,
      relationRevision: "r1",
      relationType: type,
      reviewStatus: "unreviewed",
    },
  };
}

describe("edge visual fixture", () => {
  // 3×3 grid around a blocking card, plus reciprocal and parallel relations.
  const nodes = [
    card("a", 0, 0),
    card("b", 320, 0),
    card("c", 640, 0),
    card("d", 0, 260),
    card("e", 320, 260),
    card("f", 640, 260),
    card("g", 0, 520),
    card("h", 320, 520),
    card("i", 640, 520),
    card("block", 440, -20, 80, 160),
  ];
  const edges = [
    relation("a-b", "a", "b", "supports"),
    relation("b-a", "b", "a", "contradicts"),
    relation("a-d", "a", "d", "depends_on"),
    relation("c-f-1", "c", "f", "related_to"),
    relation("c-f-2", "c", "f", "related_to"),
    relation("a-e", "a", "e", "causes"),
    relation("b-c", "b", "c", "supports"),
    relation("h-i", "h", "i", "part_of"),
  ];

  it("allocates four-side ports with stable parallel/reciprocal separation", () => {
    const request = routeRequestFromNodes(nodes, edges);
    const ports = new Map(
      request.geometry.edges.map((edge) => [edge.id, edge.ports]),
    );

    expect(ports.get("a-b")?.source.side).toBe("right");
    expect(ports.get("a-b")?.target.side).toBe("left");
    expect(ports.get("a-d")?.source.side).toBe("bottom");
    expect(ports.get("a-d")?.target.side).toBe("top");

    expect(ports.get("a-b")?.bend).toBe(1);
    expect(ports.get("b-a")?.bend).toBe(-1);

    expect(ports.get("c-f-1")?.source.side).toBe("bottom");
    expect(ports.get("c-f-1")?.target.side).toBe("top");
    expect(ports.get("c-f-1")?.source.offset).not.toBe(
      ports.get("c-f-2")?.source.offset,
    );
    expect(ports.get("c-f-1")?.bend).not.toBe(ports.get("c-f-2")?.bend);
  });

  it("routes clear curves and smooth blocked paths from the same ports", () => {
    const request = routeRequestFromNodes(nodes, edges);
    const { results, stats } = routeRelationsDetailed(request.geometry, {
      allowOrthogonal: true,
    });
    const routed = applyRouteResults(edges, results);
    const byId = new Map(routed.map((edge) => [edge.id, edge]));

    expect(stats.degradedEdges).toBe(0);
    expect(stats.smoothFallbackEdges).toBe(0);
    expect(stats.smoothEdges).toBeGreaterThan(0);
    expect(stats.outOfBoundsEdges).toBe(0);
    expect(Number.isInteger(stats.crossings)).toBe(true);
    expect(byId.get("a-d")?.data?.routeMode).toBe("curve");
    expect(byId.get("a-d")?.data?.routeCurve).toBeUndefined();
    expect(byId.get("a-d")?.data?.ports?.source.side).toBe("bottom");
    expect(byId.get("a-d")?.sourceHandle).toBe("s-right");
    expect(byId.get("a-d")?.targetHandle).toBe("t-right");

    const blocked = byId.get("b-c");
    expect(blocked?.data?.routeMode).toBe("smooth");
    expect(blocked?.data?.routePoints).toBeUndefined();
    const blockedPorts = blocked?.data?.ports;
    const sourceRect = { x: 320, y: 0, width: 200, height: 120 };
    const targetRect = { x: 640, y: 0, width: 200, height: 120 };
    const curve = blocked?.data?.routeCurve;
    expect(curve?.start).toEqual(
      portPoint(sourceRect, blockedPorts!.source),
    );
    expect(curve?.segments[curve.segments.length - 1]?.end).toEqual(
      portPoint(targetRect, blockedPorts!.target),
    );
    expect(
      curvePathHitsObstacles(
        curve!,
        [{ x: 440, y: -20, width: 80, height: 160 }],
        16,
      ),
    ).toBe(false);
    const window = localRouteWindow(sourceRect, targetRect);
    const allowed = inflateRect(window, chooseCellSize(window));
    const bounds = curvePathBounds(curve!);
    expect(bounds.x).toBeGreaterThanOrEqual(allowed.x);
    expect(bounds.y).toBeGreaterThanOrEqual(allowed.y);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(
      allowed.x + allowed.width,
    );
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(
      allowed.y + allowed.height,
    );

    // A previous-port hint should keep existing edges anchored on edit.
    const previous = previousPortsFromEdges(routed);
    const edited = routeRequestFromNodes(
      nodes,
      edges.filter((edge) => edge.id !== "b-c"),
      previous,
    );
    const editedPorts = new Map(
      edited.geometry.edges.map((edge) => [edge.id, edge.ports]),
    );
    expect(editedPorts.get("a-b")?.source.offset).toBe(
      byId.get("a-b")?.data?.ports?.source.offset,
    );
  });
});
