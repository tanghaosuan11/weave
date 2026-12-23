import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createServerCommandBus, envelope } from "../app/command-bus.js";
import { ensureDefaultWorkspace } from "../infrastructure/bootstrap.js";
import { openDatabase } from "../infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "../infrastructure/db/transaction-runner.js";
import { createQueries } from "../infrastructure/queries.js";
import type {
  AgentRunRecord,
  AgentTaskManifest,
  AgentToolInvocationRecord,
} from "../agent/contracts.js";
import type { AgentResearchResultV1 } from "../agent/research-result.js";
import { hashAgentResearchResult } from "../agent/research-result.js";
import { AgentReconciliationError } from "../agent/agent-reconciliation.js";
import { AgentFindingProposalError } from "../agent/agent-finding-proposal.js";
import { createSqliteAgentSessionOperationStore } from "../agent/agent-session-operations-sqlite.js";
import { createPiSessionService } from "../agent/agent-session-service.js";
import { createAgentRoutes } from "./agent-route.js";

async function createHarness() {
  const { db, sqlite } = openDatabase(":memory:");
  const bus = createServerCommandBus(
    createSqliteTransactionRunner(db, sqlite),
  );
  const queries = createQueries(db);
  const boot = await ensureDefaultWorkspace(db);
  return { db, sqlite, bus, queries, boot };
}

