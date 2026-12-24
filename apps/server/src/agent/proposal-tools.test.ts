import { describe, expect, it } from "vitest";
import { createServerCommandBus, envelope } from "../app/command-bus.js";
import { ensureDefaultWorkspace } from "../infrastructure/bootstrap.js";
import { openDatabase } from "../infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "../infrastructure/db/transaction-runner.js";
import { createQueries } from "../infrastructure/queries.js";
import type { AIProposalDraft } from "@thinking/core";
import { createInMemoryAgentRunStore } from "./agent-run-store.js";
import {
  createSubmitCanvasProposalTool,
  deriveAgentProposalId,
} from "./proposal-tools.js";
import { createAgentToolContext } from "./tool-context.js";
import { createToolGateway } from "./tool-gateway.js";
import type { AgentTaskManifest } from "./contracts.js";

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
      title: "Research discussion",
    }),
  );
  if (!discussion.ok) throw new Error("create discussion failed");
  const discussionId = String(
    (discussion.value.result as { discussionId: string }).discussionId,
  );
  return {
    db,
    sqlite,
    bus,
    queries,
    workspaceId: boot.workspace.id,
    boardId: boot.board.id,
    boardRevision: boot.board.revision,
    discussionId,
  };
}

function draft(summary: string): AIProposalDraft {
  return {
    schemaVersion: 1,
    summary,
    response: "",
    operations: [
      {
        opId: "create_evidence",
        type: "create_object",
        ref: "evidence_1",
        object: {
          type: "evidence",
          title: "GitHub source observation",
          body: "Observed behavior in the authorized repository.",
          details: {
            kind: "evidence",
            evidence: {
              sourceKind: "url",
              sourceUrl: "https://github.com/acme/demo/blob/abc/src/file.ts",
            },
          },
        },
      },
      {
        opId: "place_evidence",
        type: "place_object",
        object: { kind: "new", ref: "evidence_1" },
      },
    ],
  };
}

function context(input: {
  workspaceId: string;
  boardId: string;
  discussionId: string;
  allowedTools?: string[];
  resourceScopes?: AgentTaskManifest["resourceScopes"];
}) {
  return createAgentToolContext({
    runId: "run-proposal",
    attemptId: "attempt-proposal",
    manifest: {
      taskGoal: "Draft a proposal",
      taskConstraints: [],
      initialScope: {
        workspaceId: input.workspaceId,
        boardId: input.boardId,
        discussionId: input.discussionId,
      },
      capabilityProfile: {
        id: "research",
        allowedTools: input.allowedTools ?? ["submit_canvas_proposal"],
      },
      resourceScopes: input.resourceScopes ?? [
        { kind: "board", boardId: input.boardId },
      ],
      toolPolicyVersion: "v1",
    },
  });
}

