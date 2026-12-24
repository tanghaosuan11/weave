import { describe, expect, it } from "vitest";
import { createServerCommandBus, envelope } from "../app/command-bus.js";
import { ensureDefaultWorkspace } from "../infrastructure/bootstrap.js";
import { openDatabase } from "../infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "../infrastructure/db/transaction-runner.js";
import { createQueries } from "../infrastructure/queries.js";
import {
  AgentFindingProposalError,
  promoteAgentFindingToProposal,
} from "./agent-finding-proposal.js";
import { createInMemoryAgentRunStore } from "./agent-run-store.js";
import type { AgentRunRecord, AgentTaskManifest } from "./contracts.js";
import type { AgentResearchResultV1 } from "./research-result.js";

const RUN_ID = "33333333-3333-4333-8333-333333333333";
const REF_GITHUB = "github:acme/demo@abcdef1234567890:src/file.ts#sha256:abc123";
const REF_LOCAL = "local:local:src/app.ts#sha256:def456";

async function createHarness() {
  const { db, sqlite } = openDatabase(":memory:");
  const bus = createServerCommandBus(
    createSqliteTransactionRunner(db, sqlite),
  );
  const queries = createQueries(db);
  const boot = await ensureDefaultWorkspace(db);
  const discussion = await bus.execute(
    envelope({
      type: "create_discussion",
      boardId: boot.board.id,
      title: "Finding promotion discussion",
    }),
  );
  expect(discussion.ok).toBe(true);
  if (!discussion.ok) throw new Error("discussion setup failed");
  const discussionId = String(
    (discussion.value.result as { discussionId: string }).discussionId,
  );
  const store = createInMemoryAgentRunStore();
  return {
    db,
    bus,
    queries,
    store,
    workspaceId: boot.workspace.id,
    boardId: boot.board.id,
    discussionId,
  };
}

function manifest(input: {
  workspaceId: string;
  boardId: string;
  discussionId?: string;
}): AgentTaskManifest {
  return {
    taskGoal: "Research review boundaries",
    taskConstraints: [],
    initialScope: {
      workspaceId: input.workspaceId,
      boardId: input.boardId,
      ...(input.discussionId ? { discussionId: input.discussionId } : {}),
    },
    capabilityProfile: {
      id: "research_readonly_v3",
      allowedTools: ["submit_research_result"],
    },
    resourceScopes: [{ kind: "board", boardId: input.boardId }],
    toolPolicyVersion: "research-readonly-v3",
  };
}

function researchResult(
  overrides: Partial<AgentResearchResultV1> = {},
): AgentResearchResultV1 {
  return {
    schemaVersion: 1,
    summary: "Review boundaries are needed for governance claims.",
    findings: [
      {
        id: "f1",
        statement: "The note requests explicit human review boundaries.",
        basis: "source_reported",
        evidenceLinks: [
          {
            ref: REF_GITHUB,
            relation: "supports",
            note: "Read from the repository.",
          },
          {
            ref: REF_LOCAL,
            relation: "qualifies",
            note: "Local code confirms the limitation.",
          },
          {
            ref: REF_GITHUB,
            relation: "supports",
          },
        ],
        evidenceSufficiency: "partial",
        limitations: ["Only two sources observed."],
      },
      {
        id: "f2",
        statement: "A second finding stays on the Run until promoted.",
        basis: "inference",
        evidenceLinks: [],
        evidenceSufficiency: "not_assessed",
      },
    ],
    limitations: ["No external web source checked."],
    openQuestions: ["Should archived proposals be exempt?"],
    ...overrides,
  };
}

