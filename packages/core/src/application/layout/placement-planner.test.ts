import { describe, expect, it } from "vitest";
import { findPlacementPosition } from "./placement-planner.js";

describe("findPlacementPosition", () => {
  it("returns preferred position when free", () => {
    const point = findPlacementPosition({
      preferredPosition: { x: 10, y: 20 },
      size: { width: 200, height: 100 },
      existingRects: [],
    });
    expect(point).toEqual({ x: 10, y: 20 });
  });

  it("is deterministic for same inputs", () => {
    const existing = [{ x: 10, y: 20, width: 200, height: 100 }];
    const a = findPlacementPosition({
      preferredPosition: { x: 10, y: 20 },
      size: { width: 200, height: 100 },
      existingRects: existing,
    });
    const b = findPlacementPosition({
      preferredPosition: { x: 10, y: 20 },
      size: { width: 200, height: 100 },
      existingRects: existing,
    });
    expect(a).toEqual(b);
    expect(a).not.toEqual({ x: 10, y: 20 });
  });

  it("nudges by the minimum separation instead of jumping a full card", () => {
    const point = findPlacementPosition({
      preferredPosition: { x: 190, y: 0 },
      size: { width: 200, height: 100 },
      existingRects: [{ x: 0, y: 0, width: 200, height: 100 }],
      gap: 12,
    });
    expect(point).toEqual({ x: 212, y: 0 });
  });

  it("falls back to grid placement when the preferred area is boxed in", () => {
    const point = findPlacementPosition({
      preferredPosition: { x: 0, y: 0 },
      size: { width: 100, height: 100 },
      existingRects: [
        { x: -100, y: 0, width: 100, height: 100 },
        { x: 100, y: 0, width: 100, height: 100 },
        { x: 0, y: -100, width: 100, height: 100 },
        { x: 0, y: 100, width: 100, height: 100 },
      ],
      gap: 12,
    });
    expect(point).not.toEqual({ x: 0, y: 0 });
  });
});
