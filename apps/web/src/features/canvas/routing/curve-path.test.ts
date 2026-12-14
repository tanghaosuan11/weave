import { describe, expect, it } from "vitest";
import { relationCurvePath } from "./curve-path";

describe("relationCurvePath", () => {
  it("builds a cubic path between the endpoints", () => {
    const curve = relationCurvePath({
      source: { x: 100, y: 40 },
      target: { x: 400, y: 40 },
      sourceSide: "right",
      targetSide: "left",
    });

    expect(curve.path).toContain("M 100 40");
    expect(curve.path).toContain("C ");
    expect(curve.path.endsWith("400 40")).toBe(true);
    expect(Number.isFinite(curve.labelX)).toBe(true);
    expect(Number.isFinite(curve.labelY)).toBe(true);
  });

  it("bows a horizontal edge and flips with bend", () => {
    const base = {
      source: { x: 0, y: 100 },
      target: { x: 400, y: 100 },
      sourceSide: "right" as const,
      targetSide: "left" as const,
    };
    const down = relationCurvePath({ ...base, bend: 1 });
    const up = relationCurvePath({ ...base, bend: -1 });

    expect(down.control1.y).toBeGreaterThan(100);
    expect(up.control1.y).toBeLessThan(100);
    expect(down.control1.y).toBe(down.control2.y);
  });

  it("bows a vertical edge horizontally", () => {
    const curve = relationCurvePath({
      source: { x: 100, y: 0 },
      target: { x: 100, y: 400 },
      sourceSide: "bottom",
      targetSide: "top",
      bend: 1,
    });

    expect(curve.control1.x).toBeGreaterThan(100);
    expect(curve.control2.x).toBeGreaterThan(100);
  });

  it("keeps control distance bounded for very long edges", () => {
    const curve = relationCurvePath({
      source: { x: 0, y: 0 },
      target: { x: 5000, y: 0 },
      sourceSide: "right",
      targetSide: "left",
    });

    expect(curve.control1.x).toBeLessThanOrEqual(160);
    expect(curve.control2.x).toBeGreaterThanOrEqual(5000 - 160);
    expect(curve.control1.y).toBeLessThanOrEqual(14);
  });
});
