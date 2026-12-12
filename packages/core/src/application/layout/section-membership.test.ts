import { describe, expect, it } from "vitest";
import { findContainingSection } from "./section-membership.js";

describe("findContainingSection", () => {
  const sections = [
    { id: "outer", x: 0, y: 0, width: 400, height: 400 },
    { id: "inner", x: 40, y: 40, width: 160, height: 160 },
    { id: "collapsed", x: 0, y: 0, width: 500, height: 500, collapsed: true },
  ];

  it("returns null when center is outside all sections", () => {
    expect(
      findContainingSection({ x: 600, y: 600, width: 100, height: 80 }, sections),
    ).toBeNull();
  });

  it("picks the smallest containing section", () => {
    expect(
      findContainingSection({ x: 60, y: 60, width: 80, height: 60 }, sections),
    ).toBe("inner");
  });

  it("falls back to outer when outside the inner section", () => {
    expect(
      findContainingSection({ x: 300, y: 300, width: 80, height: 60 }, sections),
    ).toBe("outer");
  });

  it("ignores collapsed sections", () => {
    expect(
      findContainingSection(
        { x: 10, y: 10, width: 40, height: 40 },
        [{ id: "only", x: 0, y: 0, width: 200, height: 200, collapsed: true }],
      ),
    ).toBeNull();
  });
});
