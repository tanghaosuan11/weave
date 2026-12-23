import { describe, expect, it } from "vitest";
import { z } from "zod";
import { openDatabase } from "../infrastructure/db/client.js";
import { createWriteCoordinator } from "../infrastructure/db/write-coordinator.js";
import { createAgentService } from "./agent-service.js";
import { createInMemoryAgentRunStore } from "./agent-run-store.js";
import { createSqliteAgentRunStore } from "./agent-run-store-sqlite.js";
import { recoverInterruptedAgentRuns } from "./agent-recovery.js";
import { createFakeRuntime } from "./fake-runtime.js";
import type { AgentToolDefinition } from "./contracts.js";
import { createToolGateway } from "./tool-gateway.js";
import type {
  AgentRunRecord,
  AgentRuntimePort,
  AgentTaskManifest,
} from "./contracts.js";

function manifest(): AgentTaskManifest {
  return {
    taskGoal: "Control plane test",
    taskConstraints: [],
    initialScope: { workspaceId: "ws-1", boardId: "board-1" },
    capabilityProfile: { id: "test", allowedTools: [] },
    resourceScopes: [],
    toolPolicyVersion: "v1",
    runtimeRequirements: { runtime: "blocking" },
  };
}

function runRecord(input: {
  id: string;
  status: AgentRunRecord["status"];
  createdAt: number;
}): AgentRunRecord {
  return {
    id: input.id,
    taskManifest: manifest(),
    status: input.status,
    currentAttempt: {
      attemptId: `attempt-${input.id}`,
      runtime: "fake",
      status: input.status,
      startedAt: input.createdAt,
    },
    runtimeSessionRefs: [],
    resultRefs: { evidenceRefs: [], proposalIds: [] },
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
  };
}

