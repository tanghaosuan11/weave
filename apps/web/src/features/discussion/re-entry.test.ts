import { describe, expect, it } from "vitest";
import type {
  AIProposalRecord,
  BoardSnapshot,
  DiscussionContextSnapshot,
  DiscussionOutcome,
  KnowledgeObject,
} from "@thinking/core";
import { buildReEntryState } from "./re-entry";

const boardId = "board-1";
const workspaceId = "workspace-1";

function object(
  id: string,
  title: string,
  revision: string,
  updatedAt = 2,
): KnowledgeObject {
  return {
    id,
    workspaceId,
    type: "claim",
    title,
    body: { format: "markdown", text: "" },
    details: { kind: "none" },
    tags: [],
    origin: { type: "user" },
    createdAt: 1,
    updatedAt,
    revision,
  };
}

function outcome(
  id: string,
  keptAt: number,
  status: DiscussionOutcome["status"] = "kept",
): DiscussionOutcome {
  return {
    id,
    workspaceId,
    discussionId: "discussion-1",
    kind: "finding",
    text: `Outcome ${id}`,
    status,
    origin: { type: "ai" },
    keptBy: { type: "user" },
    sourceMessageIds: ["message-1"],
    capturedFrom: {
      kind: "summary_claim",
      summaryUpdatedAt: 1,
      coveredThroughMessageId: "message-1",
      category: "userAsserted",
    },
    captureKey: `key-${id}`,
    keptAt,
    createdAt: keptAt,
    updatedAt: keptAt,
    revision: `rev-${id}`,
  };
}

function proposal(
  id: string,
  status: AIProposalRecord["status"],
): AIProposalRecord {
  return {
    id,
    workspaceId,
    boardId,
    discussionId: "discussion-1",
    draft: {
      schemaVersion: 1,
      summary: "Proposal",
      response: "Proposal",
      operations: [],
    },
    status,
    operationStates: [],
    baseBoardRevision: "board-rev",
    baseObjectRevisions: [],
    createdAt: 1,
    updatedAt: 1,
    revision: `rev-${id}`,
  };
}

const snapshot: DiscussionContextSnapshot = {
  boardId,
  selectedObjectIds: ["a", "b", "c"],
  includedObjects: [
    { objectId: "a", revision: "a-1", includedAs: "root" },
    { objectId: "b", revision: "b-1", includedAs: "related" },
    { objectId: "c", revision: "c-1", includedAs: "related" },
  ],
  objects: [
    {
      objectId: "a",
      revision: "a-1",
      type: "claim",
      title: "A",
      excerpt: "",
      origin: { type: "user" },
    },
    {
      objectId: "b",
      revision: "b-1",
      type: "claim",
      title: "B",
      excerpt: "",
      origin: { type: "user" },
    },
    {
      objectId: "c",
      revision: "c-1",
      type: "claim",
      title: "C",
      excerpt: "",
      origin: { type: "user" },
    },
  ],
  relations: [
    {
      relationId: "r1",
      revision: "r1-1",
      sourceObjectId: "a",
      targetObjectId: "b",
      type: "supports",
      reviewStatus: "unreviewed",
      origin: { type: "user" },
    },
    {
      relationId: "r2",
      revision: "r2-1",
      sourceObjectId: "b",
      targetObjectId: "c",
      type: "related_to",
      reviewStatus: "unreviewed",
      origin: { type: "user" },
    },
  ],
  recentMessages: [],
  boardRevision: 1,
  createdAt: 100,
};

const board: BoardSnapshot = {
  board: {
    id: boardId,
    workspaceId,
    title: "Board",
    createdAt: 1,
    updatedAt: 2,
    revision: "board-2",
  },
  viewState: null,
  sections: [],
  placements: [
    {
      placement: {
        id: "placement-a",
        workspaceId,
        boardId,
        objectId: "a",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        sectionId: null,
        collapsed: false,
        zIndex: 1,
        createdAt: 1,
        updatedAt: 2,
        revision: "placement-a-2",
      },
      object: object("a", "A updated", "a-2"),
    },
  ],
  relations: [
    {
      id: "r1",
      workspaceId,
      sourceObjectId: "a",
      targetObjectId: "b",
      type: "supports",
      reviewStatus: "endorsed",
      origin: { type: "user" },
      createdAt: 1,
      updatedAt: 2,
      revision: "r1-2",
    },
  ],
};

describe("buildReEntryState", () => {
  it("compares the last snapshot with the current board", () => {
    const state = buildReEntryState({
      lastSnapshot: snapshot,
      outcomes: [
        outcome("new", 200),
        outcome("old", 50),
        outcome("promoted", 300, "promoted"),
      ],
      summary: {
        overview: "Summary",
        userAsserted: [],
        aiSuggested: [],
        unresolved: [
          { text: "What is still open?", sourceMessageIds: ["message-1"] },
        ],
        coveredThroughMessageId: "message-1",
        updatedAt: 1,
      },
      proposals: [
        proposal("pending", "pending"),
        proposal("partial", "partially_applied"),
        proposal("done", "applied"),
      ],
      board,
    });

    expect(state.newOutcomes.map((item) => item.id)).toEqual(["new"]);
    expect(state.unresolved).toHaveLength(1);
    expect(state.pendingProposals.map((item) => item.id)).toEqual([
      "pending",
      "partial",
    ]);
    expect(state.objectChanges).toEqual(
      expect.arrayContaining([
        { objectId: "a", title: "A updated", kind: "changed" },
        { objectId: "b", title: "B", kind: "not_on_board" },
        { objectId: "c", title: "C", kind: "not_on_board" },
      ]),
    );
    expect(state.relationChanges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ relationId: "r1", kind: "changed" }),
        expect.objectContaining({ relationId: "r2", kind: "not_visible" }),
      ]),
    );
    expect(state.hasContent).toBe(true);
  });

  it("shows all kept outcomes when there is no prior snapshot", () => {
    const state = buildReEntryState({
      lastSnapshot: null,
      outcomes: [outcome("one", 10), outcome("two", 20)],
      proposals: [],
      board: null,
    });

    expect(state.newOutcomes.map((item) => item.id)).toEqual(["one", "two"]);
    expect(state.objectChanges).toEqual([]);
    expect(state.relationChanges).toEqual([]);
    expect(state.hasContent).toBe(true);
  });

  it("is empty when there is nothing to continue", () => {
    const state = buildReEntryState({
      lastSnapshot: null,
      outcomes: [],
      proposals: [],
      board: null,
    });

    expect(state.hasContent).toBe(false);
  });
});
