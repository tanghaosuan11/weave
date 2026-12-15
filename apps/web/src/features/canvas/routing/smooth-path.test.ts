import { describe, expect, it } from "vitest";
import {
  curvePathBounds,
  curvePathHitsObstacles,
  curvePathMidpoint,
  curvePathPolyline,
  curvePathToSvg,
  segmentEntersOpenRect,
  smoothOrthogonalPath,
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
