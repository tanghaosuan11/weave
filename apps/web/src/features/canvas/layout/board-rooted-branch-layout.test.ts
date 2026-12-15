import { describe, expect, it } from "vitest";
import { RELATION_TYPES, type RelationType } from "@thinking/core";
import {
  planBoardRootedBranchLayout,
  type BoardRootedBranchLayoutInput,
} from "./board-rooted-branch-layout";

function placement(
  id: string,
  objectId: string,
  x: number,
  y: number,
  options: { sectionId?: string | null; width?: number; height?: number } = {},
) {
  return {
    placement: {
      id,
      objectId,
      sectionId: options.sectionId ?? null,
      x,
      y,
      width: options.width ?? 100,
      height: options.height ?? 60,
    },
  };
}

function relation(
  sourceObjectId: string,
  targetObjectId: string,
  type: RelationType = "supports",
) {
  return { sourceObjectId, targetObjectId, type };
}

function baseInput(
  overrides: Partial<BoardRootedBranchLayoutInput> = {},
): BoardRootedBranchLayoutInput {
  return {
    placements: [
      placement("root", "o-root", 0, 0),
      placement("support", "o-support", 200, 0),
      placement("challenge", "o-challenge", 400, 0),
      placement("unselected", "o-unselected", 600, 0),
      placement("leaf", "o-leaf", 800, 0),
    ],
    relations: [
      relation("o-support", "o-root", "supports"),
      relation("o-root", "o-challenge", "contradicts"),
      relation("o-challenge", "o-leaf", "depends_on"),
    ],
    sections: [],
    rootPlacementId: "root",
    focusDepth: 1,
    enabledRelationTypes: [...RELATION_TYPES],
    ...overrides,
  };
}

describe("planBoardRootedBranchLayout", () => {
  it("moves only the focused free cards and keeps the root on the left", () => {
    const plan = planBoardRootedBranchLayout(baseInput())!;
    expect(plan).not.toBeNull();
    expect(new Set(plan.positions.keys())).toEqual(
      new Set(["root", "support", "challenge"]),
    );
    expect(plan.branches.get("support")).toBe("support");
    expect(plan.branches.get("challenge")).toBe("challenged");
    const root = plan.positions.get("root")!;
    const support = plan.positions.get("support")!;
    const challenge = plan.positions.get("challenge")!;
    expect(support.x).toBeGreaterThan(root.x);
    expect(challenge.x).toBe(support.x);
    expect(support.y).toBeLessThan(challenge.y);
  });

  it("expands depth two and drops nodes beyond the requested depth", () => {
    const input = baseInput();
    input.placements.push(placement("grandchild", "o-grand", 1000, 0));
    input.relations.push(
      relation("o-challenge", "o-grand", "contradicts"),
    );

    const depth1 = planBoardRootedBranchLayout(input)!;
    expect(depth1.positions.has("leaf")).toBe(false);
    expect(depth1.positions.has("grandchild")).toBe(false);

    const depth2 = planBoardRootedBranchLayout({
      ...input,
      focusDepth: 2,
    })!;
    expect(depth2.positions.has("leaf")).toBe(true);
    expect(depth2.positions.has("grandchild")).toBe(true);
    const support = depth2.positions.get("support")!;
    const challenge = depth2.positions.get("challenge")!;
    const leaf = depth2.positions.get("leaf")!;
    expect(leaf.x).toBeGreaterThan(challenge.x);
    expect(leaf.x).toBeGreaterThan(support.x);
  });

  it("respects enabled relation types in traversal and branches", () => {
    const plan = planBoardRootedBranchLayout(
      baseInput({
        enabledRelationTypes: ["supports", "contradicts"],
      }),
    )!;
    expect(plan.positions.has("challenge")).toBe(true);
    expect(plan.positions.has("leaf")).toBe(false);
  });

  it("requires a free-canvas root with at least one focused neighbor", () => {
    expect(
      planBoardRootedBranchLayout(
        baseInput({
          placements: [
            placement("root", "o-root", 0, 0, { sectionId: "sec" }),
            placement("other", "o-other", 200, 0),
          ],
          relations: [relation("o-other", "o-root", "supports")],
        }),
      ),
    ).toBeNull();
    expect(
      planBoardRootedBranchLayout(
        baseInput({
          rootPlacementId: "missing",
        }),
      ),
    ).toBeNull();
    expect(
      planBoardRootedBranchLayout(
        baseInput({
          enabledRelationTypes: [],
        }),
      ),
    ).toBeNull();
    expect(
      planBoardRootedBranchLayout(
        baseInput({
          placements: [placement("root", "o-root", 0, 0)],
          relations: [],
        }),
      ),
    ).toBeNull();
  });

  it("treats sections and non-focused cards as stationary obstacles", () => {
    const input = baseInput({
      placements: [
        placement("root", "o-root", 0, 0),
        placement("support", "o-support", 200, 0),
        placement("blocker", "o-blocker", 100, -100, {
          width: 600,
          height: 300,
        }),
      ],
      relations: [relation("o-support", "o-root", "supports")],
      sections: [],
    });
    const plan = planBoardRootedBranchLayout(input)!;
    const support = plan.positions.get("support")!;
    const blocker = input.placements[2]!.placement;
    const clear =
      support.x + 100 + 16 <= blocker.x ||
      blocker.x + blocker.width + 16 <= support.x ||
      support.y + 60 + 16 <= blocker.y ||
      blocker.y + blocker.height + 16 <= support.y;
    expect(clear).toBe(true);
  });
});
