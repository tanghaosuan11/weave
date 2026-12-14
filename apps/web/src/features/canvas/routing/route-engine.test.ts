import { describe, expect, it } from "vitest";
import {
  chooseCellSize,
  localRouteWindow,
  obstaclesInRouteWindow,
} from "./route-engine";
import type { Rect } from "./types";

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
