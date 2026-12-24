import { describe, expect, it } from "vitest";
import type {
  AIProposalDraft,
  AIProposalRecord,
  BoardSnapshot,
  KnowledgeObject,
} from "@thinking/core";
import { buildDraftPreview } from "./draft-preview";

const boardId = "board-1";
const workspaceId = "workspace-1";

function object(
  id: string,
  title: string,
  type: KnowledgeObject["type"] = "claim",
): KnowledgeObject {
  return {
    id,
    workspaceId,
    type,
    title,
    body: { format: "markdown", text: "" },
    details:
      type === "hypothesis"
        ? { kind: "hypothesis", status: "untested" }
        : { kind: "none" },
    tags: [],
    origin: { type: "user" },
    createdAt: 1,
    updatedAt: 1,
    revision: `rev-${id}`,
  } as KnowledgeObject;
}

const snapshot: BoardSnapshot = {
  board: {
    id: boardId,
    workspaceId,
    title: "Board",
    createdAt: 1,
    updatedAt: 1,
    revision: "board-rev",
  },
  viewState: null,
  sections: [],
  placements: ["a", "b", "c"].map((id, index) => ({
    placement: {
      id: `placement-${id}`,
      workspaceId,
      boardId,
      objectId: id,
      x: index * 200,
      y: 0,
      width: 180,
      height: 120,
      sectionId: null,
      collapsed: false,
      zIndex: 1,
      createdAt: 1,
      updatedAt: 1,
      revision: `rev-placement-${id}`,
    },
    object: object(id, `Object ${id.toUpperCase()}`),
  })),
  relations: [
    {
      id: "relation-1",
      workspaceId,
      sourceObjectId: "a",
      targetObjectId: "b",
      type: "supports",
      reviewStatus: "unreviewed",
      origin: { type: "user" },
      createdAt: 1,
      updatedAt: 1,
      revision: "rev-relation-1",
    },
  ],
};

const draft: AIProposalDraft = {
  schemaVersion: 1,
  summary: "Draft preview",
  response: "",
  operations: [
    {
      opId: "create-object",
      type: "create_object",
      ref: "new-object",
      object: {
        type: "claim",
        title: "Ghost claim",
        body: "Candidate body",
      },
    },
    {
      opId: "place-object",
      type: "place_object",
      object: { kind: "new", ref: "new-object" },
      position: { x: 500, y: 100 },
      size: { width: 220, height: 140 },
    },
    {
      opId: "create-relation",
      type: "create_relation",
      source: { kind: "new", ref: "new-object" },
      target: { kind: "existing", objectId: "b" },
      relationType: "supports",
    },
    {
      opId: "update-object",
      type: "update_object",
      target: { kind: "existing", objectId: "a" },
      patch: { title: "Updated A" },
    },
    {
      opId: "reclassify-object",
      type: "reclassify_object",
      target: { kind: "existing", objectId: "b" },
      targetType: "hypothesis",
    },
    {
      opId: "annotate-object",
      type: "append_object_annotation",
      target: { kind: "existing", objectId: "c" },
      text: "Candidate note",
    },
    {
      opId: "update-relation",
      type: "update_relation",
      target: { relationId: "relation-1" },
      patch: { reviewStatus: "endorsed" },
    },
  ],
};

function proposal(status: "pending" | "applied" = "pending"): AIProposalRecord {
  return {
    id: "proposal-1",
    workspaceId,
    boardId,
    discussionId: "discussion-1",
    draft,
    status: "pending",
    operationStates: draft.operations.map((op) => ({
      opId: op.opId,
      status: op.opId === "update-object" && status === "applied"
        ? "applied"
        : "pending",
      ...(op.opId === "update-object" && status === "applied"
        ? { resolvedEntityId: "a" }
        : {}),
    })),
    observedBoardRevision: "board-rev",
    baseObjectRevisions: [],
    createdAt: 1,
    updatedAt: 1,
    revision: "rev-proposal",
  };
}

describe("buildDraftPreview", () => {
  it("projects candidates and existing changes behind a dashed layer", () => {
    const preview = buildDraftPreview(proposal(), snapshot);

    expect(preview.nodes).toHaveLength(1);
    expect(preview.nodes[0]).toMatchObject({
      id: "draft-object:create-object",
      type: "draftKnowledge",
      position: { x: 500, y: 100 },
    });
    expect(preview.edges).toHaveLength(1);
    expect(preview.edges[0]).toMatchObject({
      source: "draft-object:create-object",
      target: "placement-b",
      type: "draftRelation",
    });
    expect(preview.objectChanges["placement-a"]).toMatchObject({
      kind: "update",
      fields: ["title"],
    });
    expect(preview.objectChanges["placement-b"]).toMatchObject({
      kind: "reclassify",
      nextType: "hypothesis",
    });
    expect(preview.objectChanges["placement-c"]).toMatchObject({
      kind: "annotation",
      text: "Candidate note",
    });
    expect(preview.relationChanges["relation-1"]).toMatchObject({
      kind: "update",
      fields: ["reviewStatus"],
    });
  });

  it("ignores operations that are no longer pending", () => {
    const preview = buildDraftPreview(proposal("applied"), snapshot);

    expect(preview.objectChanges["placement-a"]).toBeUndefined();
    expect(preview.pendingOperationIds).not.toContain("update-object");
  });
});
