import { describe, expect, it } from "vitest";
import { buildProposalFromExtraction } from "./build-from-extraction.js";

describe("buildProposalFromExtraction", () => {
  it("builds create, place, and relation operations from flat items", () => {
    const { draft } = buildProposalFromExtraction({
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
            source: { kind: "extracted", index: 0 },
            target: { kind: "extracted", index: 1 },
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
    const { draft } = buildProposalFromExtraction({
      extraction: {
        items: [{ type: "note", title: "Only item", body: "" }],
      },
      relations: {
        relations: [
          {
            source: { kind: "extracted", index: 0 },
            target: { kind: "extracted", index: 0 },
            type: "supports",
          },
          {
            source: { kind: "extracted", index: 0 },
            target: { kind: "extracted", index: 5 },
            type: "supports",
          },
          {
            source: { kind: "extracted", index: 3 },
            target: { kind: "extracted", index: 0 },
            type: "supports",
          },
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
    const { draft } = buildProposalFromExtraction({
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
    const { draft } = buildProposalFromExtraction({
      extraction: { items: [duplicate, duplicate, unique] },
      relations: {
        relations: [
          {
            source: { kind: "extracted", index: 1 },
            target: { kind: "extracted", index: 2 },
            type: "related_to",
          },
          {
            source: { kind: "extracted", index: 2 },
            target: { kind: "extracted", index: 1 },
            type: "related_to",
          },
          {
            source: { kind: "extracted", index: 0 },
            target: { kind: "extracted", index: 1 },
            type: "related_to",
          },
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

  it("links extracted items to existing objects by index", () => {
    const { draft } = buildProposalFromExtraction({
      extraction: {
        items: [
          {
            type: "evidence",
            title: "New evidence",
            body: "A newer observation.",
          },
        ],
      },
      relations: {
        relations: [
          {
            source: { kind: "extracted", index: 0 },
            target: { kind: "existing", index: 0 },
            type: "supports",
            statement: "The new evidence supports the existing claim.",
          },
          {
            source: { kind: "existing", index: 0 },
            target: { kind: "extracted", index: 0 },
            type: "related_to",
          },
        ],
      },
      existingObjects: [{ objectId: "object-1" }],
      summary: "Link evidence to a claim",
    });

    const relations = draft.operations.filter(
      (op) => op.type === "create_relation",
    );
    expect(relations).toHaveLength(2);
    expect(relations[0]).toMatchObject({
      source: { kind: "new", ref: "item_1" },
      target: { kind: "existing", objectId: "object-1" },
      relationType: "supports",
    });
    expect(relations[1]).toMatchObject({
      source: { kind: "existing", objectId: "object-1" },
      target: { kind: "new", ref: "item_1" },
      relationType: "related_to",
    });
  });

  it("drops existing-only, duplicate, and out-of-range existing relations", () => {
    const { draft } = buildProposalFromExtraction({
      extraction: {
        items: [{ type: "note", title: "New note", body: "Body" }],
      },
      relations: {
        relations: [
          {
            source: { kind: "existing", index: 0 },
            target: { kind: "existing", index: 1 },
            type: "related_to",
          },
          {
            source: { kind: "extracted", index: 0 },
            target: { kind: "existing", index: 0 },
            type: "supports",
          },
          {
            source: { kind: "extracted", index: 0 },
            target: { kind: "existing", index: 0 },
            type: "supports",
          },
          {
            source: { kind: "extracted", index: 0 },
            target: { kind: "existing", index: 3 },
            type: "supports",
          },
          {
            source: { kind: "extracted", index: 0 },
            target: { kind: "extracted", index: 0 },
            type: "supports",
          },
        ],
      },
      existingObjects: [
        { objectId: "object-1" },
        { objectId: "object-2" },
      ],
      summary: "Filter invalid links",
    });

    const relations = draft.operations.filter(
      (op) => op.type === "create_relation",
    );
    expect(relations).toHaveLength(1);
    expect(relations[0]).toMatchObject({
      source: { kind: "new", ref: "item_1" },
      target: { kind: "existing", objectId: "object-1" },
    });
  });

  it("builds additive annotation operations for selected objects", () => {
    const { draft } = buildProposalFromExtraction({
      extraction: {
        items: [{ type: "note", title: "New note", body: "Body" }],
      },
      updates: {
        updates: [
          {
            objectIndex: 0,
            annotation: "This adds a useful nuance.",
            reason: "Links the new thought to the claim.",
          },
          {
            objectIndex: 5,
            annotation: "Out of range.",
          },
          {
            objectIndex: 1,
            annotation: "Missing target.",
          },
          {
            objectIndex: 0,
            annotation: "This adds a useful nuance.",
          },
        ],
      },
      updateTargets: [{ objectId: "object-1" }],
      summary: "Add annotations",
    });

    const annotations = draft.operations.filter(
      (op) => op.type === "append_object_annotation",
    );
    expect(annotations).toHaveLength(1);
    expect(annotations[0]).toMatchObject({
      target: { kind: "existing", objectId: "object-1" },
      text: "This adds a useful nuance.",
      rationale: "Links the new thought to the claim.",
    });
  });

  it("maps sources to mutating operations but not placements", () => {
    const source = {
      kind: "discussion_message" as const,
      discussionId: "discussion-1",
      messageId: "message-1",
    };
    const { draft, operationSources } = buildProposalFromExtraction({
      extraction: {
        items: [
          { type: "claim", title: "A", body: "" },
          { type: "claim", title: "B", body: "" },
        ],
      },
      relations: {
        relations: [
          {
            source: { kind: "extracted", index: 0 },
            target: { kind: "extracted", index: 1 },
            type: "supports",
          },
        ],
      },
      summary: "Capture two claims",
      sources: [source],
    });

    expect(draft.operations.map((op) => op.opId)).toEqual([
      "create_1",
      "place_1",
      "create_2",
      "place_2",
      "relation_1",
    ]);
    expect(operationSources).toEqual({
      create_1: [source],
      create_2: [source],
      relation_1: [source],
    });
    expect(operationSources.place_1).toBeUndefined();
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