function completedRun(input: {
  workspaceId: string;
  boardId: string;
  discussionId: string;
  messageId?: string;
  evidenceRecords?: AgentRunRecord["resultRefs"]["evidenceRecords"];
  result?: AgentResearchResultV1;
  status?: AgentRunRecord["status"];
}): AgentRunRecord {
  const result = input.result ?? researchResult();
  const evidenceRecords =
    input.evidenceRecords ??
    [
      {
        ref: REF_GITHUB,
        sourceType: "external" as const,
        revision: "abcdef1234567890",
        observedAt: 555,
        invocationId: "invocation-github",
        toolId: "github_read_file",
        attemptId: "attempt-1",
        truncated: false,
        trust: {
          authority: "external_unverified",
          verification: "unverified",
          derivation: "observation",
        },
        excerpt: "export const reviewBoundary = true;",
        excerptTruncated: false,
      },
      {
        ref: REF_LOCAL,
        sourceType: "environment" as const,
        revision: "def456",
        observedAt: 556,
        invocationId: "invocation-local",
        toolId: "read_local_workspace_file",
        attemptId: "attempt-1",
        truncated: false,
        trust: {
          authority: "observed_data",
          verification: "unverified",
          derivation: "observation",
        },
        excerpt: "const mode = 'safe';",
        excerptTruncated: true,
      },
    ];
  return {
    id: RUN_ID,
    taskManifest: manifest({
      workspaceId: input.workspaceId,
      boardId: input.boardId,
      discussionId: input.discussionId,
    }),
    status: input.status ?? "completed",
    currentAttempt: {
      attemptId: "attempt-1",
      runtime: "fake",
      status: input.status ?? "completed",
      startedAt: 1,
      finishedAt: 2,
    },
    runtimeSessionRefs: [],
    resultRefs: {
      answerText: "Completed research.",
      evidenceRefs: [REF_GITHUB, REF_LOCAL],
      evidenceRecords,
      proposalIds: [],
      researchResult: result,
      ...(input.messageId
        ? {
            discussionMessages: [
              {
                discussionId: input.discussionId,
                messageId: input.messageId,
                requestId: `agent-run:${RUN_ID}`,
                sharedAt: 3,
              },
            ],
          }
        : {}),
    },
    createdAt: 1,
    updatedAt: 2,
  };
}

async function appendResultMessage(
  harness: Awaited<ReturnType<typeof createHarness>>,
): Promise<string> {
  const appended = await harness.bus.execute(
    envelope({
      type: "append_assistant_answer",
      discussionId: harness.discussionId,
      requestId: `agent-run:${RUN_ID}`,
      content: "Review boundaries are needed for governance claims.",
    }),
  );
  expect(appended.ok).toBe(true);
  if (!appended.ok) throw new Error("assistant message setup failed");
  return String(
    (appended.value.result as { messageId: string }).messageId,
  );
}

function expectedDependencies(runId = RUN_ID) {
  return [
    {
      kind: "evidence" as const,
      ref: REF_GITHUB,
      sourceType: "external" as const,
      revision: "abcdef1234567890",
      observedAt: 555,
      excerpt: "export const reviewBoundary = true;",
      excerptTruncated: false,
      sourceRunId: runId,
      sourceFindingId: "f1",
    },
    {
      kind: "evidence" as const,
      ref: REF_LOCAL,
      sourceType: "environment" as const,
      revision: "def456",
      observedAt: 556,
      excerpt: "const mode = 'safe';",
      excerptTruncated: true,
      sourceRunId: runId,
      sourceFindingId: "f1",
    },
  ];
}

