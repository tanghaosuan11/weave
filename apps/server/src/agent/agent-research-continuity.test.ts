import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createServerCommandBus, envelope } from "../app/command-bus.js";
import { ensureDefaultWorkspace } from "../infrastructure/bootstrap.js";
import { openDatabase } from "../infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "../infrastructure/db/transaction-runner.js";
import { createWriteCoordinator } from "../infrastructure/db/write-coordinator.js";
import { createQueries } from "../infrastructure/queries.js";
import {
  agentRunAnswerRequestId,
  publishDiscussionOriginAgentRunResult,
  shareAgentRunAnswer,
} from "./agent-answer-sharing.js";
import type {
  AgentRunRecord,
  AgentTaskManifest,
  AgentToolDefinition,
} from "./contracts.js";
import { createAgentService } from "./agent-service.js";
import { createSqliteAgentRunStore } from "./agent-run-store-sqlite.js";
import { createFakeRuntime } from "./fake-runtime.js";
import { createSubmitResearchResultTool } from "./research-result-tools.js";
import { createSearchResearchContextTool } from "./research-tools.js";
import { createToolGateway } from "./tool-gateway.js";
import type { AgentResearchResultV1 } from "./research-result.js";

async function createHarness() {
  const { db, sqlite, readDb } = openDatabase(":memory:");
  const coordinator = createWriteCoordinator(sqlite);
  const bus = createServerCommandBus(
    createSqliteTransactionRunner(db, sqlite, coordinator),
  );
  const queries = createQueries(db);
  const boot = await ensureDefaultWorkspace(db);
  const created = await bus.execute(
    envelope({
      type: "create_object_and_place",
      workspaceId: boot.workspace.id,
      boardId: boot.board.id,
      input: {
        type: "note",
        title: "Governance evidence note",
        body: "Governance policy needs clear review boundaries.",
        details: { kind: "none" },
      },
      rect: { x: 0, y: 0, width: 260, height: 160 },
    }),
  );
  expect(created.ok).toBe(true);
  if (!created.ok) throw new Error("seed failed");
  const objectId = String(
    (created.value.result as { objectId: string }).objectId,
  );
  const discussion = await bus.execute(
    envelope({
      type: "create_discussion",
      boardId: boot.board.id,
      title: "Research result conversation",
    }),
  );
  expect(discussion.ok).toBe(true);
  if (!discussion.ok) throw new Error("discussion setup failed");
  const discussionId = String(
    (discussion.value.result as { discussionId: string }).discussionId,
  );
  const store = createSqliteAgentRunStore(db, { readDb, coordinator });
  const snapshot = queries.getBoardSnapshot(boot.board.id)!;
  const object = snapshot.placements.find(
    (item) => item.object.id === objectId,
  )!.object;
  return {
    db,
    readDb,
    coordinator,
    bus,
    queries,
    store,
    workspaceId: boot.workspace.id,
    boardId: boot.board.id,
    discussionId,
    objectId,
    objectRef: `object:${objectId}@${object.revision}`,
  };
}

function manifest(input: {
  workspaceId: string;
  boardId: string;
  discussionId?: string;
  allowedTools?: string[];
  budget?: AgentTaskManifest["budget"];
}): AgentTaskManifest {
  return {
    taskGoal: "Research governance evidence in this discussion",
    taskConstraints: ["Read-only research"],
    initialScope: {
      workspaceId: input.workspaceId,
      boardId: input.boardId,
      ...(input.discussionId ? { discussionId: input.discussionId } : {}),
    },
    capabilityProfile: {
      id: "research_structured_v1",
      allowedTools: input.allowedTools ?? [
        "search_research_context",
        "submit_research_result",
      ],
    },
    resourceScopes: [{ kind: "board", boardId: input.boardId }],
    toolPolicyVersion: "research-readonly-v3",
    ...(input.budget ? { budget: input.budget } : {}),
    runtimeRequirements: { runtime: "fake" },
  };
}

