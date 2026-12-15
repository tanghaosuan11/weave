import { describe, expect, it } from "vitest";
import { segmentHitsObstacles } from "./line-clear";
import {
  curvePathBounds,
  curvePathHitsObstacles,
  curvePathMidpoint,
  curvePathPolyline,
  curvePathToSvg,
  segmentEntersOpenRect,
  shortcutPolyline,
  smoothOrthogonalPath,
  smoothTautPath,
} from "./smooth-path";
import type { Point, Rect } from "./types";

describe("segmentEntersOpenRect", () => {
  const rect: Rect = { x: 10, y: 10, width: 20, height: 20 };

  it("detects crossing the interior", () => {
    expect(
      segmentEntersOpenRect(
        { x: 0, y: 20 },
        { x: 40, y: 20 },
        rect,
      ),
    ).toBe(true);
  });

  it("allows touching the boundary", () => {
    expect(
      segmentEntersOpenRect(
        { x: 0, y: 10 },
        { x: 40, y: 10 },
        rect,
      ),
    ).toBe(false);
    expect(
      segmentEntersOpenRect(
        { x: 30, y: 0 },
        { x: 30, y: 40 },
        rect,
      ),
    ).toBe(false);
  });
});

describe("shortcutPolyline", () => {
  it("collapses a clear staircase detour into a straight run", () => {
    const path = shortcutPolyline(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 80 },
        { x: 100, y: 80 },
        { x: 100, y: 0 },
        { x: 110, y: 0 },
      ],
      { obstacles: [], clearance: 0 },
    );
    expect(path).toEqual([
      { x: 0, y: 0 },
      { x: 110, y: 0 },
    ]);
  });

  it("keeps a diagonal detour clear of inflated obstacles", () => {
    const obstacle: Rect = { x: 80, y: -5, width: 30, height: 20 };
    const path = shortcutPolyline(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 70 },
        { x: 120, y: 70 },
        { x: 120, y: 0 },
        { x: 130, y: 0 },
      ],
      { obstacles: [obstacle], clearance: 8 },
    );
    expect(path.length).toBeLessThan(6);
    for (let index = 1; index < path.length; index += 1) {
      expect(
        segmentHitsObstacles(path[index - 1]!, path[index]!, [obstacle], 8),
      ).toBe(false);
    }
  });

  it("does not cut through a zero-clearance body obstacle", () => {
    const body: Rect = { x: 40, y: -10, width: 30, height: 20 };
    const path = shortcutPolyline(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 80 },
        { x: 100, y: 80 },
        { x: 100, y: 0 },
        { x: 110, y: 0 },
      ],
      { obstacles: [], clearance: 0, bodyObstacles: [body] },
    );
    expect(path.length).toBeGreaterThan(2);
    for (let index = 1; index < path.length; index += 1) {
      expect(
        segmentEntersOpenRect(path[index - 1]!, path[index]!, body),
      ).toBe(false);
    }
  });
});

describe("smoothTautPath", () => {
  it("fits a continuous cubic chain through a diagonal corridor", () => {
    const points: Point[] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 160, y: 100 },
      { x: 260, y: 100 },
    ];
    const path = smoothTautPath(points, {
      obstacles: [],
      clearance: 16,
    })!;
    expect(path).not.toBeNull();
    expect(path.start).toEqual({ x: 0, y: 0 });
    expect(path.segments).toHaveLength(points.length - 1);
    const last = path.segments[path.segments.length - 1]!;
    expect(last.end).toEqual({ x: 260, y: 100 });
    // Port tangents follow the first/last corridor segment.
    expect(path.segments[0]!.c1.y).toBeCloseTo(0, 6);
    expect(path.segments[0]!.c1.x).toBeGreaterThan(0);
    expect(last.c2.y).toBeCloseTo(100, 6);
    expect(last.c2.x).toBeLessThan(260);
  });

  it("reduces tension or falls back until the spline clears obstacles", () => {
    const obstacle: Rect = { x: 160, y: 12, width: 28, height: 60 };
    const path = smoothTautPath(
      [
        { x: 0, y: 0 },
        { x: 200, y: 0 },
        { x: 200, y: 200 },
      ],
      { obstacles: [obstacle], clearance: 10 },
    );
    expect(path).not.toBeNull();
    expect(curvePathHitsObstacles(path!, [obstacle], 10)).toBe(false);
  });
});

