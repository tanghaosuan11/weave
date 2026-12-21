import { describe, expect, it } from "vitest";
import type { KnowledgeObjectType, RelationType } from "@thinking/core";
import {
  planBoardReadingLayout,
  type BoardReadingLayoutInput,
  type ReadingLayoutPlacement,
  type ReadingLayoutSection,
} from "./board-reading-layout";

function placement(
  id: string,
  objectId: string,
  options: {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    sectionId?: string | null;
    objectType?: KnowledgeObjectType;
    title?: string;
  } = {},
): ReadingLayoutPlacement {
  return {
    id,
    objectId,
    sectionId: options.sectionId ?? null,
    x: options.x ?? 0,
    y: options.y ?? 0,
    width: options.width ?? 120,
    height: options.height ?? 70,
    objectType: options.objectType ?? "note",
    title: options.title ?? id,
  };
}

function section(
  id: string,
  options: Partial<ReadingLayoutSection> = {},
): ReadingLayoutSection {
  return {
    id,
    title: options.title ?? id,
    x: options.x ?? 1000,
    y: options.y ?? 1000,
    width: options.width ?? 400,
    height: options.height ?? 300,
  };
}

function relation(
  sourceObjectId: string,
  targetObjectId: string,
  type: RelationType,
) {
  return { sourceObjectId, targetObjectId, type };
}

describe("planBoardReadingLayout", () => {
  it("keeps the root first, layers semantic depth, and moves sections as units", () => {
    const input: BoardReadingLayoutInput = {
      rootPlacementId: "root",
      placements: [
        placement("root", "o-root", { objectType: "question", title: "Root" }),
        placement("branch-a", "o-a", {
          objectType: "question",
          title: "Branch A",
        }),
        placement("branch-b", "o-b", {
          objectType: "question",
          title: "Branch B",
        }),
        placement("evidence", "o-ev", {
          objectType: "evidence",
          title: "Evidence",
        }),
        placement("conclusion", "o-con", {
          sectionId: "sec-a",
          objectType: "conclusion",
          title: "Conclusion A",
          x: 1020,
          y: 1040,
          width: 280,
          height: 168,
        }),
      ],
      sections: [section("sec-a", { title: "Branch A", width: 480, height: 320 })],
      relations: [
        relation("o-a", "o-root", "part_of"),
        relation("o-b", "o-root", "part_of"),
        relation("o-ev", "o-a", "supports"),
        relation("o-con", "o-a", "related_to"),
      ],
    };

    const plan = planBoardReadingLayout(input)!;
    expect(plan).not.toBeNull();
    expect(plan.rootPlacementId).toBe("root");

    const root = plan.placements.get("root")!;
    const branchA = plan.placements.get("branch-a")!;
    const branchB = plan.placements.get("branch-b")!;
    const evidence = plan.placements.get("evidence")!;
    const sectionPos = plan.sections.get("sec-a")!;

    expect(root.x).toBeLessThan(branchA.x);
    expect(root.x).toBeLessThan(branchB.x);
    expect(branchA.x).toBe(branchB.x);
    expect(branchA.y).toBeLessThan(branchB.y);
    expect(evidence.x).toBeGreaterThan(branchA.x);
    expect(sectionPos.x).toBeGreaterThan(evidence.x);
    expect(plan.placements.has("conclusion")).toBe(false);
    expect(plan.bounds.width).toBeGreaterThan(0);
    expect(plan.bounds.height).toBeGreaterThan(0);
  });

  it("places related_to farther than direct semantic support", () => {
    const plan = planBoardReadingLayout({
      rootPlacementId: "root",
      placements: [
        placement("root", "o-root", { objectType: "question" }),
        placement("support", "o-support", { objectType: "evidence" }),
        placement("related", "o-related", { objectType: "note" }),
      ],
      sections: [],
      relations: [
        relation("o-support", "o-root", "supports"),
        relation("o-root", "o-related", "related_to"),
      ],
    })!;

    const support = plan.placements.get("support")!;
    const related = plan.placements.get("related")!;
    expect(support.x).toBeLessThan(related.x);
  });

  it("places disconnected groups after connected columns instead of dropping them", () => {
    const plan = planBoardReadingLayout({
      rootPlacementId: "root",
      placements: [
        placement("root", "o-root", { objectType: "question" }),
        placement("support", "o-support", { objectType: "evidence" }),
        placement("orphan", "o-orphan", { objectType: "note" }),
      ],
      sections: [],
      relations: [
        relation("o-support", "o-root", "supports"),
      ],
    })!;

    const support = plan.placements.get("support")!;
    const orphan = plan.placements.get("orphan")!;
    expect(support.x).toBeLessThan(orphan.x);
  });

  it("wraps an overly tall depth layer into multiple columns when maxColumnHeight is set", () => {
    const leaves = Array.from({ length: 6 }, (_, index) =>
      placement(`leaf-${index}`, `o-leaf-${index}`, {
        objectType: "evidence",
        height: 200,
        title: `Leaf ${index}`,
      }),
    );
    const base = {
      rootPlacementId: "root",
      placements: [
        placement("root", "o-root", { objectType: "question", height: 70 }),
        ...leaves,
      ],
      sections: [],
      relations: leaves.map((item) =>
        relation(item.objectId, "o-root", "supports"),
      ),
    };
    const unwrapped = planBoardReadingLayout(base)!;
    const wrapped = planBoardReadingLayout({
      ...base,
      maxColumnHeight: 500,
    })!;

    const unwrappedXs = new Set(
      leaves.map((item) => unwrapped.placements.get(item.id)!.x),
    );
    const wrappedXs = new Set(
      leaves.map((item) => wrapped.placements.get(item.id)!.x),
    );
    expect(unwrappedXs.size).toBe(1);
    expect(wrappedXs.size).toBeGreaterThan(1);
    expect(wrapped.bounds.height).toBeLessThan(unwrapped.bounds.height);
  });

  it("returns null for a missing root placement", () => {
    expect(
      planBoardReadingLayout({
        rootPlacementId: "missing",
        placements: [],
        relations: [],
        sections: [],
      }),
    ).toBeNull();
  });
});
