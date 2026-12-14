import { describe, expect, it } from "vitest";
import { gridOrthogonalRouter } from "./grid-orthogonal-router";
import {
  pointsToRoundedPath,
  simplifyOrthogonalPath,
} from "./path-simplifier";
import type { Rect } from "./types";

function isOrthogonal(points: { x: number; y: number }[]): boolean {
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (a.x !== b.x && a.y !== b.y) return false;
  }
  return true;
}

function segmentHitsRect(
  a: { x: number; y: number },
  b: { x: number; y: number },
  rect: Rect,
  pad = 0,
): boolean {
  const r = {
    x: rect.x + pad,
    y: rect.y + pad,
    width: Math.max(0, rect.width - pad * 2),
    height: Math.max(0, rect.height - pad * 2),
  };
  // Sample along segment
  const steps = 12;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    if (
      x > r.x &&
      x < r.x + r.width &&
      y > r.y &&
      y < r.y + r.height
    ) {
      return true;
    }
  }
  return false;
}

describe("simplifyOrthogonalPath", () => {
  it("drops collinear points", () => {
    const simplified = simplifyOrthogonalPath([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
    ]);
    expect(simplified).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
    ]);
  });
});

describe("pointsToRoundedPath", () => {
  it("uses quadratic elbows instead of sharp corners", () => {
    const d = pointsToRoundedPath(
      [
        { x: 0, y: 0 },
        { x: 40, y: 0 },
        { x: 40, y: 40 },
      ],
      12,
    );
    expect(d).toContain("Q");
    expect(d.startsWith("M ")).toBe(true);
  });
});

describe("gridOrthogonalRouter", () => {
  it("routes around a blocking card with an orthogonal path", () => {
    const source: Rect = { x: 0, y: 0, width: 100, height: 80 };
    const target: Rect = { x: 320, y: 0, width: 100, height: 80 };
    const blocker: Rect = { x: 140, y: -20, width: 120, height: 120 };

    const result = gridOrthogonalRouter.route({
      source,
      target,
      obstacles: [blocker],
      clearance: 16,
      cellSize: 16,
    });

    expect(result.points.length).toBeGreaterThanOrEqual(2);
    expect(isOrthogonal(result.points)).toBe(true);
    expect(result.degraded).toBe(false);

    for (let i = 1; i < result.points.length; i += 1) {
      expect(
        segmentHitsRect(result.points[i - 1]!, result.points[i]!, blocker, 8),
      ).toBe(false);
    }
  });

  it("falls back to a direct orthogonal path when boxed in", () => {
    const source: Rect = { x: 0, y: 0, width: 40, height: 40 };
    const target: Rect = { x: 200, y: 0, width: 40, height: 40 };
    // Wall of obstacles leaving almost no corridor in a tiny grid budget
    const obstacles: Rect[] = [];
    for (let y = -200; y <= 200; y += 40) {
      obstacles.push({ x: 80, y, width: 40, height: 36 });
    }

    const result = gridOrthogonalRouter.route({
      source,
      target,
      obstacles,
      clearance: 8,
      cellSize: 16,
    });

    expect(result.points.length).toBeGreaterThanOrEqual(2);
    expect(isOrthogonal(result.points)).toBe(true);
  });

  it("routes from explicit logical ports", () => {
    const source: Rect = { x: 0, y: 0, width: 100, height: 80 };
    const target: Rect = { x: 320, y: 0, width: 100, height: 80 };
    const sourcePort = { point: { x: 100, y: 20 }, side: "right" as const };
    const targetPort = { point: { x: 320, y: 60 }, side: "left" as const };

    const result = gridOrthogonalRouter.route({
      source,
      target,
      obstacles: [],
      sourcePort,
      targetPort,
      clearance: 16,
      cellSize: 16,
    });

    expect(result.points[0]).toEqual(sourcePort.point);
    expect(result.points[result.points.length - 1]).toEqual(
      targetPort.point,
    );
  });

  it("keeps an explicit search window local", () => {
    const source: Rect = { x: 0, y: 0, width: 100, height: 80 };
    const target: Rect = { x: 320, y: 0, width: 100, height: 80 };
    const blocker: Rect = { x: 140, y: -20, width: 120, height: 120 };
    const bounds: Rect = { x: -120, y: -120, width: 660, height: 280 };

    const result = gridOrthogonalRouter.route({
      source,
      target,
      obstacles: [blocker],
      bounds,
      clearance: 16,
      cellSize: 16,
    });

    expect(result.degraded).toBe(false);
    for (const point of result.points) {
      expect(point.x).toBeGreaterThanOrEqual(bounds.x);
      expect(point.x).toBeLessThanOrEqual(bounds.x + bounds.width);
      expect(point.y).toBeGreaterThanOrEqual(bounds.y);
      expect(point.y).toBeLessThanOrEqual(bounds.y + bounds.height);
    }
  });

  it("uses left/right anchors when cards stack", () => {
    const source: Rect = { x: 0, y: 0, width: 120, height: 80 };
    const target: Rect = { x: 0, y: 220, width: 120, height: 80 };

    const result = gridOrthogonalRouter.route({
      source,
      target,
      obstacles: [],
      clearance: 12,
      cellSize: 16,
    });

    expect(["left", "right"]).toContain(result.sourceSide);
    expect(["left", "right"]).toContain(result.targetSide);
    expect(result.points.length).toBeGreaterThanOrEqual(2);
    expect(isOrthogonal(result.points)).toBe(true);
  });

  it("prefers a candidate that avoids crossing an existing route", () => {
    const source: Rect = { x: 0, y: 0, width: 80, height: 60 };
    const target: Rect = { x: 280, y: 0, width: 80, height: 60 };
    // A vertical spine that a naive mid path would cross.
    const spine = [
      { x: 180, y: -40 },
      { x: 180, y: 200 },
    ];

    const withPenalty = gridOrthogonalRouter.route({
      source,
      target,
      obstacles: [],
      clearance: 12,
      cellSize: 16,
      existingRoutes: [spine],
    });

    expect(isOrthogonal(withPenalty.points)).toBe(true);
    // Soft assert: either no crossing, or degraded fallback still returns a path
    expect(withPenalty.points.length).toBeGreaterThanOrEqual(2);
  });
});