describe("agent routes", () => {
  it("builds a server-owned manifest and ignores client capability overrides", async () => {
    const harness = await createHarness();
    let capturedManifest: unknown;
    const run: AgentRunRecord = {
      id: "run-1",
      taskManifest: {
        taskGoal: "unused",
        taskConstraints: [],
        initialScope: {
          workspaceId: harness.boot.workspace.id,
          boardId: harness.boot.board.id,
        },
        capabilityProfile: { id: "unused", allowedTools: [] },
        resourceScopes: [],
        toolPolicyVersion: "unused",
      },
      status: "completed",
      currentAttempt: {
        attemptId: "attempt-1",
        runtime: "pi",
        status: "completed",
        startedAt: 1,
        finishedAt: 2,
      },
      runtimeSessionRefs: ["pi:test"],
      resultRefs: { evidenceRefs: [], proposalIds: [] },
      createdAt: 1,
      updatedAt: 2,
    };
    const runs = new Map([[run.id, run]]);
    const app = createAgentRoutes({
      queries: harness.queries,
      runtime: { provider: "weave-provider", model: "weave-model" },
      agentService: {
        async start(manifest) {
          capturedManifest = manifest;
          return {
            run: { ...run, taskManifest: manifest },
            completion: Promise.resolve({ ...run, taskManifest: manifest }),
          };
        },
        async run() {
          throw new Error("run should not be called by route");
        },
        async cancel() {
          return true;
        },
      } as never,
      runStore: {
        async getRun(id) {
          return runs.get(id) ?? null;
        },
        async listToolInvocations() {
          return [];
        },
      },
    });

    const response = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        boardId: harness.boot.board.id,
        taskGoal: "Research a repository",
        repositoryScopes: [
          { id: "acme/demo", refs: ["main"], paths: ["src"] },
        ],
        webDomains: ["example.com"],
      }),
    });
    expect(response.status).toBe(202);
    expect(capturedManifest).toMatchObject({
      taskGoal: "Research a repository",
      initialScope: {
        workspaceId: harness.boot.workspace.id,
        boardId: harness.boot.board.id,
      },
      capabilityProfile: {
        id: "research_readonly_v3",
        allowedTools: [
          "search_research_context",
          "read_research_context",
          "submit_research_result",
          "submit_canvas_proposal",
          "github_list_repository_tree",
          "github_search_code",
          "github_read_file",
          "fetch_public_web_page",
        ],
      },
      resourceScopes: [
        { kind: "board", boardId: harness.boot.board.id },
        {
          kind: "repository",
          id: "acme/demo",
          refs: ["main"],
          paths: ["src"],
        },
        { kind: "web", domain: "example.com" },
      ],
      toolPolicyVersion: "research-readonly-v3",
      budget: { maxToolCalls: 24, maxDurationMs: 180_000, maxTokens: 200_000 },
      runtimeRequirements: {
        runtime: "pi",
        provider: "weave-provider",
        model: "weave-model",
      },
    });

    const override = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        boardId: harness.boot.board.id,
        taskGoal: "Try to override tools",
        allowedTools: ["bash"],
      }),
    });
    expect(override.status).toBe(400);

    const fetched = await app.request("/runs/run-1");
    expect(fetched.status).toBe(200);
    expect(await fetched.json()).toMatchObject({ id: "run-1" });
    const invocations = await app.request("/runs/run-1/invocations");
    expect(invocations.status).toBe(200);
    expect(await invocations.json()).toEqual([]);

    const listedMissing = await app.request(
      `/runs?workspaceId=${harness.boot.workspace.id}`,
    );
    expect(listedMissing.status).toBe(503);
    const listApp = createAgentRoutes({
      queries: harness.queries,
      runStore: {
        async getRun() {
          return null;
        },
        async listToolInvocations() {
          return [];
        },
      },
      listRuns: (workspaceId, limit) => {
        expect(workspaceId).toBe(harness.boot.workspace.id);
        expect(limit).toBe(10);
        return [run];
      },
    });
    const listed = await listApp.request(
      `/runs?workspaceId=${harness.boot.workspace.id}&limit=10`,
    );
    expect(listed.status).toBe(200);
    expect(await listed.json()).toMatchObject([{ id: run.id }]);
  });

  it("rejects a discussion that does not belong to the requested board", async () => {
    const harness = await createHarness();
    const created = await harness.bus.execute(
      envelope({
        type: "create_discussion",
        boardId: harness.boot.board.id,
        title: "Scoped discussion",
      }),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const discussionId = String(
      (created.value.result as { discussionId: string }).discussionId,
    );
    const otherBoard = await harness.bus.execute(
      envelope({
        type: "create_board",
        workspaceId: harness.boot.workspace.id,
        title: "Other board",
      }),
    );
    expect(otherBoard.ok).toBe(true);
    if (!otherBoard.ok) return;
    const otherBoardId = String(
      (otherBoard.value.result as { boardId: string }).boardId,
    );
    const app = createAgentRoutes({
      queries: harness.queries,
      agentService: {
        async start() {
          throw new Error("should not run");
        },
        async run() {
          throw new Error("should not run");
        },
        async cancel() {
          return false;
        },
      } as never,
      runStore: {
        async getRun() {
          return null;
        },
        async listToolInvocations() {
          return [];
        },
      },
    });
    const response = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        boardId: otherBoardId,
        discussionId,
        taskGoal: "Mismatched scope",
      }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "BOARD_MISMATCH",
    });
  });

  it("prepares an initial context snapshot when the request selects a discussion", async () => {
    const harness = await createHarness();
    const discussion = await harness.bus.execute(
      envelope({
        type: "create_discussion",
        boardId: harness.boot.board.id,
        title: "Context snapshot discussion",
      }),
    );
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );
    let preparedRequest: Record<string, unknown> | null = null;
    let capturedManifest: AgentTaskManifest | null = null;
    const run: AgentRunRecord = {
      id: "run-context",
      taskManifest: {
        taskGoal: "unused",
        taskConstraints: [],
        initialScope: {
          workspaceId: harness.boot.workspace.id,
          boardId: harness.boot.board.id,
        },
        capabilityProfile: { id: "unused", allowedTools: [] },
        resourceScopes: [],
        toolPolicyVersion: "unused",
      },
      status: "running",
      currentAttempt: {
        attemptId: "attempt-context",
        runtime: "pi",
        status: "running",
        startedAt: 1,
      },
      runtimeSessionRefs: [],
      resultRefs: { evidenceRefs: [], proposalIds: [] },
      createdAt: 1,
      updatedAt: 1,
    };
    const app = createAgentRoutes({
      queries: harness.queries,
      contextService: {
        async prepare(request) {
          preparedRequest = request as unknown as Record<string, unknown>;
          return {
            requestHash: "b".repeat(64),
            contextHash: "a".repeat(64),
            resolverVersion: "v1",
            context: {} as never,
            snapshot: {} as never,
          };
        },
      },
      agentService: {
        async start(manifest) {
          capturedManifest = manifest;
          return {
            run: { ...run, taskManifest: manifest },
            completion: Promise.resolve({
              ...run,
              taskManifest: manifest,
            }),
          };
        },
        async run() {
          throw new Error("unused");
        },
        async cancel() {
          return true;
        },
      } as never,
      runStore: {
        async getRun() {
          return run;
        },
        async listToolInvocations() {
          return [];
        },
      },
    });

    const response = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        boardId: harness.boot.board.id,
        discussionId,
        taskGoal: "Research with context",
      }),
    });
    expect(response.status).toBe(202);
    expect(preparedRequest).toMatchObject({
      boardId: harness.boot.board.id,
      discussionId,
      prompt: "Research with context",
      mode: "answer",
    });
    expect(capturedManifest?.contextSnapshotRef).toBe("b".repeat(64));
  });

  it("passes selected board objects into manifest scope and context snapshot", async () => {
    const harness = await createHarness();
    const created = await harness.bus.execute(
      envelope({
        type: "create_object_and_place",
        workspaceId: harness.boot.workspace.id,
        boardId: harness.boot.board.id,
        input: {
          type: "note",
          title: "Selected card",
          body: "Selected context body",
          details: { kind: "none" },
        },
        rect: { x: 0, y: 0, width: 260, height: 160 },
      }),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const objectId = String(
      (created.value.result as { objectId: string }).objectId,
    );
    const discussion = await harness.bus.execute(
      envelope({
        type: "create_discussion",
        boardId: harness.boot.board.id,
        title: "Selected context discussion",
      }),
    );
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );
    let preparedRequest: Record<string, unknown> | null = null;
    let capturedManifest: AgentTaskManifest | null = null;
    const run: AgentRunRecord = {
      id: "run-selected-context",
      taskManifest: {
        taskGoal: "unused",
        taskConstraints: [],
        initialScope: {
          workspaceId: harness.boot.workspace.id,
          boardId: harness.boot.board.id,
        },
        capabilityProfile: { id: "unused", allowedTools: [] },
        resourceScopes: [],
        toolPolicyVersion: "unused",
      },
      status: "running",
      currentAttempt: {
        attemptId: "attempt-selected-context",
        runtime: "pi",
        status: "running",
        startedAt: 1,
      },
      runtimeSessionRefs: [],
      resultRefs: { evidenceRefs: [], proposalIds: [] },
      createdAt: 1,
      updatedAt: 1,
    };
    const app = createAgentRoutes({
      queries: harness.queries,
      contextService: {
        async prepare(request) {
          preparedRequest = request as unknown as Record<string, unknown>;
          return {
            requestHash: "c".repeat(64),
            contextHash: "d".repeat(64),
            resolverVersion: "v1",
            context: {} as never,
            snapshot: {} as never,
          };
        },
      },
      agentService: {
        async start(manifest) {
          capturedManifest = manifest;
          return {
            run: { ...run, taskManifest: manifest },
            completion: Promise.resolve({
              ...run,
              taskManifest: manifest,
            }),
          };
        },
        async run() {
          throw new Error("unused");
        },
        async cancel() {
          return true;
        },
      } as never,
      runStore: {
        async getRun() {
          return run;
        },
        async listToolInvocations() {
          return [];
        },
      },
    });

    const response = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        boardId: harness.boot.board.id,
        discussionId,
        selectedObjectIds: [objectId],
        taskGoal: "Research selected card",
      }),
    });
    expect(response.status).toBe(202);
    expect(capturedManifest?.initialScope.objectIds).toEqual([objectId]);
    expect(preparedRequest).toMatchObject({
      boardId: harness.boot.board.id,
      discussionId,
      prompt: "Research selected card",
      turnReferenceIds: [objectId],
    });

    const missingDiscussion = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        boardId: harness.boot.board.id,
        selectedObjectIds: [objectId],
        taskGoal: "Research selected card without discussion",
      }),
    });
    expect(missingDiscussion.status).toBe(400);
    expect(await missingDiscussion.json()).toMatchObject({
      code: "INVALID_CONTEXT_SELECTION",
    });

    const outsideBoard = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        boardId: harness.boot.board.id,
        discussionId,
        selectedObjectIds: ["99999999-9999-4999-8999-999999999999"],
        taskGoal: "Research outside board object",
      }),
    });
    expect(outsideBoard.status).toBe(400);
    expect(await outsideBoard.json()).toMatchObject({
      code: "INVALID_CONTEXT_SELECTION",
    });

    const duplicate = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        boardId: harness.boot.board.id,
        discussionId,
        selectedObjectIds: [objectId, objectId],
        taskGoal: "Research duplicate selection",
      }),
    });
    expect(duplicate.status).toBe(400);
    expect(await duplicate.json()).toMatchObject({
      code: "VALIDATION_FAILED",
    });
  });

  it("references a completed prior Result only within the same workspace, board, and discussion", async () => {
    const harness = await createHarness();
    const discussion = await harness.bus.execute(
      envelope({
        type: "create_discussion",
        boardId: harness.boot.board.id,
        title: "Prior result discussion",
      }),
    );
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );
    const otherDiscussion = await harness.bus.execute(
      envelope({
        type: "create_discussion",
        boardId: harness.boot.board.id,
        title: "Other discussion",
      }),
    );
    expect(otherDiscussion.ok).toBe(true);
    if (!otherDiscussion.ok) return;
    const otherDiscussionId = String(
      (otherDiscussion.value.result as { discussionId: string })
        .discussionId,
    );

    const priorResult: AgentResearchResultV1 = {
      schemaVersion: 1,
      summary: "Earlier run found explicit review boundaries.",
      findings: [
        {
          id: "f1",
          statement: "The governance note asks for explicit reviews.",
          basis: "source_reported",
          evidenceLinks: [
            {
              ref: "object:object-1@rev-1",
              relation: "supports",
              note: "Bound excerpt in the prior Run.",
            },
          ],
          evidenceSufficiency: "partial",
          limitations: ["Only one board note was observed."],
        },
      ],
      limitations: ["No external source was checked."],
      openQuestions: ["Does the rule apply to archived proposals?"],
    };
    const basePriorRun: AgentRunRecord = {
      id: "22222222-2222-4222-8222-222222222222",
      taskManifest: {
        taskGoal: "Earlier research turn",
        taskConstraints: [],
        initialScope: {
          workspaceId: harness.boot.workspace.id,
          boardId: harness.boot.board.id,
          discussionId,
        },
        capabilityProfile: {
          id: "research_readonly_v3",
          allowedTools: ["search_research_context"],
        },
        resourceScopes: [{ kind: "board", boardId: harness.boot.board.id }],
        toolPolicyVersion: "research-readonly-v3",
      },
      status: "completed",
      currentAttempt: {
        attemptId: "attempt-prior",
        runtime: "pi",
        status: "completed",
        startedAt: 1,
        finishedAt: 2,
      },
      runtimeSessionRefs: ["pi:prior"],
      resultRefs: {
        answerText: "Earlier answer",
        evidenceRefs: ["object:object-1@rev-1"],
        proposalIds: [],
        researchResult: priorResult,
      },
      createdAt: 1,
      updatedAt: 2,
    };
    const startedRun: AgentRunRecord = {
      ...basePriorRun,
      id: "33333333-3333-4333-8333-333333333333",
      status: "running",
      currentAttempt: {
        attemptId: "attempt-followup",
        runtime: "pi",
        status: "running",
        startedAt: 3,
      },
      resultRefs: { evidenceRefs: [], proposalIds: [] },
      createdAt: 3,
      updatedAt: 3,
    };
    let priorRun = basePriorRun;
    let startCalls = 0;
    let capturedManifest: AgentTaskManifest | null = null;
    const preparedRequests: Record<string, unknown>[] = [];
    const app = createAgentRoutes({
      queries: harness.queries,
      contextService: {
        async prepare(request) {
          preparedRequests.push(request as unknown as Record<string, unknown>);
          return {
            requestHash: "e".repeat(64),
            contextHash: "f".repeat(64),
            resolverVersion: "v1",
            context: {} as never,
            snapshot: {} as never,
          };
        },
      },
      agentService: {
        async start(manifest: AgentTaskManifest) {
          startCalls += 1;
          capturedManifest = manifest;
          return {
            run: { ...startedRun, taskManifest: manifest },
            completion: Promise.resolve({
              ...startedRun,
              taskManifest: manifest,
            }),
          };
        },
        async run() {
          throw new Error("unused");
        },
        async cancel() {
          return true;
        },
      } as never,
      runStore: {
        async getRun(id) {
          return id === priorRun.id ? priorRun : null;
        },
        async listToolInvocations() {
          return [];
        },
      },
    });
    const post = (overrides: Record<string, unknown> = {}) =>
      app.request("/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          boardId: harness.boot.board.id,
          discussionId,
          priorRunId: priorRun.id,
          taskGoal: "Recheck the prior finding with new evidence",
          taskConstraints: ["User feedback: challenge the first finding"],
          ...overrides,
        }),
      });

    const accepted = await post();
    expect(accepted.status).toBe(202);
    expect(startCalls).toBe(1);
    expect(preparedRequests[0]).toMatchObject({
      boardId: harness.boot.board.id,
      discussionId,
      prompt: "Recheck the prior finding with new evidence",
      mode: "answer",
    });
    expect(capturedManifest!.priorResearchResults).toEqual([
      {
        runId: priorRun.id,
        schemaVersion: 1,
        resultHash: hashAgentResearchResult(priorResult),
        projection: {
          summary: priorResult.summary,
          findings: [
            {
              id: "f1",
              statement: priorResult.findings[0]!.statement,
              basis: "source_reported",
              evidenceLinks: [
                {
                  ref: "object:object-1@rev-1",
                  relation: "supports",
                },
              ],
              evidenceSufficiency: "partial",
              limitations: ["Only one board note was observed."],
            },
          ],
          limitations: priorResult.limitations,
          openQuestions: priorResult.openQuestions,
        },
      },
    ]);
    expect(capturedManifest!.taskConstraints).toEqual(
      expect.arrayContaining([
        "User feedback: challenge the first finding",
        expect.stringContaining(
          `Follow-up to prior research result Run ${priorRun.id}`,
        ),
      ]),
    );
    expect(JSON.stringify(capturedManifest)).not.toContain(
      "Bound excerpt in the prior Run.",
    );

    const reject = async (
      expectedStatus: number,
      expectedCode: string,
      overrides: Record<string, unknown> = {},
    ) => {
      const response = await post(overrides);
      expect(response.status).toBe(expectedStatus);
      expect(await response.json()).toMatchObject({ code: expectedCode });
    };

    await reject(400, "INVALID_PRIOR_RUN", {
      discussionId: otherDiscussionId,
    });
    await reject(400, "INVALID_PRIOR_RUN", { discussionId: undefined });
    await reject(400, "VALIDATION_FAILED", { priorRunId: "not-a-uuid" });
    priorRun = {
      ...basePriorRun,
      taskManifest: {
        ...priorRun.taskManifest,
        initialScope: {
          ...priorRun.taskManifest.initialScope,
          workspaceId: "99999999-9999-4999-8999-999999999999",
        },
      },
    };
    await reject(400, "INVALID_PRIOR_RUN");
    priorRun = { ...basePriorRun, status: "failed" };
    await reject(400, "INVALID_PRIOR_RUN");
    priorRun = {
      ...basePriorRun,
      resultRefs: {
        evidenceRefs: [],
        proposalIds: [],
      },
    };
    await reject(400, "INVALID_PRIOR_RUN");
    priorRun = {
      ...basePriorRun,
      resultRefs: {
        ...basePriorRun.resultRefs,
        researchResult: {
          ...priorResult,
          schemaVersion: 2,
        } as never,
      },
    };
    await reject(400, "INVALID_PRIOR_RUN");
    priorRun = basePriorRun;
    const missing = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        boardId: harness.boot.board.id,
        discussionId,
        priorRunId: "55555555-5555-4555-8555-555555555555",
        taskGoal: "Missing prior run",
      }),
    });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ code: "NOT_FOUND" });
    expect(startCalls).toBe(1);
  });

  it("cancels an active run and respects terminal run states", async () => {
    const harness = await createHarness();
    const run: AgentRunRecord = {
      id: "run-cancel",
      taskManifest: {
        taskGoal: "Cancel test",
        taskConstraints: [],
        initialScope: {
          workspaceId: harness.boot.workspace.id,
          boardId: harness.boot.board.id,
        },
        capabilityProfile: { id: "test", allowedTools: [] },
        resourceScopes: [],
        toolPolicyVersion: "v1",
      },
      status: "running",
      currentAttempt: {
        attemptId: "attempt-cancel",
        runtime: "pi",
        status: "running",
        startedAt: 1,
      },
      runtimeSessionRefs: [],
      resultRefs: { evidenceRefs: [], proposalIds: [] },
      createdAt: 1,
      updatedAt: 1,
    };
    let cancelCalls = 0;
    let currentStatus: AgentRunRecord["status"] = "running";
    let cancelResult = true;
    const app = createAgentRoutes({
      queries: harness.queries,
      agentService: {
        async start() {
          throw new Error("unused");
        },
        async run() {
          throw new Error("unused");
        },
        async cancel(runId) {
          expect(runId).toBe(run.id);
          cancelCalls += 1;
          return cancelResult;
        },
      } as never,
      runStore: {
        async getRun(id) {
          return id === run.id ? { ...run, status: currentStatus } : null;
        },
        async listToolInvocations() {
          return [];
        },
      },
    });

    const response = await app.request(`/runs/${run.id}/cancel`, {
      method: "POST",
    });
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({
      runId: run.id,
      cancelRequested: true,
    });
    expect(cancelCalls).toBe(1);

    cancelResult = false;
    const inactive = await app.request(`/runs/${run.id}/cancel`, {
      method: "POST",
    });
    expect(inactive.status).toBe(409);
    expect(await inactive.json()).toMatchObject({ code: "RUN_NOT_ACTIVE" });

    currentStatus = "cancelled";
    const terminal = await app.request(`/runs/${run.id}/cancel`, {
      method: "POST",
    });
    expect(terminal.status).toBe(409);
    expect(await terminal.json()).toMatchObject({ code: "RUN_NOT_RUNNING" });
  });

  it("exposes audited session export, invalidate, and delete routes", async () => {
    const harness = await createHarness();
    const sessionDir = mkdtempSync(join(tmpdir(), "weave-agent-route-sessions-"));
    try {
      mkdirSync(sessionDir, { recursive: true });
      const sessionId = "66666666-6666-4666-8666-666666666666";
      const sessionRef = `pi:${sessionId}`;
      const content = '{"type":"session","id":"66666666"}\n';
      writeFileSync(
        join(sessionDir, `2026-01-01T00-00-00-000Z_${sessionId}.jsonl`),
        content,
      );
      const operations = createSqliteAgentSessionOperationStore(harness.db);
      const sessionService = createPiSessionService({
        sessionDir,
        operations,
      });
      const app = createAgentRoutes({
        queries: harness.queries,
        sessionService,
        runStore: {
          async getRun() {
            return null;
          },
          async listToolInvocations() {
            return [];
          },
        },
      });

      const exported = await app.request(
        `/sessions/export?sessionRef=${encodeURIComponent(sessionRef)}`,
      );
      expect(exported.status).toBe(200);
      expect(await exported.json()).toMatchObject({
        sessionRef,
        content,
      });

      const invalidated = await app.request("/sessions/invalidate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionRef }),
      });
      expect(invalidated.status).toBe(200);
      const invalidatedAgain = await app.request("/sessions/invalidate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionRef }),
      });
      expect(invalidatedAgain.status).toBe(409);

      const deleted = await app.request("/sessions/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionRef }),
      });
      expect(deleted.status).toBe(200);
      const afterDelete = await app.request(
        `/sessions/export?sessionRef=${encodeURIComponent(sessionRef)}`,
      );
      expect(afterDelete.status).toBe(404);

      const recorded = await operations.listOperations(sessionRef);
      expect(recorded.map((op) => `${op.operation}:${op.status}`)).toEqual([
        "export:succeeded",
        "invalidate:succeeded",
        "invalidate:failed",
        "delete:succeeded",
        "export:failed",
      ]);
    } finally {
      rmSync(sessionDir, { recursive: true, force: true });
    }
  });

  it("requires explicit read-only approval and resolves local workspace scopes", async () => {
    const harness = await createHarness();
    const rawRoot = mkdtempSync(join(tmpdir(), "weave-agent-local-route-"));
    try {
      const root = realpathSync(rawRoot);
      writeFileSync(join(root, "README.md"), "hello");
      let capturedManifest: AgentTaskManifest | null = null;
      const run: AgentRunRecord = {
        id: "run-local",
        taskManifest: {
          taskGoal: "unused",
          taskConstraints: [],
          initialScope: {
            workspaceId: harness.boot.workspace.id,
            boardId: harness.boot.board.id,
          },
          capabilityProfile: { id: "unused", allowedTools: [] },
          resourceScopes: [],
          toolPolicyVersion: "unused",
        },
        status: "running",
        currentAttempt: {
          attemptId: "attempt-local",
          runtime: "pi",
          status: "running",
          startedAt: 1,
        },
        runtimeSessionRefs: [],
        resultRefs: { evidenceRefs: [], proposalIds: [] },
        createdAt: 1,
        updatedAt: 1,
      };
      const app = createAgentRoutes({
        queries: harness.queries,
        agentService: {
          async start(manifest: AgentTaskManifest) {
            capturedManifest = manifest;
            return {
              run: { ...run, taskManifest: manifest },
              completion: Promise.resolve({ ...run, taskManifest: manifest }),
            };
          },
          async run() {
            throw new Error("unused");
          },
          async cancel() {
            return true;
          },
        } as never,
        runStore: {
          async getRun() {
            return run;
          },
          async listToolInvocations() {
            return [];
          },
        },
      });

      const missingApproval = await app.request("/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          boardId: harness.boot.board.id,
          taskGoal: "Read local code",
          localWorkspaces: [{ id: "local", root }],
        }),
      });
      expect(missingApproval.status).toBe(400);
      expect(await missingApproval.json()).toMatchObject({
        code: "VALIDATION_FAILED",
      });

      const relativeRoot = await app.request("/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          boardId: harness.boot.board.id,
          taskGoal: "Read local code",
          localWorkspaces: [
            {
              id: "local",
              root: "relative/path",
              authorizeReadOnly: true,
            },
          ],
        }),
      });
      expect(relativeRoot.status).toBe(400);
      expect(await relativeRoot.json()).toMatchObject({
        code: "INVALID_LOCAL_WORKSPACE",
      });

      const valid = await app.request("/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          boardId: harness.boot.board.id,
          taskGoal: "Read local code",
          localWorkspaces: [
            {
              id: "local",
              root: rawRoot,
              paths: ["src"],
              authorizeReadOnly: true,
            },
          ],
        }),
      });
      expect(valid.status).toBe(202);
      expect(capturedManifest?.capabilityProfile).toEqual({
        id: "research_local_readonly_v1",
        allowedTools: [
          "search_research_context",
          "read_research_context",
          "submit_research_result",
          "submit_canvas_proposal",
          "list_local_workspace_files",
          "search_local_workspace_files",
          "read_local_workspace_file",
        ],
      });
      expect(capturedManifest?.toolPolicyVersion).toBe("local-readonly-v1");
      expect(capturedManifest?.resourceScopes).toContainEqual({
        kind: "local_workspace",
        id: "local",
        root,
        paths: ["src"],
        approval: {
          kind: "local_workspace_read_only",
          approvedAt: expect.any(Number),
        },
      });
      expect(capturedManifest?.capabilityProfile.allowedTools).toEqual(
        expect.arrayContaining([
          "list_local_workspace_files",
          "search_local_workspace_files",
          "read_local_workspace_file",
        ]),
      );
      expect(
        capturedManifest?.capabilityProfile.allowedTools,
      ).not.toContain("fetch_public_web_page");
      const publicRun = (await valid.json()) as {
        taskManifest: AgentTaskManifest;
      };
      expect(JSON.stringify(publicRun)).not.toContain(root);
      expect(publicRun.taskManifest.resourceScopes).toContainEqual({
        kind: "local_workspace",
        id: "local",
        paths: ["src"],
        approval: {
          kind: "local_workspace_read_only",
          approvedAt: expect.any(Number),
        },
      });

      const mixed = await app.request("/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          boardId: harness.boot.board.id,
          taskGoal: "Mix local and external scopes",
          localWorkspaces: [
            {
              id: "local",
              root: rawRoot,
              paths: ["src"],
              authorizeReadOnly: true,
            },
          ],
          webDomains: ["example.com"],
        }),
      });
      expect(mixed.status).toBe(400);
      expect(await mixed.json()).toMatchObject({
        code: "SCOPE_COMBINATION_DENIED",
      });
    } finally {
      rmSync(rawRoot, { recursive: true, force: true });
    }
  });

  it("promotes a Finding into a Proposal through the agent route", async () => {
    const harness = await createHarness();
    const calls: unknown[] = [];
    let failWith: AgentFindingProposalError | null = null;
    const app = createAgentRoutes({
      queries: harness.queries,
      runStore: {
        async getRun() {
          return null;
        },
        async listToolInvocations() {
          return [];
        },
      },
      promoteFinding: async (input) => {
        calls.push(input);
        if (failWith) throw failWith;
        return {
          proposalId: "55555555-5555-4555-8555-555555555555",
          discussionId: "66666666-6666-4666-8666-666666666666",
          runId: input.runId,
          findingId: input.findingId,
          idempotentReplay: false,
        };
      },
    });
    const response = await app.request("/runs/run-1/findings/f1/promote", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "claim",
        title: "Review boundaries",
        body: "Explicit review boundaries are required.",
      }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      proposalId: "55555555-5555-4555-8555-555555555555",
      runId: "run-1",
      findingId: "f1",
      idempotentReplay: false,
    });
    expect(calls).toEqual([
      {
        runId: "run-1",
        findingId: "f1",
        type: "claim",
        title: "Review boundaries",
        body: "Explicit review boundaries are required.",
      },
    ]);

    const invalid = await app.request("/runs/run-1/findings/f1/promote", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "not-a-card-type",
        title: "Title",
        body: "Body",
      }),
    });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(calls).toHaveLength(1);

    failWith = new AgentFindingProposalError(
      "EVIDENCE_RECORD_MISSING",
      "Evidence record is missing",
      409,
    );
    const conflict = await app.request("/runs/run-1/findings/f1/promote", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "claim",
        title: "Title",
        body: "Body",
      }),
    });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({
      code: "EVIDENCE_RECORD_MISSING",
    });

    const unconfigured = createAgentRoutes({
      queries: harness.queries,
      runStore: {
        async getRun() {
          return null;
        },
        async listToolInvocations() {
          return [];
        },
      },
    });
    const missing = await unconfigured.request(
      "/runs/run-1/findings/f1/promote",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "claim",
          title: "Title",
          body: "Body",
        }),
      },
    );
    expect(missing.status).toBe(503);
  });

  it("reconciles waiting run invocations through the route", async () => {
    const harness = await createHarness();
    const run: AgentRunRecord = {
      id: "run-waiting",
      taskManifest: {
        taskGoal: "Reconcile test",
        taskConstraints: [],
        initialScope: {
          workspaceId: harness.boot.workspace.id,
          boardId: harness.boot.board.id,
        },
        capabilityProfile: { id: "test", allowedTools: [] },
        resourceScopes: [],
        toolPolicyVersion: "v1",
      },
      status: "waiting_for_reconciliation",
      currentAttempt: {
        attemptId: "attempt-1",
        runtime: "pi",
        status: "waiting_for_reconciliation",
        startedAt: 1,
      },
      runtimeSessionRefs: [],
      resultRefs: { evidenceRefs: [], proposalIds: [] },
      failureSummary: "interrupted",
      createdAt: 1,
      updatedAt: 1,
    };
    const invocation: AgentToolInvocationRecord = {
      id: "invocation-1",
      runId: run.id,
      attemptId: run.currentAttempt.attemptId,
      toolId: "write_something",
      toolVersion: "1",
      sideEffect: "environment_write",
      status: "outcome_unknown",
      workspaceId: harness.boot.workspace.id,
      boardId: harness.boot.board.id,
      argumentsHash: "hash",
      startedAt: 2,
      errorCode: "OUTCOME_UNKNOWN",
      errorMessage: "interrupted",
    };
    const reconciledRun: AgentRunRecord = {
      ...run,
      status: "failed",
      currentAttempt: {
        ...run.currentAttempt,
        status: "failed",
        finishedAt: 5,
        failureSummary: "reconciled",
      },
      failureSummary: "reconciled",
      updatedAt: 5,
    };
    const reconciledInvocation: AgentToolInvocationRecord = {
      ...invocation,
      status: "cancelled",
      finishedAt: 5,
      errorCode: "RECONCILED_NOT_EXECUTED",
      errorMessage: "not started",
      reconciliation: {
        outcome: "not_executed",
        resolvedAt: 5,
        resolvedBy: { type: "user" },
        note: "not started",
      },
    };
    const calls: unknown[] = [];
    let failNext = false;
    const app = createAgentRoutes({
      queries: harness.queries,
      runStore: {
        async getRun() {
          return run;
        },
        async listToolInvocations() {
          return [invocation];
        },
      },
      reconcileInvocation: async (input) => {
        calls.push(input);
        if (failNext) {
          throw new AgentReconciliationError(
            "RUN_NOT_WAITING",
            "Agent run is failed",
            409,
          );
        }
        return {
          run: reconciledRun,
          invocation: reconciledInvocation,
          remainingUnresolved: 0,
        };
      },
    });

    const response = await app.request("/runs/run-waiting/reconcile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        invocationId: "invocation-1",
        outcome: "not_executed",
        note: "not started",
      }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      run: { id: "run-waiting", status: "failed" },
      invocation: {
        id: "invocation-1",
        status: "cancelled",
        reconciliation: { outcome: "not_executed" },
      },
      remainingUnresolved: 0,
    });
    expect(calls).toEqual([
      {
        runId: "run-waiting",
        invocationId: "invocation-1",
        outcome: "not_executed",
        note: "not started",
      },
    ]);

    const invalid = await app.request("/runs/run-waiting/reconcile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        invocationId: "invocation-1",
        outcome: "unknown",
      }),
    });
    expect(invalid.status).toBe(400);

    failNext = true;
    const conflict = await app.request("/runs/run-waiting/reconcile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        invocationId: "invocation-1",
        outcome: "succeeded",
      }),
    });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({
      code: "RUN_NOT_WAITING",
    });
  });

  it("shares a completed answer through the discussion endpoint", async () => {
    const harness = await createHarness();
    const discussion = await harness.bus.execute(
      envelope({
        type: "create_discussion",
        boardId: harness.boot.board.id,
        title: "Share answer",
      }),
    );
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );
    const calls: Array<{ runId: string; discussionId?: string }> = [];
    const app = createAgentRoutes({
      queries: harness.queries,
      runStore: {
        async getRun() {
          return null;
        },
        async listToolInvocations() {
          return [];
        },
      },
      shareAnswer: async (input) => {
        calls.push(input);
        return {
          messageId: "message-1",
          discussionId: input.discussionId ?? discussionId,
          reused: false,
        };
      },
    });

    const response = await app.request("/runs/run-share/share-to-discussion", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ discussionId }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      messageId: "message-1",
      discussionId,
      reused: false,
    });
    expect(calls).toEqual([{ runId: "run-share", discussionId }]);

    const invalid = await app.request(
      "/runs/run-share/share-to-discussion",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ discussionId: "not-a-uuid" }),
      },
    );
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      code: "VALIDATION_FAILED",
    });
  });
});
