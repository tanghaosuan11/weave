import { describe, expect, it } from "vitest";
import { planBoardTidy } from "./tidy-board";

describe("planBoardTidy", () => {
  it("packs free cards into a non-overlapping row-major grid", () => {
    const positions = planBoardTidy({
      cards: [
        { id: "a", width: 200, height: 100, sectionId: null, x: 500, y: 10 },
        { id: "b", width: 200, height: 100, sectionId: null, x: 10, y: 20 },
        { id: "c", width: 200, height: 100, sectionId: null, x: 300, y: 400 },
      ],
      sections: [],
      gap: 32,
      rowWidth: 450,
      origin: { x: 80, y: 80 },
    });

    // Sorted by (y,x): a → b → c
    expect(positions.get("a")).toEqual({ x: 80, y: 80 });
    expect(positions.get("b")).toEqual({ x: 312, y: 80 });
    expect(positions.get("c")).toEqual({ x: 80, y: 212 });
  });

  it("packs section members inside the section bounds", () => {
    const positions = planBoardTidy({
      cards: [
        {
          id: "in",
          width: 160,
          height: 80,
          sectionId: "s1",
          x: 0,
          y: 0,
        },
      ],
      sections: [{ id: "s1", x: 400, y: 200, width: 500, height: 400 }],
      gap: 24,
    });

    const p = positions.get("in")!;
    expect(p.x).toBeGreaterThanOrEqual(400);
    expect(p.y).toBeGreaterThanOrEqual(200);
    expect(p.x + 160).toBeLessThanOrEqual(400 + 500);
  });
});
