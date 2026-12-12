import { describe, expect, it } from "vitest";
import { AIProposalDraftSchema } from "./proposal.js";
import { expandDependencyClosure } from "../../application/proposal/dependency.js";

describe("AIProposalDraftSchema", () => {
  it("accepts a valid draft with refs", () => {
    const draft = AIProposalDraftSchema.parse({
      schemaVersion: 1,
      summary: "Add claim and support",
      response: "Here is a proposal",
      operations: [
        {
          opId: "op1",
          type: "create_object",
          ref: "claim1",
          object: {
            type: "claim",
            title: "Claim A",
            body: "body",
          },
        },
        {
          opId: "op2",
          type: "place_object",
          object: { kind: "new", ref: "claim1" },
        },
      ],
    });
    expect(draft.operations).toHaveLength(2);
  });

  it("accepts update_relation and rejects an empty patch", () => {
    const relationId = crypto.randomUUID();
    const draft = AIProposalDraftSchema.parse({
      schemaVersion: 1,
      summary: "Review relation",
      response: "Review relation",
      operations: [
        {
          opId: "op1",
          type: "update_relation",
          target: { relationId },
          patch: { reviewStatus: "challenged" },
        },
      ],
    });
    expect(draft.operations[0]?.type).toBe("update_relation");

    const empty = AIProposalDraftSchema.safeParse({
      schemaVersion: 1,
      summary: "bad",
      response: "bad",
      operations: [
        {
          opId: "op1",
          type: "update_relation",
          target: { relationId },
          patch: {},
        },
      ],
    });
    expect(empty.success).toBe(false);
  });

  it("accepts reclassify_object for an existing target", () => {
    const draft = AIProposalDraftSchema.parse({
      schemaVersion: 1,
      summary: "Correct type",
      response: "Correct type",
      operations: [
        {
          opId: "op1",
          type: "reclassify_object",
          target: {
            kind: "existing",
            objectId: crypto.randomUUID(),
          },
          targetType: "claim",
        },
      ],
    });
    expect(draft.operations[0]?.type).toBe("reclassify_object");
  });

  it("accepts append_object_annotation for an existing target", () => {
    const draft = AIProposalDraftSchema.parse({
      schemaVersion: 1,
      summary: "Add an annotation",
      response: "Add an annotation",
      operations: [
        {
          opId: "op1",
          type: "append_object_annotation",
          target: {
            kind: "existing",
            objectId: crypto.randomUUID(),
          },
          text: "A durable addition.",
        },
      ],
    });
    expect(draft.operations[0]?.type).toBe("append_object_annotation");
  });

  it("rejects unknown object refs", () => {
    const result = AIProposalDraftSchema.safeParse({
      schemaVersion: 1,
      summary: "bad",
      response: "bad",
      operations: [
        {
          opId: "op1",
          type: "place_object",
          object: { kind: "new", ref: "missing" },
        },
      ],
    });
    expect(result.success).toBe(false);
  });
});

describe("expandDependencyClosure", () => {
  it("includes create_object when placing new ref", () => {
    const draft = AIProposalDraftSchema.parse({
      schemaVersion: 1,
      summary: "deps",
      response: "deps",
      operations: [
        {
          opId: "op1",
          type: "create_object",
          ref: "n1",
          object: { type: "note", title: "N", body: "" },
        },
        {
          opId: "op2",
          type: "place_object",
          object: { kind: "new", ref: "n1" },
        },
      ],
    });
    expect(expandDependencyClosure(draft, ["op2"])).toEqual(["op1", "op2"]);
  });
});
