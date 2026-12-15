import { describe, expect, it } from "vitest";
import {
  chooseCellSize,
  localRouteWindow,
  obstaclesInRouteWindow,
  routeRelationsDetailed,
} from "./route-engine";
import { curvePathBounds } from "./smooth-path";
import { inflateRect, type Rect } from "./types";

const source: Rect = { x: 0, y: 0, width: 100, height: 80 };
const target: Rect = { x: 300, y: 0, width: 100, height: 80 };

describe("localRouteWindow", () => {
  it("wraps the endpoints with the requested padding", () => {
    expect(localRouteWindow(source, target, 100)).toEqual({
      x: -100,
      y: -100,
      width: 600,
      height: 280,
    });
  });
});

describe("obstaclesInRouteWindow", () => {
  it("excludes obstacles that cannot influence the local path", () => {
    const far: Rect = { x: 5000, y: 5000, width: 100, height: 100 };
    const window = localRouteWindow(source, target);

    expect(obstaclesInRouteWindow([far], window, 16)).toEqual([]);
  });

  it("keeps obstacles inside the window and near its clearance edge", () => {
    const inside: Rect = { x: 160, y: -20, width: 80, height: 120 };
    const window = localRouteWindow(source, target);
    const nearEdge: Rect = {
      x: window.x - 8,
      y: 120,
      width: 40,
      height: 40,
    };

    expect(obstaclesInRouteWindow([inside, nearEdge], window, 16)).toEqual([
      inside,
      nearEdge,
    ]);
  });
});

describe("chooseCellSize", () => {
  it("keeps small windows on the fine grid", () => {
    expect(chooseCellSize({ x: 0, y: 0, width: 600, height: 400 })).toBe(16);
  });

  it("coarsens large windows and caps the cell size", () => {
    expect(
      chooseCellSize({ x: 0, y: 0, width: 2000, height: 2000 }),
    ).toBe(24);
    expect(
      chooseCellSize({ x: 0, y: 0, width: 5000, height: 5000 }),
    ).toBe(48);
  });
});

