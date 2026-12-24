import { describe, expect, it } from "vitest";
import type {
  AIProposalRecord,
  BoardSnapshot,
  Decision,
  DecisionAnalysis,
  DecisionAnalysisRun,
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
    observedBoardRevision: "board-rev",
    baseObjectRevisions: [],
    createdAt: 1,
    updatedAt: 1,
    revision: `rev-${id}`,
  };
}

function decisionFixture(options?: {
  evidenceRevision?: string;
  frameRevision?: string;
}): { decision: Decision; board: BoardSnapshot } {
  const evidenceRevision = options?.evidenceRevision ?? "e-1";
  const frameRevision = options?.frameRevision ?? "frame-1";
  const members = [
    {
      objectId: "q",
      role: "question" as const,
      revision: "q-1",
      title: "Which route?",
    },
    {
      objectId: "o1",
      role: "option" as const,
      revision: "o1-1",
      title: "Route A",
    },
    {
      objectId: "o2",
      role: "option" as const,
      revision: "o2-1",
      title: "Route B",
    },
    {
      objectId: "k",
      role: "criterion" as const,
      revision: "k-1",
      title: "Learning",
    },
    {
      objectId: "s",
      role: "scenario" as const,
      revision: "s-1",
      title: "Resource-poor",
    },
    {
      objectId: "e",
      role: "evidence" as const,
      revision: "e-1",
      title: "Evidence",
    },
  ];
  const evidenceRef = {
    objectId: "e",
    revision: "e-1",
    title: "Evidence",
  };
  const analysis: DecisionAnalysis = {
    summary: "Route B is more robust when resources are limited.",
    evaluations: [
      {
        optionId: "o1",
        criterionId: "k",
        assessment: "mixed",
        basis: "inference",
        rationale: "Route A has some learning value.",
        sourceRefs: [evidenceRef],
      },
      {
        optionId: "o2",
        criterionId: "k",
        assessment: "unknown",
        basis: "unknown",
        rationale: "No local evidence.",
        sourceRefs: [],
      },
    ],
    scenarioRankings: [
      {
        scenarioId: "s",
        applicable: true,
        orderedOptionIds: ["o2", "o1"],
        rationale: "Route B fits constrained resources.",
        uncertainties: ["Teacher capacity is unknown."],
        sourceRefs: [evidenceRef],
      },
    ],
    rules: [
      {
        id: "R1",
        when: {
          scenarioIds: ["s"],
          conditionText: "Resources are limited.",
        },
        then: { optionIds: ["o2"], mode: "single" },
        uncertainties: [],
        sourceRefs: [evidenceRef],
      },
    ],
    missingEvidence: [
      {
        optionId: "o2",
        criterionId: "k",
        reason: "No local evidence.",
      },
    ],
    assumptions: ["The evidence card is current."],
  };
  const run: DecisionAnalysisRun = {
    id: "run-1",
    decisionId: "decision-1",
    frameRevision: "frame-1",
    inputHash: "hash-1",
    inputSnapshot: {
      frameRevision: "frame-1",
      members: members.map((member) => ({
        ...member,
        excerpt: "",
        tags: [],
      })),
      sourceUserMessageIds: ["message-1"],
    },
    generatedAnalysis: analysis,
    acceptedAnalysis: analysis,
    model: { providerId: "fake", modelId: "fake" },
    sourceUserMessageIds: ["message-1"],
    createdAt: 10,
    savedAt: 20,
    savedBy: { type: "user" },
  };
  const decision: Decision = {
    id: "decision-1",
    workspaceId,
    boardId,
    primaryDiscussionId: "discussion-1",
    title: "Which route?",
    frame: {
      questionObjectId: "q",
      optionObjectIds: ["o1", "o2"],
      criterionObjectIds: ["k"],
      scenarioObjectIds: ["s"],
      evidenceObjectIds: ["e"],
      composition: "alternatives",
      revision: frameRevision,
    },
    analysisRuns: [run],
    currentDecision: {
      discussionId: "discussion-1",
      outcomeId: "decision-outcome",
      analysisRunId: "run-1",
      ruleId: "R1",
      decidedAt: 30,
      decidedBy: { type: "user" },
    },
    createdAt: 1,
    updatedAt: 20,
    revision: "decision-rev",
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
    placements: members.map((member, index) => ({
      placement: {
        id: `placement-${member.objectId}`,
        workspaceId,
        boardId,
        objectId: member.objectId,
        x: index * 10,
        y: 0,
        width: 100,
        height: 100,
        sectionId: null,
        collapsed: false,
        zIndex: 1,
        createdAt: 1,
        updatedAt: 2,
        revision: `placement-${member.objectId}-1`,
      },
      object: object(
        member.objectId,
        member.objectId === "e" && evidenceRevision !== "e-1"
          ? "Evidence updated"
          : member.title,
        member.objectId === "e" ? evidenceRevision : member.revision,
      ),
    })),
    relations: [],
  };

  return { decision, board };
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

const decisionOutcome: DiscussionOutcome = {
  ...outcome("decision-outcome", 50),
  kind: "decision",
  text: "Use route B when resources are limited.",
  capturedFrom: {
    kind: "decision_analysis",
    decisionId: "decision-1",
    analysisRunId: "run-1",
    ruleId: "R1",
  },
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

  it("shows the current decision and a fresh latest run", () => {
    const { decision, board } = decisionFixture();
    const state = buildReEntryState({
      lastSnapshot: null,
      outcomes: [decisionOutcome],
      proposals: [],
      board,
      decision,
    });

    expect(state.hasContent).toBe(true);
    expect(state.decision).toMatchObject({
      decisionId: "decision-1",
      currentDecisionText: "Use route B when resources are limited.",
      currentDecisionAt: 50,
      latestRunId: "run-1",
      latestRunAt: 20,
      runCount: 1,
      stale: false,
      frameChanged: false,
      affectedEvaluationCount: 0,
      affectedRuleIds: [],
    });
  });

  it("marks the latest run stale when cited evidence changes", () => {
    const { decision, board } = decisionFixture({
      evidenceRevision: "e-2",
    });
    const state = buildReEntryState({
      lastSnapshot: null,
      outcomes: [decisionOutcome],
      proposals: [],
      board,
      decision,
    });

    expect(state.decision?.stale).toBe(true);
    expect(state.decision?.changedMembers).toEqual([
      expect.objectContaining({
        objectId: "e",
        role: "evidence",
        title: "Evidence updated",
        kind: "changed",
      }),
    ]);
    expect(state.decision?.affectedEvaluationCount).toBe(1);
    expect(state.decision?.affectedRuleIds).toEqual(["R1"]);
  });

  it("marks the latest run stale when the frame revision changed", () => {
    const { decision, board } = decisionFixture({
      frameRevision: "frame-2",
    });
    const state = buildReEntryState({
      lastSnapshot: null,
      outcomes: [decisionOutcome],
      proposals: [],
      board,
      decision,
    });

    expect(state.decision?.stale).toBe(true);
    expect(state.decision?.frameChanged).toBe(true);
    expect(state.decision?.changedMembers).toEqual([]);
  });
});