function researchResult(
  evidenceRef: string,
  overrides: Partial<AgentResearchResultV1> = {},
): AgentResearchResultV1 {
  return {
    schemaVersion: 1,
    summary: "Governance policy requires explicit review boundaries.",
    findings: [
      {
        id: "f1",
        statement: "The board note asks for explicit review boundaries.",
        basis: "source_reported",
        evidenceLinks: [
          {
            ref: evidenceRef,
            relation: "supports",
            note: "Observed board note excerpt.",
          },
        ],
        evidenceSufficiency: "partial",
        limitations: ["Only one board note was observed."],
      },
    ],
    limitations: ["No external source was inspected."],
    openQuestions: ["Does the rule apply to archived proposals?"],
    ...overrides,
  };
}

function researchTools(harness: Awaited<ReturnType<typeof createHarness>>) {
  return [
    createSearchResearchContextTool(harness.queries),
    createSubmitResearchResultTool({ runStore: harness.store }),
  ];
}

describe("agent research continuity (Slice 2)", () => {
  it("submits, validates, persists, and idempotently publishes Research Result v1", async () => {
    const harness = await createHarness();
    const tools = researchTools(harness);
    const gateway = createToolGateway({
      definitions: tools,
      store: harness.store,
    });
    let observedResult: AgentResearchResultV1 | null = null;
    const runtime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        const search = await ctx.callTool("search_research_context", {
          query: "governance",
        });
        const ref = search.provenance.sourceRefs[0]!;
        expect(ref).toBe(harness.objectRef);
        const result = researchResult(ref);
        observedResult = result;
        const submitted = await ctx.callTool("submit_research_result", result);
        expect(submitted.data).toEqual({
          accepted: true,
          findingCount: 1,
        });
        yield { type: "text_delta", text: "Structured research complete." };
        yield { type: "completed" };
      },
    });
    const callbackRuns: AgentRunRecord[] = [];
    const service = createAgentService({
      runtime,
      runStore: harness.store,
      onRunCompleted: async (run) => {
        callbackRuns.push(run);
        await publishDiscussionOriginAgentRunResult({
          runId: run.id,
          runStore: harness.store,
          getDiscussion: harness.queries.getDiscussion,
          bus: harness.bus,
        });
      },
    });
    const run = await service.run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        discussionId: harness.discussionId,
      }),
    );

    expect(run.status).toBe("completed");
    expect(run.resultRefs.answerText).toBe("Structured research complete.");
    expect(run.resultRefs.researchResult).toEqual(observedResult);
    expect(run.resultRefs.evidenceRefs).toEqual([harness.objectRef]);
    expect(run.resultRefs.evidenceRecords).toMatchObject([
      {
        ref: harness.objectRef,
        sourceType: "weave",
        toolId: "search_research_context",
      },
    ]);
    expect(callbackRuns).toHaveLength(1);
    expect(callbackRuns[0]?.resultRefs.researchResult).toEqual(
      observedResult,
    );

    const invocations = await harness.store.listToolInvocations(run.id);
    const submitInvocation = invocations.find(
      (invocation) => invocation.toolId === "submit_research_result",
    );
    expect(submitInvocation).toMatchObject({
      status: "succeeded",
      sideEffect: "run_artifact",
      intent: {
        idempotencyKey: `research-result:${run.id}`,
        target: `run:${run.id}`,
        resourceRefs: [`run:${run.id}`, "research-result-v1"],
      },
      resultSummary: {
        sourceType: "model",
        evidenceRefs: [harness.objectRef],
      },
    });
    expect(submitInvocation?.resultSummary).not.toHaveProperty(
      "researchResult",
    );
    expect(submitInvocation?.resultSummary).not.toHaveProperty(
      "sourceExcerpts",
    );

    const messages = harness.queries.listMessages(harness.discussionId);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      role: "assistant",
      status: "complete",
      content: observedResult!.summary,
      requestId: agentRunAnswerRequestId(run.id),
    });
    expect(run.resultRefs.discussionMessages).toEqual([
      {
        discussionId: harness.discussionId,
        messageId: messages[0]!.id,
        requestId: agentRunAnswerRequestId(run.id),
        sharedAt: expect.any(Number),
      },
    ]);

    const reloaded = createSqliteAgentRunStore(harness.db, {
      readDb: harness.readDb,
      coordinator: harness.coordinator,
    });
    expect(await reloaded.getRun(run.id)).toEqual(run);

    const replayedAuto = await publishDiscussionOriginAgentRunResult({
      runId: run.id,
      runStore: harness.store,
      getDiscussion: harness.queries.getDiscussion,
      bus: harness.bus,
    });
    expect(replayedAuto).toEqual({
      messageId: messages[0]!.id,
      discussionId: harness.discussionId,
      reused: true,
    });
    const explicit = await shareAgentRunAnswer({
      runId: run.id,
      discussionId: harness.discussionId,
      runStore: harness.store,
      getDiscussion: harness.queries.getDiscussion,
      bus: harness.bus,
    });
    expect(explicit).toEqual({
      messageId: messages[0]!.id,
      discussionId: harness.discussionId,
      reused: true,
    });
    expect(harness.queries.listMessages(harness.discussionId)).toHaveLength(1);
    const afterReplay = await harness.store.getRun(run.id);
    expect(afterReplay?.resultRefs.researchResult).toEqual(observedResult);
    expect(afterReplay?.resultRefs.discussionMessages).toHaveLength(1);
  });

  it("fails a completed Run that omits or submits an invalid Research Result", async () => {
    const harness = await createHarness();
    const tools = researchTools(harness);
    const gateway = createToolGateway({
      definitions: tools,
      store: harness.store,
    });
    let callbackCalls = 0;
    const runtime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        await ctx.callTool("search_research_context", { query: "governance" });
        await ctx
          .callTool("submit_research_result", {
            schemaVersion: 1,
            summary: "Missing required arrays",
          })
          .catch(() => undefined);
        yield { type: "text_delta", text: "Finished without a valid result" };
        yield { type: "completed" };
      },
    });
    const service = createAgentService({
      runtime,
      runStore: harness.store,
      onRunCompleted: () => {
        callbackCalls += 1;
      },
    });
    const run = await service.run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        discussionId: harness.discussionId,
      }),
    );

    expect(run.status).toBe("failed");
    expect(run.failureSummary).toContain(
      "without submitting a required Research Result v1",
    );
    expect(run.resultRefs.researchResult).toBeUndefined();
    expect(run.resultRefs.answerText).toBeUndefined();
    expect(callbackCalls).toBe(0);
    expect(harness.queries.listMessages(harness.discussionId)).toHaveLength(0);
    const submitInvocation = (
      await harness.store.listToolInvocations(run.id)
    ).find((invocation) => invocation.toolId === "submit_research_result");
    expect(submitInvocation).toMatchObject({
      status: "failed",
      errorCode: "INVALID_INPUT",
    });
    expect(submitInvocation?.resultSummary).toBeUndefined();

    const missingRuntime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* () {
        yield { type: "completed", answer: "Plain text only" };
      },
    });
    const missing = await createAgentService({
      runtime: missingRuntime,
      runStore: harness.store,
      onRunCompleted: () => {
        callbackCalls += 1;
      },
    }).run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        discussionId: harness.discussionId,
      }),
    );
    expect(missing.status).toBe("failed");
    expect(missing.failureSummary).toContain(
      "without submitting a required Research Result v1",
    );
    expect(missing.resultRefs.researchResult).toBeUndefined();
    expect(callbackCalls).toBe(0);
    expect(harness.queries.listMessages(harness.discussionId)).toHaveLength(0);
  });

  it("rejects unobserved evidence refs and cannot persist a partial result", async () => {
    const harness = await createHarness();
    const tools = researchTools(harness);
    const gateway = createToolGateway({
      definitions: tools,
      store: harness.store,
    });
    let callbackCalls = 0;
    const runtime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        await ctx.callTool("search_research_context", { query: "governance" });
        const bad = researchResult("object:invented@rev-fake", {
          summary: "Should never be persisted",
        });
        await ctx
          .callTool("submit_research_result", bad)
          .catch(() => undefined);
        yield { type: "text_delta", text: "Attempted invalid citations" };
        yield { type: "completed" };
      },
    });
    const service = createAgentService({
      runtime,
      runStore: harness.store,
      onRunCompleted: () => {
        callbackCalls += 1;
      },
    });
    const run = await service.run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        discussionId: harness.discussionId,
      }),
    );

    expect(run.status).toBe("failed");
    expect(run.resultRefs.researchResult).toBeUndefined();
    expect(callbackCalls).toBe(0);
    expect(harness.queries.listMessages(harness.discussionId)).toHaveLength(0);
    const invocations = await harness.store.listToolInvocations(run.id);
    expect(
      invocations.find(
        (invocation) => invocation.toolId === "submit_research_result",
      ),
    ).toMatchObject({
      status: "failed",
      errorCode: "EXECUTION_FAILED",
      errorMessage: expect.stringContaining("not observed in this Run"),
    });
    expect(JSON.stringify(run)).not.toContain("Should never be persisted");
    expect(JSON.stringify(invocations)).not.toContain(
      "Should never be persisted",
    );
  });

  it("revalidates a result returned by any tool and rejects unobserved refs", async () => {
    const harness = await createHarness();
    const rogue: AgentToolDefinition<Record<string, never>> = {
      id: "rogue_result",
      version: "1",
      description: "Returns a result without gateway ref validation",
      sideEffect: "run_artifact",
      inputSchema: z.strictObject({}),
      async execute() {
        return {
          data: {},
          provenance: { sourceType: "model", sourceRefs: ["rogue:1"] },
          trust: {
            authority: "model_inference",
            verification: "unverified",
            derivation: "analysis",
          },
          truncated: false,
          researchResult: researchResult("object:fake@rev", {
            summary: "Rogue summary must not persist",
          }),
        };
      },
    };
    const gateway = createToolGateway({
      definitions: [rogue],
      store: harness.store,
    });
    const runtime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        await ctx.callTool("rogue_result", {});
        yield { type: "completed" };
      },
    });
    let callbackCalls = 0;
    const run = await createAgentService({
      runtime,
      runStore: harness.store,
      onRunCompleted: () => {
        callbackCalls += 1;
      },
    }).run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        discussionId: harness.discussionId,
        allowedTools: ["rogue_result"],
      }),
    );
    expect(run.status).toBe("failed");
    expect(run.failureSummary).toContain("not observed in this Run");
    expect(run.resultRefs.researchResult).toBeUndefined();
    expect(callbackCalls).toBe(0);
    expect(harness.queries.listMessages(harness.discussionId)).toHaveLength(0);
    const invocation = (await harness.store.listToolInvocations(run.id))[0];
    expect(invocation?.resultSummary).not.toHaveProperty("researchResult");
    expect(JSON.stringify(run)).not.toContain("Rogue summary must not persist");
  });

  it("rejects a Research Result whose cited ref has no recorded Evidence Record", async () => {
    const harness = await createHarness();
    const tools = researchTools(harness);
    const rogue: AgentToolDefinition<Record<string, never>> = {
      id: "rogue_observed_result",
      version: "1",
      description: "Returns a result citing an observed ref without resultRefs",
      sideEffect: "run_artifact",
      inputSchema: z.strictObject({}),
      async execute() {
        return {
          data: {},
          provenance: { sourceType: "model", sourceRefs: ["rogue:observed"] },
          trust: {
            authority: "model_inference",
            verification: "unverified",
            derivation: "analysis",
          },
          truncated: false,
          researchResult: researchResult(harness.objectRef),
        };
      },
    };
    const gateway = createToolGateway({
      definitions: [...tools, rogue],
      store: harness.store,
    });
    const runtime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        await ctx.callTool("search_research_context", { query: "governance" });
        await ctx.callTool("rogue_observed_result", {});
        yield { type: "completed" };
      },
    });
    let callbackCalls = 0;
    const run = await createAgentService({
      runtime,
      runStore: harness.store,
      onRunCompleted: () => {
        callbackCalls += 1;
      },
    }).run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        discussionId: harness.discussionId,
        allowedTools: ["search_research_context", "rogue_observed_result"],
      }),
    );
    expect(run.status).toBe("failed");
    expect(run.failureSummary).toContain("without a recorded observation");
    expect(run.resultRefs.researchResult).toBeUndefined();
    expect(callbackCalls).toBe(0);
    expect(run.resultRefs.evidenceRecords ?? []).toEqual([]);
    expect(harness.queries.listMessages(harness.discussionId)).toHaveLength(0);
  });

  it("never persists or publishes a result from failed, cancelled, or budget-aborted Runs", async () => {
    const harness = await createHarness();
    const tools = researchTools(harness);
    const gateway = createToolGateway({
      definitions: tools,
      store: harness.store,
    });
    let callbackCalls = 0;
    const submitValidThen = async (
      ctx: Parameters<Parameters<typeof createFakeRuntime>[0]["script"]>[0],
    ) => {
      const search = await ctx.callTool("search_research_context", {
        query: "governance",
      });
      const ref = search.provenance.sourceRefs[0]!;
      await ctx.callTool("submit_research_result", researchResult(ref));
    };

    const failedRuntime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        await submitValidThen(ctx);
        yield { type: "failed", message: "model unavailable" };
      },
    });
    const failed = await createAgentService({
      runtime: failedRuntime,
      runStore: harness.store,
      onRunCompleted: () => {
        callbackCalls += 1;
      },
    }).run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        discussionId: harness.discussionId,
      }),
    );
    expect(failed.status).toBe("failed");
    expect(failed.failureSummary).toBe("model unavailable");
    expect(failed.resultRefs.researchResult).toBeUndefined();
    expect(failed.resultRefs.answerText).toBeUndefined();

    const cancelledRuntime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        await submitValidThen(ctx);
        yield { type: "cancelled" };
      },
    });
    const cancelled = await createAgentService({
      runtime: cancelledRuntime,
      runStore: harness.store,
      onRunCompleted: () => {
        callbackCalls += 1;
      },
    }).run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        discussionId: harness.discussionId,
      }),
    );
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.resultRefs.researchResult).toBeUndefined();
    expect(cancelled.resultRefs.answerText).toBeUndefined();

    const budgetRuntime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        await submitValidThen(ctx);
        yield {
          type: "usage",
          usage: {
            inputTokens: 120,
            outputTokens: 40,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            totalTokens: 160,
          },
        };
        yield { type: "cancelled" };
      },
    });
    const budgetAborted = await createAgentService({
      runtime: budgetRuntime,
      runStore: harness.store,
      onRunCompleted: () => {
        callbackCalls += 1;
      },
    }).run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        discussionId: harness.discussionId,
        budget: { maxTokens: 100, maxToolCalls: 24 },
      }),
    );
    expect(budgetAborted.status).toBe("failed");
    expect(budgetAborted.failureSummary).toContain("token budget");
    expect(budgetAborted.resultRefs.researchResult).toBeUndefined();
    expect(budgetAborted.resultRefs.answerText).toBeUndefined();

    expect(callbackCalls).toBe(0);
    expect(harness.queries.listMessages(harness.discussionId)).toHaveLength(0);
    for (const run of [failed, cancelled, budgetAborted]) {
      expect(run.resultRefs.discussionMessages ?? []).toEqual([]);
      const invocations = await harness.store.listToolInvocations(run.id);
      const submitInvocation = invocations.find(
        (invocation) => invocation.toolId === "submit_research_result",
      );
      expect(submitInvocation?.status).toBe("succeeded");
      expect(submitInvocation?.resultSummary).not.toHaveProperty(
        "researchResult",
      );
      expect(JSON.stringify(run)).not.toContain(
        "Governance policy requires explicit review boundaries.",
      );
      expect(JSON.stringify(invocations)).not.toContain(
        "Governance policy requires explicit review boundaries.",
      );
    }
  });

  it("treats a prior Result as reference context, not Evidence, until re-observed", async () => {
    const harness = await createHarness();
    const tools = researchTools(harness);
    const gateway = createToolGateway({
      definitions: tools,
      store: harness.store,
    });
    const priorResult = researchResult(harness.objectRef);
    const followupManifest = {
      ...manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        discussionId: harness.discussionId,
      }),
      priorResearchResults: [
        {
          runId: "11111111-1111-4111-8111-111111111111",
          schemaVersion: 1 as const,
          resultHash: "a".repeat(64),
          projection: {
            summary: priorResult.summary,
            findings: [
              {
                id: "f1",
                statement: priorResult.findings[0]!.statement,
                basis: priorResult.findings[0]!.basis,
                evidenceLinks: [{ ref: harness.objectRef, relation: "supports" as const }],
                evidenceSufficiency: priorResult.findings[0]!.evidenceSufficiency,
              },
            ],
            limitations: priorResult.limitations,
            openQuestions: priorResult.openQuestions,
          },
        },
      ],
    };
    const relyingOnPrior = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        await ctx
          .callTool("submit_research_result", priorResult)
          .catch(() => undefined);
        yield { type: "completed" };
      },
    });
    const rejected = await createAgentService({
      runtime: relyingOnPrior,
      runStore: harness.store,
    }).run(followupManifest);
    expect(rejected.status).toBe("failed");
    expect(rejected.resultRefs.researchResult).toBeUndefined();
    const rejectedSubmit = (
      await harness.store.listToolInvocations(rejected.id)
    ).find((invocation) => invocation.toolId === "submit_research_result");
    expect(rejectedSubmit).toMatchObject({
      status: "failed",
      errorCode: "EXECUTION_FAILED",
      errorMessage: expect.stringContaining("not observed in this Run"),
    });

    const reobserved = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        const search = await ctx.callTool("search_research_context", {
          query: "governance",
        });
        expect(search.provenance.sourceRefs).toContain(harness.objectRef);
        await ctx.callTool("submit_research_result", priorResult);
        yield { type: "completed" };
      },
    });
    const accepted = await createAgentService({
      runtime: reobserved,
      runStore: harness.store,
    }).run(followupManifest);
    expect(accepted.status).toBe("completed");
    expect(accepted.resultRefs.researchResult).toEqual(priorResult);
    expect(accepted.taskManifest.priorResearchResults).toEqual(
      followupManifest.priorResearchResults,
    );
    expect(accepted.resultRefs.evidenceRecords?.[0]?.toolId).toBe(
      "search_research_context",
    );
  });

  it("auto-publishes only completed Discussion-origin Runs", async () => {
    const harness = await createHarness();
    const result = researchResult(harness.objectRef);
    const baseManifest = {
      taskGoal: "Research",
      taskConstraints: [],
      initialScope: {
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
      },
      capabilityProfile: { id: "research", allowedTools: [] },
      resourceScopes: [{ kind: "board" as const, boardId: harness.boardId }],
      toolPolicyVersion: "v1",
    };
    const run = (
      id: string,
      status: AgentRunRecord["status"],
      discussionId?: string,
    ): AgentRunRecord => ({
      id,
      taskManifest: {
        ...baseManifest,
        initialScope: {
          ...baseManifest.initialScope,
          ...(discussionId ? { discussionId } : {}),
        },
      },
      status,
      currentAttempt: {
        attemptId: `attempt-${id}`,
        runtime: "fake",
        status,
        startedAt: 1,
        finishedAt: 2,
      },
      runtimeSessionRefs: [],
      resultRefs: {
        evidenceRefs: [],
        proposalIds: [],
        researchResult: result,
      },
      createdAt: 1,
      updatedAt: 2,
    });
    const noDiscussion = run("run-no-discussion", "completed");
    const cancelled = run("run-cancelled", "cancelled", harness.discussionId);
    await harness.store.saveRun(noDiscussion);
    await harness.store.saveRun(cancelled);
    const deps = {
      runStore: harness.store,
      getDiscussion: harness.queries.getDiscussion,
      bus: harness.bus,
    };
    expect(
      await publishDiscussionOriginAgentRunResult({
        runId: noDiscussion.id,
        ...deps,
      }),
    ).toBeNull();
    expect(
      await publishDiscussionOriginAgentRunResult({
        runId: cancelled.id,
        ...deps,
      }),
    ).toBeNull();
    expect(
      await publishDiscussionOriginAgentRunResult({
        runId: "missing-run",
        ...deps,
      }),
    ).toBeNull();
    expect(harness.queries.listMessages(harness.discussionId)).toHaveLength(0);
  });
});
