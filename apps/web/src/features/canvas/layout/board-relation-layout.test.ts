import { describe, expect, it } from "vitest";
import type { RelationType } from "@thinking/core";
import {
  layoutEligiblePlacementIds,
  planBoardRelationLayout,
  type BoardRelationLayoutInput,
} from "./board-relation-layout";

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
  overrides: Partial<BoardRelationLayoutInput> = {},
): BoardRelationLayoutInput {
  return {
    placements: [
      placement("p-a", "o-a", 200, 0),
      placement("p-b", "o-b", 0, 0),
      placement("p-c", "o-c", 600, 0),
    ],
    relations: [relation("o-a", "o-b")],
    sections: [],
    selectedPlacementIds: ["p-a", "p-b"],
    mode: "layered",
    ...overrides,
  };
}

describe("planBoardRelationLayout", () => {
  it("moves only selected free cards and follows directed relations", () => {
    const plan = planBoardRelationLayout(baseInput())!;
    expect(plan).not.toBeNull();
    expect(new Set(plan.keys())).toEqual(new Set(["p-a", "p-b"]));
    expect(plan.get("p-a")!.x).toBeLessThan(plan.get("p-b")!.x);
  });

  it("treats related_to as undirected and orients it by reading order", () => {
    // p-a is at x=200, p-b at x=0, so reading order makes p-b the source.
    const plan = planBoardRelationLayout(
      baseInput({ relations: [relation("o-a", "o-b", "related_to")] }),
    )!;
    expect(plan.get("p-b")!.x).toBeLessThan(plan.get("p-a")!.x);
  });

  it("uses semantic rank to orient undirected related_to links", () => {
    const placements = [
      placement("p-conclusion", "o-conclusion", 0, 0),
      placement("p-question", "o-question", 200, 200),
    ];
    const relations = [relation("o-conclusion", "o-question", "related_to")];
    const withoutRank = planBoardRelationLayout({
      placements,
      relations,
      sections: [],
      selectedPlacementIds: ["p-conclusion", "p-question"],
      mode: "layered",
    })!;
    const withRank = planBoardRelationLayout({
      placements,
      relations,
      sections: [],
      selectedPlacementIds: ["p-conclusion", "p-question"],
      mode: "layered",
      rankByPlacementId: { "p-question": 0, "p-conclusion": 3 },
    })!;
    expect(withoutRank.get("p-conclusion")!.x).toBeLessThan(
      withoutRank.get("p-question")!.x,
    );
    expect(withRank.get("p-question")!.x).toBeLessThan(
      withRank.get("p-conclusion")!.x,
    );
  });

  it("ignores relations that leave the selected subgraph", () => {
    const plan = planBoardRelationLayout(
      baseInput({
        relations: [
          relation("o-a", "o-b"),
          relation("o-b", "o-c"),
          relation("o-c", "o-a"),
        ],
      }),
    )!;
    const onlyInternal = planBoardRelationLayout(
      baseInput({ relations: [relation("o-a", "o-b")] }),
    )!;
    expect([...plan.entries()]).toEqual([...onlyInternal.entries()]);
  });

  it("keeps section-assigned cards fixed and treats them as obstacles", () => {
    const placements = [
      placement("p-a", "o-a", 0, 0),
      placement("p-b", "o-b", 200, 0),
      placement("p-in", "o-in", 80, -20, { sectionId: "sec", width: 350, height: 100 }),
    ];
    expect(layoutEligiblePlacementIds(placements, ["p-a", "p-b", "p-in"]))
      .toEqual(["p-a", "p-b"]);

    const plan = planBoardRelationLayout({
      placements,
      relations: [relation("o-a", "o-in"), relation("o-a", "o-b")],
      sections: [{ id: "sec", x: 80, y: -20, width: 350, height: 100 }],
      selectedPlacementIds: ["p-a", "p-b", "p-in"],
      mode: "layered",
    })!;
    expect(plan.has("p-in")).toBe(false);
    expect(plan.size).toBe(2);
    for (const id of ["p-a", "p-b"]) {
      const point = plan.get(id)!;
      const card = { x: point.x, y: point.y, width: 100, height: 60 };
      const section = { x: 80, y: -20, width: 350, height: 100 };
      expect(
        !(
          card.x + card.width + 16 <= section.x ||
          section.x + section.width + 16 <= card.x ||
          card.y + card.height + 16 <= section.y ||
          section.y + section.height + 16 <= card.y
        ),
      ).toBe(false);
    }
  });

  it("requires at least two eligible free selected cards", () => {
    expect(
      planBoardRelationLayout(baseInput({ selectedPlacementIds: ["p-a"] })),
    ).toBeNull();
    expect(
      planBoardRelationLayout(
        baseInput({
          placements: [
            placement("p-in-1", "o-1", 0, 0, { sectionId: "sec" }),
            placement("p-in-2", "o-2", 200, 0, { sectionId: "sec" }),
          ],
          selectedPlacementIds: ["p-in-1", "p-in-2"],
        }),
      ),
    ).toBeNull();
  });
});
