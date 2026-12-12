import { describe, expect, it } from "vitest";
import { countPathCrossings } from "./crossing";

describe("countPathCrossings", () => {
  it("detects a proper X crossing", () => {
    const a = [
      { x: 0, y: 50 },
      { x: 100, y: 50 },
    ];
    const b = [
      { x: 50, y: 0 },
      { x: 50, y: 100 },
    ];
    expect(countPathCrossings(a, b)).toBe(1);
  });

  it("ignores endpoint touches", () => {
    const a = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 50 },
    ];
    const b = [
      { x: 50, y: 0 },
      { x: 100, y: 0 },
    ];
    expect(countPathCrossings(a, b)).toBe(0);
  });
});