describe("routeRelationsDetailed stats", () => {
  it("counts a clear edge as a curve without running A*", () => {
    const { results, stats } = routeRelationsDetailed({
      cards: [
        { id: "a", rect: { x: 0, y: 0, width: 100, height: 80 } },
        { id: "b", rect: { x: 300, y: 0, width: 100, height: 80 } },
      ],
      sections: [],
      edges: [{ id: "e1", source: "a", target: "b" }],
    });

    expect(results[0]?.mode).toBe("curve");
    expect(stats.edges).toBe(1);
    expect(stats.curveEdges).toBe(1);
    expect(stats.orthoEdges).toBe(0);
    expect(stats.astarCalls).toBe(0);
    expect(stats.gridCells).toBe(0);
  });

  it("routes from logical ports and returns them", () => {
    const ports = {
      source: { side: "right" as const, offset: 0.25 },
      target: { side: "left" as const, offset: 0.75 },
    };
    const { results } = routeRelationsDetailed({
      cards: [
        { id: "a", rect: { x: 0, y: 0, width: 100, height: 80 } },
        { id: "b", rect: { x: 600, y: 0, width: 100, height: 80 } },
        { id: "block", rect: { x: 250, y: -50, width: 100, height: 180 } },
      ],
      sections: [],
      edges: [{ id: "e1", source: "a", target: "b", ports }],
    });
    const curve = results[0]?.curve;

    expect(results[0]?.ports).toEqual(ports);
    expect(results[0]?.mode).toBe("smooth");
    expect(results[0]?.points).toBeUndefined();
    expect(curve?.start).toEqual({ x: 100, y: 20 });
    expect(curve?.segments[curve.segments.length - 1]?.end).toEqual({
      x: 600,
      y: 60,
    });
  });

  it("smooths an A* pass and accounts for its grid usage", () => {
    const { results, stats } = routeRelationsDetailed({
      cards: [
        { id: "a", rect: { x: 0, y: 0, width: 100, height: 80 } },
        { id: "b", rect: { x: 600, y: 0, width: 100, height: 80 } },
        { id: "block", rect: { x: 250, y: -50, width: 100, height: 180 } },
      ],
      sections: [],
      edges: [{ id: "e1", source: "a", target: "b" }],
    });

    expect(results[0]?.mode).toBe("smooth");
    expect(results[0]?.curve).toBeDefined();
    expect(stats.edges).toBe(1);
    expect(stats.curveEdges).toBe(1);
    expect(stats.smoothEdges).toBe(1);
    expect(stats.orthoEdges).toBe(0);
    expect(stats.degradedEdges).toBe(0);
    expect(stats.astarCalls).toBeGreaterThan(0);
    expect(stats.astarExpansions).toBeGreaterThan(0);
    expect(stats.gridCells).toBeGreaterThan(0);
    expect(stats.maxGridCells).toBeGreaterThan(0);
    expect(stats.candidatePaths).toBeGreaterThan(0);
    expect(stats.outOfBoundsEdges).toBe(0);
  });

  it("keeps smoothed curves inside the local corridor bounds", () => {
    const source: Rect = { x: 0, y: 0, width: 100, height: 80 };
    const target: Rect = { x: 600, y: 0, width: 100, height: 80 };
    const { results, stats } = routeRelationsDetailed({
      cards: [
        { id: "a", rect: source },
        { id: "b", rect: target },
        { id: "block", rect: { x: 250, y: -50, width: 100, height: 180 } },
      ],
      sections: [],
      edges: [{ id: "e1", source: "a", target: "b" }],
    });
    const bounds = curvePathBounds(results[0]!.curve!);
    const window = localRouteWindow(source, target);
    const allowed = inflateRect(window, chooseCellSize(window));

    expect(bounds.x).toBeGreaterThanOrEqual(allowed.x);
    expect(bounds.y).toBeGreaterThanOrEqual(allowed.y);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(
      allowed.x + allowed.width,
    );
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(
      allowed.y + allowed.height,
    );
    expect(stats.outOfBoundsEdges).toBe(0);
  });

  it("counts proper crossings between final rendered paths", () => {
    const horizontal = {
      source: { side: "right" as const, offset: 0.5 },
      target: { side: "left" as const, offset: 0.5 },
      bend: 0 as const,
    };
    const vertical = {
      source: { side: "bottom" as const, offset: 0.5 },
      target: { side: "top" as const, offset: 0.5 },
      bend: 0 as const,
    };
    const { results, stats } = routeRelationsDetailed({
      cards: [
        { id: "left", rect: { x: 0, y: 160, width: 100, height: 80 } },
        { id: "right", rect: { x: 600, y: 160, width: 100, height: 80 } },
        { id: "top", rect: { x: 300, y: 0, width: 100, height: 80 } },
        { id: "bottom", rect: { x: 300, y: 400, width: 100, height: 80 } },
      ],
      sections: [],
      edges: [
        { id: "h", source: "left", target: "right", ports: horizontal },
        { id: "v", source: "top", target: "bottom", ports: vertical },
      ],
    });

    expect(results.map((result) => result.mode)).toEqual(["curve", "curve"]);
    expect(stats.crossings).toBe(1);
    expect(stats.outOfBoundsEdges).toBe(0);
  });

  it("keeps a degraded orthogonal fallback when orthogonal routing is off", () => {
    const { results, stats } = routeRelationsDetailed(
      {
        cards: [
          { id: "a", rect: { x: 0, y: 0, width: 100, height: 80 } },
          { id: "b", rect: { x: 600, y: 0, width: 100, height: 80 } },
          { id: "block", rect: { x: 250, y: -50, width: 100, height: 180 } },
        ],
        sections: [],
        edges: [{ id: "e1", source: "a", target: "b" }],
      },
      { allowOrthogonal: false },
    );

    expect(results[0]?.mode).toBe("ortho");
    expect(results[0]?.curve).toBeUndefined();
    expect(results[0]?.points?.length).toBeGreaterThanOrEqual(2);
    expect(stats.orthoEdges).toBe(1);
    expect(stats.degradedEdges).toBe(1);
    expect(stats.smoothFallbackEdges).toBe(0);
  });
});
