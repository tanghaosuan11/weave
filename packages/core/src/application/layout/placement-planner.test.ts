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
});