describe("smoothOrthogonalPath", () => {
  const lShape: Point[] = [
    { x: 0, y: 0 },
    { x: 200, y: 0 },
    { x: 200, y: 200 },
  ];

  it("turns a right-angle corner into a continuous cubic chain", () => {
    const path = smoothOrthogonalPath(lShape, {
      obstacles: [],
      clearance: 16,
    });
    expect(path).not.toBeNull();
    expect(path!.start).toEqual({ x: 0, y: 0 });
    expect(path!.segments.length).toBeGreaterThanOrEqual(3);
    const last = path!.segments[path!.segments.length - 1]!;
    expect(last.end).toEqual({ x: 200, y: 200 });

    // The middle cubic turns the corner with handles on both legs.
    const turn = path!.segments[1]!;
    expect(turn.c1.y).toBeCloseTo(0, 6);
    expect(turn.c1.x).toBeLessThan(200);
    expect(turn.c2.x).toBeCloseTo(200, 6);
    expect(turn.c2.y).toBeGreaterThan(0);

    const svg = curvePathToSvg(path!);
    expect(svg.startsWith("M 0 0 C ")).toBe(true);
    expect(svg).toContain("200 200");
  });

  it("returns a straight cubic for a two-point path", () => {
    const path = smoothOrthogonalPath(
      [
        { x: 0, y: 0 },
        { x: 120, y: 0 },
      ],
      { obstacles: [], clearance: 16 },
    );
    expect(path?.segments).toHaveLength(1);
    expect(path?.segments[0]?.end).toEqual({ x: 120, y: 0 });
    expect(path?.segments[0]?.c1).toEqual({ x: 40, y: 0 });
    // Straight cubic runs emit only their endpoints when flattened.
    expect(curvePathPolyline(path!, 12)).toHaveLength(2);
  });

  it("shrinks the fillet when a wide corner would clip clearance", () => {
    const obstacle: Rect = { x: 160, y: 12, width: 28, height: 60 };
    const open = smoothOrthogonalPath(lShape, {
      obstacles: [],
      clearance: 10,
    })!;
    const tightened = smoothOrthogonalPath(lShape, {
      obstacles: [obstacle],
      clearance: 10,
    });

    expect(tightened).not.toBeNull();
    expect(curvePathHitsObstacles(tightened!, [obstacle], 10)).toBe(false);
    // A smaller radius starts its tangent closer to the corner, so the first
    // handle moves toward the corner along the incoming leg.
    expect(tightened!.segments[1]!.c1.x).toBeGreaterThan(
      open.segments[1]!.c1.x,
    );
  });

  it("returns null when every fillet radius enters an obstacle", () => {
    // The straight legs stay outside this obstacle; each rounded corner
    // between the minimum and maximum radius sweeps through it.
    const obstacle: Rect = { x: 180, y: 1, width: 19.5, height: 20 };
    expect(
      smoothOrthogonalPath(lShape, {
        obstacles: [obstacle],
        clearance: 0,
        minRadius: 4,
      }),
    ).toBeNull();
  });

  it("does not report a fake midpoint or bounds for a curve", () => {
    const path = smoothOrthogonalPath(lShape, {
      obstacles: [],
      clearance: 16,
    })!;
    const midpoint = curvePathMidpoint(path);
    const bounds = curvePathBounds(path);
    const polyline = curvePathPolyline(path, 8);

    expect(midpoint.x).toBeGreaterThan(0);
    expect(midpoint.y).toBeGreaterThan(0);
    expect(bounds.x).toBe(0);
    expect(bounds.y).toBe(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(200);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(200);
    expect(polyline[0]).toEqual({ x: 0, y: 0 });
    expect(polyline[polyline.length - 1]).toEqual({ x: 200, y: 200 });
  });

  it("rejects a path whose straight run already hits an obstacle", () => {
    const obstacle: Rect = { x: 80, y: -10, width: 40, height: 40 };
    expect(
      smoothOrthogonalPath(lShape, {
        obstacles: [obstacle],
        clearance: 8,
      }),
    ).toBeNull();
  });
});
