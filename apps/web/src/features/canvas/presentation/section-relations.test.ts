import { describe, expect, it } from "vitest";
import type { BoardSnapshot, RelationType } from "@thinking/core";
import { computeSectionRelationSummaries } from "./section-relations";

function placement(
  id: string,
  objectId: string,
  sectionId: string | null,
) {
  return {
    placement: {
      id,
      objectId,
      sectionId,
    },
  } as BoardSnapshot["placements"][number];
}

function relation(
  sourceObjectId: string,
  targetObjectId: string,
  type: RelationType,
) {
  return {
    sourceObjectId,
    targetObjectId,
    type,
  } as BoardSnapshot["relations"][number];
}

describe("computeSectionRelationSummaries", () => {
  const input = {
    sections: [
      { id: "s1" },
      { id: "s2" },
      { id: "empty" },
    ] as BoardSnapshot["sections"],
    placements: [
      placement("p1", "o1", "s1"),
      placement("p2", "o2", "s1"),
      placement("p3", "o3", "s1"),
      placement("p4", "o4", "s2"),
      placement("p5", "o5", "s2"),
      placement("p6", "o6", null),
    ],
    relations: [
      relation("o1", "o2", "supports"), // internal s1
      relation("o2", "o3", "contradicts"), // internal s1
      relation("o1", "o4", "supports"), // s1 <-> s2
      relation("o3", "o5", "depends_on"), // s1 <-> s2
      relation("o2", "o6", "related_to"), // s1 <-> free
      relation("o4", "o5", "causes"), // internal s2
      relation("o6", "missing", "supports"), // missing endpoint ignored
      relation("o6", "o6", "related_to"), // free self relation ignored
    ],
  };

  it("counts internal and cross-region relations per section", () => {
    const summaries = computeSectionRelationSummaries(input);
    const s1 = summaries.get("s1")!;
    expect(s1.cardCount).toBe(3);
    expect(s1.internal).toEqual({
      supports: 1,
      contradicts: 1,
      causes: 0,
      depends_on: 0,
      related_to: 0,
      part_of: 0,
    });
    expect(s1.internalTotal).toBe(2);
    expect(s1.boundary).toEqual({
      supports: 1,
      contradicts: 0,
      causes: 0,
      depends_on: 1,
      related_to: 1,
      part_of: 0,
    });
    expect(s1.boundaryTotal).toBe(3);
    // s2 and the free canvas are two distinct external regions.
    expect(s1.boundaryRegionCount).toBe(2);

    const s2 = summaries.get("s2")!;
    expect(s2.cardCount).toBe(2);
    expect(s2.internalTotal).toBe(1);
    expect(s2.boundaryTotal).toBe(2);
    expect(s2.boundaryRegionCount).toBe(1);
  });

  it("includes disconnected relations crossing into a section", () => {
    const summaries = computeSectionRelationSummaries({
      ...input,
      relations: [
        ...input.relations,
        relation("o4", "o5", "related_to"),
      ],
    });
    const s2 = summaries.get("s2")!;
    expect(s2.internal.related_to).toBe(1);
    expect(s2.internalTotal).toBe(2);
  });

  it("keeps empty sections summary-safe", () => {
    const summaries = computeSectionRelationSummaries(input);
    expect(summaries.get("empty")).toEqual({
      cardCount: 0,
      internal: {
        supports: 0,
        contradicts: 0,
        causes: 0,
        depends_on: 0,
        related_to: 0,
        part_of: 0,
      },
      boundary: {
        supports: 0,
        contradicts: 0,
        causes: 0,
        depends_on: 0,
        related_to: 0,
        part_of: 0,
      },
      internalTotal: 0,
      boundaryTotal: 0,
      boundaryRegionCount: 0,
    });
  });

  it("does not count a relation twice for the same section", () => {
    const summaries = computeSectionRelationSummaries({
      ...input,
      placements: [
        placement("p1", "o1", "s1"),
        placement("p2", "o2", "s1"),
      ],
      relations: [
        relation("o1", "o2", "supports"),
        relation("o2", "o1", "contradicts"),
      ],
    });
    const s1 = summaries.get("s1")!;
    expect(s1.internalTotal).toBe(2);
    expect(s1.boundaryTotal).toBe(0);
    expect(s1.boundaryRegionCount).toBe(0);
  });
});