describe("Finding → Proposal promotion", () => {
  it("creates a pending Proposal with evidence dependencies and preserves the origin through apply/trace", async () => {
    const harness = await createHarness();
    const messageId = await appendResultMessage(harness);
    await harness.store.saveRun(
      completedRun({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        discussionId: harness.discussionId,
        messageId,
      }),
    );

    const promoted = await promoteAgentFindingToProposal({
      runId: RUN_ID,
      findingId: "f1",
      type: "claim",
      title: "Review boundaries",
      body: "Explicit human review boundaries are required.",
      runStore: harness.store,
      queries: harness.queries,
      bus: harness.bus,
    });
    expect(promoted).toMatchObject({
      discussionId: harness.discussionId,
      runId: RUN_ID,
      findingId: "f1",
      idempotentReplay: false,
    });

    const proposal = harness.queries.getProposal(promoted.proposalId);
    expect(
      harness.queries
        .listAuditEvents(harness.workspaceId)
        .find((event) => event.commandType === "create_discussion_proposal")
        ?.actor,
    ).toEqual({ type: "ai", provider: "fake" });
    expect(proposal).toMatchObject({
      status: "pending",
      discussionId: harness.discussionId,
      boardId: harness.boardId,
      draft: {
        schemaVersion: 1,
        summary: expect.stringContaining("Finding f1"),
        operations: [
          {
            opId: "finding_create",
            type: "create_object",
            object: {
              type: "claim",
              title: "Review boundaries",
              body: "Explicit human review boundaries are required.",
            },
          },
          {
            opId: "finding_place",
            type: "place_object",
            object: { kind: "new", ref: "finding_card" },
          },
        ],
      },
      operationSources: {
        finding_create: [
          {
            kind: "discussion_message",
            discussionId: harness.discussionId,
            messageId,
          },
        ],
      },
      inputDependencies: expectedDependencies(),
    });
    // Promoting creates only a pending Proposal, never a KnowledgeObject.
    expect(
      harness.queries.getBoardSnapshot(harness.boardId)?.placements,
    ).toHaveLength(0);

    const replay = await promoteAgentFindingToProposal({
      runId: RUN_ID,
      findingId: "f1",
      type: "claim",
      title: "Review boundaries",
      body: "Explicit human review boundaries are required.",
      runStore: harness.store,
      queries: harness.queries,
      bus: harness.bus,
    });
    expect(replay.proposalId).toBe(promoted.proposalId);
    expect(replay.idempotentReplay).toBe(true);
    expect(
      harness.queries.listProposals(harness.discussionId),
    ).toHaveLength(1);

    const applied = await harness.bus.execute(
      envelope({
        type: "apply_proposal",
        proposalId: promoted.proposalId,
        operationIds: ["finding_create", "finding_place"],
      }),
    );
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    const updated = harness.queries.getProposal(promoted.proposalId);
    const objectId = updated?.operationStates.find(
      (state) => state.opId === "finding_create",
    )?.resolvedObjectId;
    expect(objectId).toBeDefined();
    const trace = harness.queries.getObjectTrace(
      objectId!,
      harness.boardId,
    );
    expect(trace?.generation[0]?.source.proposalId).toBe(promoted.proposalId);
    expect(trace?.generation[0]?.source.inputDependencies).toEqual(
      expectedDependencies(),
    );
    expect(trace?.contentOrigins[0]?.source).toMatchObject({
      kind: "message",
      messageId,
      messageRole: "assistant",
    });
    const placements =
      harness.queries.getBoardSnapshot(harness.boardId)?.placements ?? [];
    expect(placements).toHaveLength(1);
    expect(placements[0]?.object.id).toBe(objectId);
    // Only the explicitly promoted finding exists as a card.
    expect(JSON.stringify(placements)).not.toContain(
      "A second finding stays on the Run until promoted.",
    );
  });

  it("rejects missing runs, non-completed runs, missing results, findings, or evidence records", async () => {
    const harness = await createHarness();
    const baseRun = completedRun({
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      discussionId: harness.discussionId,
    });
    const promote = (overrides: Partial<Parameters<typeof promoteAgentFindingToProposal>[0]> = {}) =>
      promoteAgentFindingToProposal({
        runId: RUN_ID,
        findingId: "f1",
        type: "claim",
        title: "Card",
        body: "Body",
        runStore: harness.store,
        queries: harness.queries,
        bus: harness.bus,
        ...overrides,
      });

    await expect(promote()).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });

    await harness.store.saveRun(baseRun);
    await expect(promote({ findingId: "missing" })).rejects.toMatchObject({
      code: "FINDING_NOT_FOUND",
      status: 404,
    });
    await expect(promote({ title: "   " })).rejects.toMatchObject({
      code: "PROPOSAL_REJECTED",
      status: 400,
    });
    expect(
      harness.queries.listProposals(harness.discussionId),
    ).toHaveLength(0);

    await harness.store.saveRun({
      ...baseRun,
      status: "failed",
      currentAttempt: { ...baseRun.currentAttempt, status: "failed" },
    });
    await expect(promote()).rejects.toMatchObject({
      code: "RUN_NOT_COMPLETED",
      status: 409,
    });

    await harness.store.saveRun({
      ...baseRun,
      resultRefs: { ...baseRun.resultRefs, researchResult: undefined },
    });
    await expect(promote()).rejects.toMatchObject({
      code: "RESEARCH_RESULT_REQUIRED",
      status: 409,
    });

    const noDiscussionRun = completedRun({
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      discussionId: harness.discussionId,
    });
    noDiscussionRun.taskManifest = {
      ...noDiscussionRun.taskManifest,
      initialScope: {
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
      },
    };
    await harness.store.saveRun(noDiscussionRun);
    await expect(promote()).rejects.toMatchObject({
      code: "DISCUSSION_REQUIRED",
      status: 400,
    });

    const mismatched = completedRun({
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      discussionId: harness.discussionId,
    });
    mismatched.taskManifest = {
      ...mismatched.taskManifest,
      initialScope: {
        ...mismatched.taskManifest.initialScope,
        boardId: "44444444-4444-4444-8444-444444444444",
      },
    };
    await harness.store.saveRun(mismatched);
    await expect(promote()).rejects.toMatchObject({
      code: "DISCUSSION_MISMATCH",
      status: 400,
    });

    await harness.store.saveRun({
      ...baseRun,
      resultRefs: {
        ...baseRun.resultRefs,
        evidenceRecords: baseRun.resultRefs.evidenceRecords?.filter(
          (record) => record.ref !== REF_LOCAL,
        ),
      },
    });
    await expect(promote()).rejects.toMatchObject({
      code: "EVIDENCE_RECORD_MISSING",
      status: 409,
    });
    expect(
      harness.queries.listProposals(harness.discussionId),
    ).toHaveLength(0);
    expect(
      harness.queries.getBoardSnapshot(harness.boardId)?.placements,
    ).toHaveLength(0);
  });
});