describe("submit_canvas_proposal tool", () => {
  it("creates a pending Proposal draft via CommandBus and links cited evidence", async () => {
    const harness = await createHarness();
    const store = createInMemoryAgentRunStore();
    const toolContext = context({
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      discussionId: harness.discussionId,
    });
    const sourceRef = "github:acme/demo@abc:src/file.ts#sha256:123";
    await store.recordToolInvocation({
      id: "read-invocation",
      runId: toolContext.runId,
      attemptId: toolContext.attemptId,
      toolId: "github_read_file",
      toolVersion: "1",
      sideEffect: "read",
      status: "succeeded",
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      argumentsHash: "hash",
      startedAt: 1,
      finishedAt: 2,
      resultSummary: {
        sourceRefs: [sourceRef],
        truncated: false,
        trust: {
          authority: "external_unverified",
          verification: "unverified",
          derivation: "observation",
        },
      },
    });
    const tool = createSubmitCanvasProposalTool({
      bus: harness.bus,
      queries: harness.queries,
      runStore: store,
    });
    const gateway = createToolGateway({
      definitions: [tool],
      store,
    });

    const result = await gateway.execute(
      "submit_canvas_proposal",
      {
        draft: draft("Draft evidence from GitHub"),
        citedSourceRefs: [sourceRef],
      },
      toolContext,
    );

    const data = result.data as {
      proposalId: string;
      discussionId: string;
      status: string;
    };
    expect(data.discussionId).toBe(harness.discussionId);
    expect(data.status).toBe("draft_created");
    const proposal = harness.queries.getProposal(data.proposalId);
    expect(proposal?.status).toBe("pending");
    expect(proposal?.observedBoardRevision).toBe(harness.boardRevision);
    expect(proposal?.draft.summary).toBe("Draft evidence from GitHub");
    expect(proposal?.inputDependencies).toEqual([
      { kind: "evidence", ref: sourceRef },
    ]);
    // The board is untouched until a human applies the proposal.
    expect(
      harness.queries.getBoardSnapshot(harness.boardId)?.placements,
    ).toEqual([]);
    expect(result.resultRefs).toEqual({
      evidenceRefs: [sourceRef],
      proposalIds: [data.proposalId],
    });
    const invocations = await store.listToolInvocations(toolContext.runId);
    const proposalInvocation = invocations.find(
      (invocation) => invocation.toolId === "submit_canvas_proposal",
    );
    expect(proposalInvocation).toMatchObject({
      status: "succeeded",
      sideEffect: "propose",
      intent: {
        toolPolicyVersion: "v1",
        idempotencyKey: `proposal:${data.proposalId}`,
        target: `proposal:${data.proposalId}`,
        resourceRefs: [
          `board:${harness.boardId}`,
          `discussion:${harness.discussionId}`,
          sourceRef,
        ],
        recordedAt: expect.any(Number),
      },
      resultSummary: {
        evidenceRefs: [sourceRef],
        proposalIds: [data.proposalId],
      },
    });
  });

  it("rejects uncited source refs and out-of-scope discussions", async () => {
    const harness = await createHarness();
    const store = createInMemoryAgentRunStore();
    const tool = createSubmitCanvasProposalTool({
      bus: harness.bus,
      queries: harness.queries,
      runStore: store,
    });
    const toolContext = context({
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      discussionId: harness.discussionId,
    });

    await expect(
      tool.execute(
        {
          draft: draft("Uncited"),
          citedSourceRefs: ["github:fabricated@ref:file#sha256:bad"],
        },
        toolContext,
      ),
    ).rejects.toThrow(/Cited source refs/);

    const discoveryRef = "github-search:acme/demo?q=config";
    await store.recordToolInvocation({
      id: "search-invocation",
      runId: toolContext.runId,
      attemptId: toolContext.attemptId,
      toolId: "github_search_code",
      toolVersion: "1",
      sideEffect: "read",
      status: "succeeded",
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      argumentsHash: "hash-search",
      startedAt: 1,
      finishedAt: 2,
      resultSummary: {
        sourceType: "external",
        sourceRefs: [discoveryRef],
        observedAt: 2,
        discoveryOnly: true,
        truncated: false,
        trust: {
          authority: "external_unverified",
          verification: "unverified",
          derivation: "observation",
        },
      },
    });
    await expect(
      tool.execute(
        {
          draft: draft("Discovery only"),
          citedSourceRefs: [discoveryRef],
        },
        toolContext,
      ),
    ).rejects.toThrow(/non-discovery/);

    const analysisRef = "proposal:previous-proposal";
    await store.recordToolInvocation({
      id: "analysis-invocation",
      runId: toolContext.runId,
      attemptId: toolContext.attemptId,
      toolId: "submit_canvas_proposal",
      toolVersion: "1",
      sideEffect: "propose",
      status: "succeeded",
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      argumentsHash: "hash-analysis",
      startedAt: 3,
      finishedAt: 4,
      resultSummary: {
        sourceType: "weave",
        sourceRefs: [analysisRef],
        observedAt: 4,
        truncated: false,
        trust: {
          authority: "model_inference",
          verification: "unverified",
          derivation: "analysis",
        },
      },
    });
    await expect(
      tool.execute(
        {
          draft: draft("Analysis output only"),
          citedSourceRefs: [analysisRef],
        },
        toolContext,
      ),
    ).rejects.toThrow(/observation/);

    const missingDiscussionContext = context({
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      discussionId: "missing-discussion",
    });
    await expect(
      tool.execute({ draft: draft("Wrong discussion") }, missingDiscussionContext),
    ).rejects.toThrow(/outside the current Run scope/);

    expect(
      harness.queries.listProposals(harness.discussionId),
    ).toHaveLength(0);
  });

  it("reuses the same Proposal draft across retries in one Run", async () => {
    const harness = await createHarness();
    const store = createInMemoryAgentRunStore();
    const toolContext = context({
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      discussionId: harness.discussionId,
    });
    const tool = createSubmitCanvasProposalTool({
      bus: harness.bus,
      queries: harness.queries,
      runStore: store,
    });
    const gateway = createToolGateway({ definitions: [tool], store });
    const args = {
      draft: draft("Idempotent draft"),
      citedSourceRefs: [],
    };

    const first = await gateway.execute(
      "submit_canvas_proposal",
      args,
      toolContext,
    );
    const second = await gateway.execute(
      "submit_canvas_proposal",
      args,
      toolContext,
    );
    const firstData = first.data as {
      proposalId: string;
      status: string;
      idempotentReplay: boolean;
    };
    const secondData = second.data as {
      proposalId: string;
      status: string;
      idempotentReplay: boolean;
    };
    expect(firstData).toMatchObject({
      status: "draft_created",
      idempotentReplay: false,
    });
    expect(secondData).toMatchObject({
      status: "draft_reused",
      idempotentReplay: true,
    });
    expect(secondData.proposalId).toBe(firstData.proposalId);
    expect(
      harness.queries.listProposals(harness.discussionId),
    ).toHaveLength(1);

    const different = await gateway.execute(
      "submit_canvas_proposal",
      {
        draft: draft("Different draft"),
        citedSourceRefs: [],
      },
      toolContext,
    );
    expect((different.data as { proposalId: string }).proposalId).not.toBe(
      firstData.proposalId,
    );
    expect(
      harness.queries.listProposals(harness.discussionId),
    ).toHaveLength(2);

    // Key order does not change the deterministic id.
    expect(
      deriveAgentProposalId({
        runId: "run-proposal",
        discussionId: harness.discussionId,
        draft: { b: 1, a: { d: 2, c: 3 } },
      }),
    ).toBe(
      deriveAgentProposalId({
        runId: "run-proposal",
        discussionId: harness.discussionId,
        draft: { a: { c: 3, d: 2 }, b: 1 },
      }),
    );
  });

  it("derives structured input dependencies from observation source refs", async () => {
    const harness = await createHarness();
    const store = createInMemoryAgentRunStore();
    const toolContext = context({
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      discussionId: harness.discussionId,
    });
    const objectId = crypto.randomUUID();
    const relationId = crypto.randomUUID();
    const decisionId = crypto.randomUUID();
    const commitSha = "a".repeat(40);
    const objectRef = `object:${objectId}@rev-object`;
    const relationRef = `relation:${relationId}@rev-relation`;
    const decisionRef = `decision:${decisionId}@rev-frame`;
    const evidenceRef = `github:acme/demo@${commitSha}:src/file.ts#sha256:abc`;
    await store.recordToolInvocation({
      id: "observation-invocation",
      runId: toolContext.runId,
      attemptId: toolContext.attemptId,
      toolId: "read_research_context",
      toolVersion: "1",
      sideEffect: "read",
      status: "succeeded",
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      argumentsHash: "hash-observation",
      startedAt: 1,
      finishedAt: 2,
      resultSummary: {
        sourceType: "weave",
        sourceRefs: [objectRef, relationRef, decisionRef],
        revision: "board-rev",
        observedAt: 10,
        truncated: false,
        trust: {
          authority: "authoritative_record",
          verification: "unverified",
          derivation: "observation",
        },
      },
    });
    await store.recordToolInvocation({
      id: "github-invocation",
      runId: toolContext.runId,
      attemptId: toolContext.attemptId,
      toolId: "github_read_file",
      toolVersion: "1",
      sideEffect: "read",
      status: "succeeded",
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      argumentsHash: "hash-github",
      startedAt: 3,
      finishedAt: 4,
      resultSummary: {
        sourceType: "external",
        sourceRefs: [evidenceRef],
        revision: commitSha,
        observedAt: 555,
        truncated: false,
        trust: {
          authority: "external_unverified",
          verification: "unverified",
          derivation: "observation",
        },
      },
    });
    const tool = createSubmitCanvasProposalTool({
      bus: harness.bus,
      queries: harness.queries,
      runStore: store,
    });
    const gateway = createToolGateway({ definitions: [tool], store });
    const result = await gateway.execute(
      "submit_canvas_proposal",
      {
        draft: draft("Structured dependencies"),
        citedSourceRefs: [objectRef, relationRef, decisionRef, evidenceRef],
      },
      toolContext,
    );
    const proposalId = (result.data as { proposalId: string }).proposalId;
    const proposal = harness.queries.getProposal(proposalId);
    expect(proposal?.inputDependencies).toEqual([
      {
        kind: "object_revision",
        ref: objectRef,
        objectId,
        revision: "rev-object",
      },
      {
        kind: "relation_revision",
        ref: relationRef,
        relationId,
        revision: "rev-relation",
      },
      {
        kind: "decision_revision",
        ref: decisionRef,
        decisionId,
        frameRevision: "rev-frame",
      },
      {
        kind: "evidence",
        ref: evidenceRef,
        sourceType: "external",
        revision: commitSha,
        observedAt: 555,
      },
    ]);
  });

  it("recovers a Proposal committed before the tool invocation finished", async () => {
    const harness = await createHarness();
    const store = createInMemoryAgentRunStore();
    const toolContext = context({
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      discussionId: harness.discussionId,
    });
    const recoveredDraft = draft("Committed before crash");
    const proposalId = deriveAgentProposalId({
      runId: toolContext.runId,
      discussionId: harness.discussionId,
      draft: recoveredDraft,
    });
    const committed = await harness.bus.execute(
      envelope({
        type: "create_discussion_proposal",
        proposalId,
        discussionId: harness.discussionId,
        draft: recoveredDraft,
        observedBoardRevision: harness.boardRevision,
        baseObjectRevisions: [],
      }),
    );
    expect(committed.ok).toBe(true);

    const tool = createSubmitCanvasProposalTool({
      bus: harness.bus,
      queries: harness.queries,
      runStore: store,
    });
    const gateway = createToolGateway({ definitions: [tool], store });
    const replay = await gateway.execute(
      "submit_canvas_proposal",
      { draft: recoveredDraft },
      toolContext,
    );
    expect(replay.data).toMatchObject({
      proposalId,
      status: "draft_reused",
      idempotentReplay: true,
    });
    expect(
      harness.queries.listProposals(harness.discussionId),
    ).toHaveLength(1);
  });
});
