import { describe, expect, it } from "vitest";
import type {
  AIProposalDraft,
  Board,
  BoardPlacement,
  BoardSnapshot,
  KnowledgeObject,
} from "@thinking/core";
import {
  buildProposalLookup,
  describeObjectAnnotation,
  describeObjectUpdate,
  describeReclassification,
  describeRelationUpdate,
  groupProposalOperations,
  resolveAppliedProposalObjects,
  resolveObjectRefTitle,
} from "./proposal-display";

const now = 1;
const board: Board = {
  id: "board-1",
  workspaceId: "ws-1",
  title: "Board",
  createdAt: now,
  updatedAt: now,
  revision: "board-rev",
};
const object: KnowledgeObject = {
  id: "obj-1",
  workspaceId: "ws-1",
  type: "claim",
  title: "Existing claim",
  body: { format: "markdown", text: "" },
  details: { kind: "none" },
  tags: [],
  origin: { type: "user" },
  createdAt: now,
  updatedAt: now,
  revision: "obj-rev",
};
const placement: BoardPlacement = {
  id: "placement-1",
  workspaceId: "ws-1",
  boardId: board.id,
  objectId: object.id,
  x: 0,
  y: 0,
  width: 280,
  height: 168,
  sectionId: null,
  collapsed: false,
  zIndex: 1,
  createdAt: now,
  updatedAt: now,
  revision: "placement-rev",
};
const snapshot: BoardSnapshot = {
  board,
  viewState: null,
  sections: [],
  placements: [{ placement, object }],
  relations: [
    {
      id: "rel-1",
      workspaceId: "ws-1",
      sourceObjectId: object.id,
      targetObjectId: "obj-2",
      type: "supports",
      reviewStatus: "unreviewed",
      origin: { type: "user" },
      createdAt: now,
      updatedAt: now,
      revision: "rel-rev",
    },
  ],
};

const draft: AIProposalDraft = {
  schemaVersion: 1,
  summary: "Add a question and update a claim",
  response: "",
  operations: [
    {
      opId: "op1",
      type: "create_object",
      ref: "q1",
      object: {
        type: "question",
        title: "New question",
        body: "Why?",
      },
    },
    {
      opId: "op2",
      type: "update_object",
      target: { kind: "existing", objectId: object.id },
      patch: { title: "Renamed claim", body: "Updated" },
    },
    {
      opId: "op3",
      type: "create_relation",
      source: { kind: "new", ref: "q1" },
      target: { kind: "existing", objectId: object.id },
      relationType: "related_to",
    },
    {
      opId: "op4",
      type: "place_object",
      object: { kind: "new", ref: "q1" },
      section: { kind: "existing", sectionId: "section-1" },
    },
    {
      opId: "op5",
      type: "update_relation",
      target: { relationId: "rel-1" },
      patch: { reviewStatus: "challenged" },
    },
    {
      opId: "op6",
      type: "reclassify_object",
      target: { kind: "existing", objectId: object.id },
      targetType: "hypothesis",
    },
    {
      opId: "op7",
      type: "append_object_annotation",
      target: { kind: "existing", objectId: object.id },
      text: "Additional nuance for the claim.",
    },
  ],
};

describe("proposal display", () => {
  it("groups operations by meaning", () => {
    const groups = groupProposalOperations(draft.operations);
    expect(groups.newObjects).toHaveLength(1);
    expect(groups.objectUpdates).toHaveLength(1);
    expect(groups.objectAnnotations).toHaveLength(1);
    expect(groups.objectReclassifications).toHaveLength(1);
    expect(groups.relations).toHaveLength(1);
    expect(groups.relationUpdates).toHaveLength(1);
    expect(groups.layout).toHaveLength(1);
  });

  it("resolves new and existing object names", () => {
    const lookup = buildProposalLookup(draft, snapshot);
    expect(
      resolveObjectRefTitle({ kind: "new", ref: "q1" }, lookup),
    ).toBe("New question");
    expect(
      resolveObjectRefTitle(
        { kind: "existing", objectId: object.id },
        lookup,
      ),
    ).toBe("Existing claim");
  });

  it("resolves applied Proposal objects for history navigation", () => {
    const lookup = buildProposalLookup(draft, snapshot);
    const proposal = {
      id: "proposal-1",
      workspaceId: "ws-1",
      boardId: "board-1",
      discussionId: "discussion-1",
      draft,
      status: "applied" as const,
      operationStates: [
        {
          opId: "op1",
          status: "applied" as const,
          resolvedObjectId: "obj-new",
        },
        {
          opId: "op2",
          status: "applied" as const,
          resolvedObjectId: object.id,
        },
        {
          opId: "op6",
          status: "applied" as const,
          resolvedObjectId: object.id,
        },
        {
          opId: "op3",
          status: "rejected" as const,
        },
      ],
      observedBoardRevision: "board-rev",
      baseObjectRevisions: [],
      createdAt: now,
      updatedAt: now,
      revision: "proposal-rev",
    };
    expect(resolveAppliedProposalObjects(proposal, lookup)).toEqual([
      { objectId: "obj-new", title: "New question", change: "created" },
      { objectId: object.id, title: "Existing claim", change: "updated" },
    ]);
  });

  it("describes an update without exposing op ids", () => {
    const lookup = buildProposalLookup(draft, snapshot);
    const update = draft.operations.find((op) => op.type === "update_object");
    expect(update?.type).toBe("update_object");
    if (update?.type !== "update_object") return;
    expect(describeObjectUpdate(update, lookup)).toEqual({
      currentTitle: "Existing claim",
      currentType: "claim",
      changedFields: ["title", "body"],
      nextTitle: "Renamed claim",
    });
  });

  it("describes an additive annotation without exposing op ids", () => {
    const lookup = buildProposalLookup(draft, snapshot);
    const annotation = draft.operations.find(
      (op) => op.type === "append_object_annotation",
    );
    expect(annotation?.type).toBe("append_object_annotation");
    if (annotation?.type !== "append_object_annotation") return;
    expect(describeObjectAnnotation(annotation, lookup)).toEqual({
      title: "Existing claim",
      text: "Additional nuance for the claim.",
    });
  });

  it("describes a reclassification with current and next types", () => {
    const lookup = buildProposalLookup(draft, snapshot);
    const reclassify = draft.operations.find(
      (op) => op.type === "reclassify_object",
    );
    expect(reclassify?.type).toBe("reclassify_object");
    if (reclassify?.type !== "reclassify_object") return;
    expect(describeReclassification(reclassify, lookup)).toEqual({
      title: "Existing claim",
      currentType: "claim",
      nextType: "hypothesis",
    });
  });

  it("describes a relation update with current endpoints and status", () => {
    const lookup = buildProposalLookup(draft, snapshot);
    const update = draft.operations.find(
      (op) => op.type === "update_relation",
    );
    expect(update?.type).toBe("update_relation");
    if (update?.type !== "update_relation") return;
    expect(describeRelationUpdate(update, lookup)).toEqual({
      sourceTitle: "Existing claim",
      targetTitle: "Object obj-2",
      currentType: "supports",
      currentReviewStatus: "unreviewed",
      changedFields: ["reviewStatus"],
      nextReviewStatus: "challenged",
    });
  });
});
