import { describe, expect, it } from "vitest";
import {
  curvePathPolyline,
  segmentEntersOpenRect,
  type RouteCurvePath,
} from "./smooth-path";
import { routeVisibilityCurve } from "./visibility-route";
import type { Point, Rect } from "./types";

function expectClear(
  curve: RouteCurvePath,
  obstacle: Rect,
  clearance: number,
): void {
  const points = curvePathPolyline(curve, 8);
  for (let index = 1; index < points.length; index += 1) {
    expect(
      segmentEntersOpenRect(
        points[index - 1]!,
        points[index]!,
        {
          x: obstacle.x - clearance,
          y: obstacle.y - clearance,
          width: obstacle.width + clearance * 2,
          height: obstacle.height + clearance * 2,
        },
      ),
    ).toBe(false);
  }
}

describe("routeVisibilityCurve", () => {
  const source: Rect = { x: 0, y: 120, width: 120, height: 80 };
  const target: Rect = { x: 600, y: 120, width: 120, height: 80 };
  const obstacle: Rect = { x: 300, y: 0, width: 140, height: 320 };
  const referencePath: Point[] = [
    { x: 120, y: 160 },
    { x: 140, y: 160 },
    { x: 140, y: 360 },
    { x: 580, y: 360 },
    { x: 580, y: 160 },
    { x: 600, y: 160 },
  ];

  it("wraps a blocker with a few clean cubic fillets", () => {
    const sourcePort = { side: "right" as const, point: { x: 120, y: 160 } };
    const targetPort = { side: "left" as const, point: { x: 600, y: 160 } };
    const curve = routeVisibilityCurve({
      sourcePort,
      targetPort,
      sourceRect: source,
      targetRect: target,
      obstacles: [obstacle],
      clearance: 16,
      referencePath,
      window: { x: -240, y: -240, width: 1200, height: 1000 },
    });

    expect(curve).not.toBeNull();
    expect(curve!.start).toEqual(sourcePort.point);
    expect(curve!.segments[curve!.segments.length - 1]!.end).toEqual(
      targetPort.point,
    );
    expect(curve!.segments.length).toBeGreaterThan(2);
    expect(curve!.segments.length).toBeLessThanOrEqual(9);
    expectClear(curve!, obstacle, 16);
  });

  it("returns null when the port stub is blocked so callers can fall back", () => {
    const curve = routeVisibilityCurve({
      sourcePort: { side: "right", point: { x: 120, y: 160 } },
      targetPort: { side: "left", point: { x: 600, y: 160 } },
      sourceRect: source,
      targetRect: target,
      obstacles: [
        obstacle,
        { x: 130, y: 100, width: 80, height: 120 },
      ],
      clearance: 16,
      referencePath,
      window: { x: -240, y: -240, width: 1200, height: 1000 },
    });
    expect(curve).toBeNull();
  });
});