describe("agent control plane", () => {
  it("starts a run asynchronously and cancels an active run", async () => {
    const store = createInMemoryAgentRunStore();
    let cancelCalls = 0;
    let disposeCalls = 0;
    const runtime: AgentRuntimePort = {
      async start(_request, options) {
        return {
          runtimeSessionRef: "blocking:session",
          events: (async function* () {
            yield { type: "text_delta", text: "working" };
            await new Promise<void>((resolve) => {
              if (options?.signal?.aborted) resolve();
              else {
                options?.signal?.addEventListener("abort", () => resolve(), {
                  once: true,
                });
              }
            });
            yield { type: "cancelled" };
          })(),
          async cancel() {
            cancelCalls += 1;
          },
          async dispose() {
            disposeCalls += 1;
          },
        };
      },
    };
    const service = createAgentService({ runtime, runStore: store });
    const started = await service.start(manifest());
    expect(started.run.status).toBe("running");
    expect((await store.getRun(started.run.id))?.status).toBe("running");

    expect(await service.cancel(started.run.id)).toBe(true);
    const finished = await started.completion;
    expect(finished.status).toBe("cancelled");
    expect(finished.currentAttempt.status).toBe("cancelled");
    expect(await store.getRun(finished.id)).toEqual(finished);
    expect(cancelCalls).toBeGreaterThanOrEqual(1);
    expect(disposeCalls).toBe(1);
    expect(await service.cancel(started.run.id)).toBe(false);
  });

  it("recovers interrupted runs and marks executing invocations outcome_unknown", async () => {
    const { db, sqlite, readDb } = openDatabase(":memory:");
    const coordinator = createWriteCoordinator(sqlite);
    const store = createSqliteAgentRunStore(db, {
      readDb,
      coordinator,
    });
    const now = 1_000;
    await store.saveRun(
      runRecord({ id: "run-with-invocation", status: "running", createdAt: 1 }),
    );
    await store.recordToolInvocation({
      id: "invocation-1",
      runId: "run-with-invocation",
      attemptId: "attempt-run-with-invocation",
      toolId: "submit_canvas_proposal",
      toolVersion: "1",
      sideEffect: "propose",
      status: "executing",
      workspaceId: "ws-1",
      boardId: "board-1",
      argumentsHash: "hash",
      startedAt: 2,
    });
    await store.saveRun(
      runRecord({ id: "run-without-invocation", status: "running", createdAt: 2 }),
    );
    await store.saveRun(
      runRecord({ id: "run-completed", status: "completed", createdAt: 3 }),
    );

    const result = await recoverInterruptedAgentRuns(store, () => now);
    expect(result).toEqual({
      recoveredRuns: 2,
      waitingForReconciliation: 1,
      unresolvedInvocations: 1,
    });

    const blocked = await store.getRun("run-with-invocation");
    expect(blocked).toMatchObject({
      status: "waiting_for_reconciliation",
      failureSummary: expect.stringMatching(/reconciliation/),
      currentAttempt: {
        status: "waiting_for_reconciliation",
        finishedAt: now,
      },
      updatedAt: now,
    });
    const invocation = await store.listToolInvocations("run-with-invocation");
    expect(invocation[0]).toMatchObject({
      status: "outcome_unknown",
      errorCode: "OUTCOME_UNKNOWN",
    });

    const failed = await store.getRun("run-without-invocation");
    expect(failed).toMatchObject({
      status: "failed",
      failureSummary: "Server restarted while Run was active",
      currentAttempt: { status: "failed", finishedAt: now },
    });
    expect((await store.getRun("run-completed"))?.status).toBe("completed");

    const secondPass = await recoverInterruptedAgentRuns(store, () => now + 1);
    expect(secondPass).toEqual({
      recoveredRuns: 0,
      waitingForReconciliation: 0,
      unresolvedInvocations: 0,
    });
  });

  it("closes interrupted read-only invocations as cancelled without reconciliation", async () => {
    const store = createInMemoryAgentRunStore();
    await store.saveRun(
      runRecord({ id: "run-read-recovery", status: "running", createdAt: 1 }),
    );
    await store.recordToolInvocation({
      id: "read-invocation",
      runId: "run-read-recovery",
      attemptId: "attempt-run-read-recovery",
      toolId: "read_local_workspace_file",
      toolVersion: "1",
      sideEffect: "read",
      status: "executing",
      workspaceId: "ws-1",
      boardId: "board-1",
      argumentsHash: "hash-read",
      startedAt: 2,
    });

    const result = await recoverInterruptedAgentRuns(store, () => 500);
    expect(result).toEqual({
      recoveredRuns: 1,
      waitingForReconciliation: 0,
      unresolvedInvocations: 0,
    });
    expect((await store.getRun("run-read-recovery"))?.status).toBe("failed");
    expect(
      (await store.listToolInvocations("run-read-recovery"))[0],
    ).toMatchObject({
      status: "cancelled",
      finishedAt: 500,
      errorCode: "RECOVERED_READ_INTERRUPTED",
    });
  });

  it("closes interrupted run_artifact invocations as cancelled without reconciliation", async () => {
    const store = createInMemoryAgentRunStore();
    const running = runRecord({
      id: "run-artifact-recovery",
      status: "running",
      createdAt: 1,
    });
    await store.saveRun({
      ...running,
      resultRefs: {
        ...running.resultRefs,
        researchResult: {
          schemaVersion: 1,
          summary: "Recovered partial result must not survive",
          findings: [],
          limitations: [],
          openQuestions: [],
        },
      },
    });
    await store.recordToolInvocation({
      id: "artifact-invocation",
      runId: "run-artifact-recovery",
      attemptId: "attempt-run-artifact-recovery",
      toolId: "submit_research_result",
      toolVersion: "1",
      sideEffect: "run_artifact",
      status: "executing",
      workspaceId: "ws-1",
      boardId: "board-1",
      argumentsHash: "hash-artifact",
      startedAt: 2,
    });
    await store.recordToolInvocation({
      id: "artifact-succeeded",
      runId: "run-artifact-recovery",
      attemptId: "attempt-run-artifact-recovery",
      toolId: "submit_research_result",
      toolVersion: "1",
      sideEffect: "run_artifact",
      status: "succeeded",
      workspaceId: "ws-1",
      boardId: "board-1",
      argumentsHash: "hash-artifact-2",
      startedAt: 3,
      finishedAt: 4,
      resultSummary: {
        sourceRefs: [],
        truncated: false,
        trust: {
          authority: "model_inference",
          verification: "unverified",
          derivation: "analysis",
        },
        researchResult: {
          schemaVersion: 1,
          summary: "Recovered partial result must not survive",
          findings: [],
          limitations: [],
          openQuestions: [],
        },
      },
    });

    const result = await recoverInterruptedAgentRuns(store, () => 700);
    expect(result).toEqual({
      recoveredRuns: 1,
      waitingForReconciliation: 0,
      unresolvedInvocations: 0,
    });
    const recoveredRun = await store.getRun("run-artifact-recovery");
    expect(recoveredRun?.status).toBe("failed");
    expect(recoveredRun?.resultRefs.researchResult).toBeUndefined();
    expect(JSON.stringify(recoveredRun)).not.toContain(
      "Recovered partial result must not survive",
    );
    const invocations = await store.listToolInvocations(
      "run-artifact-recovery",
    );
    expect(invocations[0]).toMatchObject({
      status: "cancelled",
      finishedAt: 700,
      errorCode: "RECOVERED_ARTIFACT_INTERRUPTED",
      errorMessage: expect.stringContaining("no external side effect"),
    });
    expect(invocations[1]?.resultSummary).not.toHaveProperty(
      "researchResult",
    );
    expect(JSON.stringify(invocations)).not.toContain(
      "Recovered partial result must not survive",
    );
  });

  it("moves a completed run to waiting_for_reconciliation when a non-read invocation has unknown outcome", async () => {
    const store = createInMemoryAgentRunStore();
    const abortingWrite: AgentToolDefinition<Record<string, never>> = {
      id: "write_tool",
      version: "1",
      description: "Aborted non-read execution",
      sideEffect: "propose",
      inputSchema: z.strictObject({}),
      describeIntent() {
        return { idempotencyKey: "write:1", target: "file:1" };
      },
      async execute() {
        throw Object.assign(new Error("aborted"), { name: "AbortError" });
      },
    };
    const gateway = createToolGateway({
      definitions: [abortingWrite],
      store,
    });
    const runtime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        await ctx.callTool("write_tool", {}).catch(() => undefined);
        yield { type: "text_delta", text: "continued despite unknown write" };
        yield { type: "completed" };
      },
    });
    const service = createAgentService({ runtime, runStore: store });
    const run = await service.run({
      ...manifest(),
      capabilityProfile: { id: "test", allowedTools: ["write_tool"] },
      toolPolicyVersion: "v1",
    });
    expect(run.status).toBe("waiting_for_reconciliation");
    expect(run.currentAttempt.status).toBe("waiting_for_reconciliation");
    expect(run.failureSummary).toMatch(/reconciliation required/i);
    const invoke = (await store.listToolInvocations(run.id))[0];
    expect(invoke).toMatchObject({
      toolId: "write_tool",
      status: "outcome_unknown",
      errorCode: "ABORTED_OUTCOME_UNKNOWN",
      intent: {
        idempotencyKey: "write:1",
        target: "file:1",
      },
    });
  });
});
