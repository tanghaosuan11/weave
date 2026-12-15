import { describe, expect, it } from "vitest";
import type { Point } from "../routing/types";
import {
  compactBranchLayout,
  type BranchCardSize,
  type CompactBranchLayoutInput,
} from "./compact-branch-layout";
import type { BranchCategory } from "./rooted-branch-layout";

function fixture(): CompactBranchLayoutInput {
  const sizes: Record<string, BranchCardSize> = {
    root: { width: 100, height: 60 },
    s1: { width: 100, height: 80 },
    s2: { width: 100, height: 80 },
    c1: { width: 100, height: 60 },
    cause: { width: 100, height: 60 },
  };
  const positions: Record<string, Point> = {
    root: { x: 0, y: 194 },
    s1: { x: 200, y: 0 },
    s2: { x: 200, y: 120 },
    c1: { x: 200, y: 264 },
    cause: { x: 200, y: 388 },
  };
  const branches: Record<string, BranchCategory> = {
    s1: "support",
    s2: "support",
    c1: "challenge",
    cause: "cause",
  };
  return { rootId: "root", positions, branches, sizes, collapsed: [] };
}

describe("compactBranchLayout", () => {
  it("returns original positions and bands when nothing is collapsed", () => {
    const input = fixture();
    const result = compactBranchLayout(input);
    expect(result.positions).toEqual(input.positions);
    expect(result.hiddenIds).toEqual([]);
    expect(result.bands.map((band) => band.category)).toEqual([
      "support",
      "challenge",
      "cause",
    ]);
    expect(result.bands.map((band) => band.top)).toEqual([0, 264, 388]);
    expect(result.bounds).toEqual({
      x: 0,
      y: 0,
      width: 300,
      height: 448,
    });
  });

  it("replaces a collapsed band with a compact lane and closes the gap", () => {
    const input = fixture();
    const result = compactBranchLayout({
      ...input,
      collapsed: ["support"],
    });

    expect(result.hiddenIds).toEqual(["s1", "s2"]);
    expect(result.positions).toEqual({
      root: { x: 0, y: 194 },
      c1: { x: 200, y: 178 },
      cause: { x: 200, y: 302 },
    });
    expect(result.bands).toEqual([
      {
        category: "support",
        ids: ["s1", "s2"],
        left: 200,
        top: 86,
        height: 28,
      },
      {
        category: "challenge",
        ids: ["c1"],
        left: 200,
        top: 178,
        height: 60,
      },
      {
        category: "cause",
        ids: ["cause"],
        left: 200,
        top: 302,
        height: 60,
      },
    ]);
    expect(result.bounds).toEqual({
      x: 0,
      y: 178,
      width: 300,
      height: 184,
    });
  });

  it("keeps root and relative spacing inside a multi-card band", () => {
    const input = fixture();
    const result = compactBranchLayout({
      ...input,
      collapsed: ["challenge"],
    });
    // Root is fixed; remaining bands repack around its center.
    expect(result.positions.root).toEqual({ x: 0, y: 194 });
    expect(result.positions.s1).toEqual({ x: 200, y: 16 });
    expect(result.positions.s2).toEqual({ x: 200, y: 136 });
    expect(result.positions.cause).toEqual({ x: 200, y: 372 });
    // The two support cards keep their 120px vertical offset.
    expect(
      result.positions.s2!.y - result.positions.s1!.y,
    ).toBe(120);
    expect(result.hiddenIds).toEqual(["c1"]);
    expect(result.bands[1]).toMatchObject({
      category: "challenge",
      top: 280,
      height: 28,
    });
  });

  it("compacts multiple collapsed branches and restores exactly on expand", () => {
    const input = fixture();
    const collapsed = compactBranchLayout({
      ...input,
      collapsed: ["support", "cause"],
    });
    expect(collapsed.hiddenIds).toEqual(["s1", "s2", "cause"]);
    expect(collapsed.positions).toEqual({
      root: { x: 0, y: 194 },
      c1: { x: 200, y: 194 },
    });
    expect(collapsed.bands.map((band) => band.height)).toEqual([28, 60, 28]);
    expect(collapsed.bands.map((band) => band.top)).toEqual([
      102, 194, 318,
    ]);

    const expanded = compactBranchLayout({
      ...input,
      collapsed: [],
    });
    expect(expanded.positions).toEqual(input.positions);
    expect(expanded.hiddenIds).toEqual([]);
  });

  it("does not mutate input positions and centers when the root is missing", () => {
    const input = fixture();
    const original = structuredClone(input.positions);
    const withoutRoot: CompactBranchLayoutInput = {
      ...input,
      positions: Object.fromEntries(
        Object.entries(input.positions).filter(([id]) => id !== "root"),
      ),
      collapsed: ["support"],
    };
    const result = compactBranchLayout(withoutRoot);
    expect(input.positions).toEqual(original);
    const bandsHeight =
      result.bands.reduce((sum, band) => sum + band.height, 0) +
      64 * (result.bands.length - 1);
    const center =
      (result.bands[0]!.top +
        result.bands[result.bands.length - 1]!.top +
        result.bands[result.bands.length - 1]!.height) /
      2;
    expect(center).toBeCloseTo(224);
    expect(bandsHeight).toBeCloseTo(276);
  });
});
