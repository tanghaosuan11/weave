import { describe, expect, it } from "vitest";
import { buildProposalFromExtraction } from "./build-from-extraction.js";

describe("buildProposalFromExtraction", () => {
  it("builds create, place, and relation operations from flat items", () => {
    const draft = buildProposalFromExtraction({
      extraction: {
        items: [
          {
            type: "claim",
            title: "Tool choice has cost",
            body: "More tools can increase selection cost.",
          },
          {
            type: "claim",
            title: "Tool boundaries matter",
            body: "Clear boundaries reduce ambiguity.",
          },
        ],
      },
      relations: {
        relations: [
          {
            sourceIndex: 0,
            targetIndex: 1,
            type: "related_to",
            statement: "Both describe tool selection cost.",
          },
        ],
      },
      summary: "Capture two claims",
    });

    expect(draft.operations.map((op) => op.type)).toEqual([
      "create_object",
      "place_object",
      "create_object",
      "place_object",
      "create_relation",
    ]);
    const relation = draft.operations.find(
      (op) => op.type === "create_relation",
    );
    expect(relation).toMatchObject({
      source: { kind: "new", ref: "item_1" },
      target: { kind: "new", ref: "item_2" },
      relationType: "related_to",
    });
  });

  it("drops invalid or self relations", () => {
    const draft = buildProposalFromExtraction({
      extraction: {
        items: [{ type: "note", title: "Only item", body: "" }],
      },
      relations: {
        relations: [
          { sourceIndex: 0, targetIndex: 0, type: "supports" },
          { sourceIndex: 0, targetIndex: 5, type: "supports" },
          { sourceIndex: 3, targetIndex: 0, type: "supports" },
        ],
      },
      summary: "One item",
    });
    expect(
      draft.operations.filter((op) => op.type === "create_relation"),
    ).toHaveLength(0);
  });

  it("deduplicates identical items", () => {
    const item = { type: "note" as const, title: "Same", body: "Body" };
    const draft = buildProposalFromExtraction({
      extraction: { items: [item, item] },
      summary: "One unique item",
    });
    expect(
      draft.operations.filter((op) => op.type === "create_object"),
    ).toHaveLength(1);
  });

  it("keeps relation indices aligned when identical items are deduplicated", () => {
    const duplicate = { type: "note" as const, title: "Same", body: "Body" };
    const unique = { type: "claim" as const, title: "Other", body: "More" };
    const draft = buildProposalFromExtraction({
      extraction: { items: [duplicate, duplicate, unique] },
      relations: {
        relations: [
          { sourceIndex: 1, targetIndex: 2, type: "related_to" },
          { sourceIndex: 2, targetIndex: 1, type: "related_to" },
          { sourceIndex: 0, targetIndex: 1, type: "related_to" },
        ],
      },
      summary: "Duplicate mapping",
    });
    const relations = draft.operations.filter(
      (op) => op.type === "create_relation",
    );
    expect(relations).toHaveLength(2);
    expect(relations[0]).toMatchObject({
      source: { kind: "new", ref: "item_1" },
      target: { kind: "new", ref: "item_2" },
    });
    expect(relations[1]).toMatchObject({
      source: { kind: "new", ref: "item_2" },
      target: { kind: "new", ref: "item_1" },
    });
  });

  it("rejects an empty extraction", () => {
    expect(() =>
      buildProposalFromExtraction({
        extraction: { items: [] },
        summary: "Nothing",
      }),
    ).toThrow(/no usable objects/);
  });
});
