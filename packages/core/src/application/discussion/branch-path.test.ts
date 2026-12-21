import { describe, expect, it } from "vitest";
import { resolveBranchPath } from "./branch-path.js";

describe("resolveBranchPath", () => {
  const relations = [
    { sourceObjectId: "parent", targetObjectId: "root", type: "part_of" },
    { sourceObjectId: "a", targetObjectId: "parent", type: "part_of" },
    { sourceObjectId: "b", targetObjectId: "parent", type: "part_of" },
    { sourceObjectId: "a1", targetObjectId: "a", type: "part_of" },
    { sourceObjectId: "a", targetObjectId: "b", type: "supports" },
  ];

  it("returns the root-to-anchor path with parent, siblings, and children", () => {
    const result = resolveBranchPath({
      anchorObjectId: "a",
      availableObjectIds: ["root", "parent", "a", "b", "a1"],
      relations,
    });
    expect(result.pathObjectIds).toEqual(["root", "parent", "a"]);
    expect(result.parentObjectId).toBe("parent");
    expect(result.siblingObjectIds).toEqual(["b"]);
    expect(result.childObjectIds).toEqual(["a1"]);
  });

  it("ignores part_of endpoints outside the board", () => {
    const result = resolveBranchPath({
      anchorObjectId: "a",
      availableObjectIds: ["parent", "a"],
      relations,
    });
    expect(result.pathObjectIds).toEqual(["parent", "a"]);
    expect(result.parentObjectId).toBe("parent");
    expect(result.siblingObjectIds).toEqual([]);
  });

  it("breaks cycles and handles missing anchors", () => {
    const cyclic = resolveBranchPath({
      anchorObjectId: "x",
      availableObjectIds: ["x", "y"],
      relations: [
        { sourceObjectId: "x", targetObjectId: "y", type: "part_of" },
        { sourceObjectId: "y", targetObjectId: "x", type: "part_of" },
      ],
    });
    expect(cyclic.pathObjectIds).toEqual(["y", "x"]);

    const missing = resolveBranchPath({
      anchorObjectId: "missing",
      availableObjectIds: ["root"],
      relations,
    });
    expect(missing).toEqual({
      pathObjectIds: [],
      parentObjectId: null,
      siblingObjectIds: [],
      childObjectIds: [],
    });
  });
});
