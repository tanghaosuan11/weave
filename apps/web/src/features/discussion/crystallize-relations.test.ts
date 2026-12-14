import { describe, expect, it } from "vitest";
import type { KnowledgeObjectType } from "@thinking/core";
import { buildCrystallizeExtraction } from "./crystallize-relations";

function item(
  title: string,
  selected: boolean,
  sourceMessageIndexes: number[] = [0],
  type: KnowledgeObjectType = "hypothesis",
) {
  return {
    type,
    title,
    body: `${title} body`,
    sourceMessageIndexes,
    selected,
  };
}

describe("buildCrystallizeExtraction", () => {
  it("remaps selected indexes and drops relations to deselected items", () => {
    const extraction = buildCrystallizeExtraction(
      [item("A", true, [0]), item("B", false, [1]), item("C", true, [2])],
      [
        {
          source: { kind: "extracted", index: 2 },
          target: { kind: "extracted", index: 0 },
          type: "supports",
          selected: true,
        },
        {
          source: { kind: "extracted", index: 1 },
          target: { kind: "extracted", index: 0 },
          type: "related_to",
          selected: true,
        },
        {
          source: { kind: "extracted", index: 0 },
          target: { kind: "existing", index: 0 },
          type: "related_to",
          selected: true,
        },
        {
          source: { kind: "existing", index: 0 },
          target: { kind: "existing", index: 1 },
          type: "related_to",
          selected: true,
        },
        {
          source: { kind: "extracted", index: 0 },
          target: { kind: "extracted", index: 2 },
          type: "contradicts",
          selected: false,
        },
      ],
    );

    expect(extraction.items.map((entry) => entry.title)).toEqual(["A", "C"]);
    expect(extraction.relations).toHaveLength(2);
    expect(extraction.relations[0]).toMatchObject({
      source: { kind: "extracted", index: 1 },
      target: { kind: "extracted", index: 0 },
      type: "supports",
      sourceMessageIndexes: [2, 0],
    });
    expect(extraction.relations[1]).toMatchObject({
      source: { kind: "extracted", index: 0 },
      target: { kind: "existing", index: 0 },
      sourceMessageIndexes: [0],
    });
  });

  it("falls back to any selected item source when the endpoint has none", () => {
    const extraction = buildCrystallizeExtraction(
      [item("A", true, []), item("B", true, [3])],
      [
        {
          source: { kind: "extracted", index: 0 },
          target: { kind: "existing", index: 0 },
          type: "related_to",
          selected: true,
        },
      ],
    );

    expect(extraction.relations[0]?.sourceMessageIndexes).toEqual([3]);
  });

  it("drops a relation when no source message can be assigned", () => {
    const extraction = buildCrystallizeExtraction(
      [item("A", true, [])],
      [
        {
          source: { kind: "extracted", index: 0 },
          target: { kind: "existing", index: 0 },
          type: "related_to",
          selected: true,
        },
      ],
    );

    expect(extraction.relations).toEqual([]);
  });
});
