import { describe, expect, it } from "vitest";
import { openDatabase } from "../infrastructure/db/client.js";
import { createInMemoryAgentRunStore } from "./agent-run-store.js";
import { recoverInterruptedAgentRuns } from "./agent-recovery.js";
import type { AgentRunRecord, AgentTaskManifest } from "./contracts.js";
import { createSqliteAgentRunStore } from "./agent-run-store-sqlite.js";
import { reconcileAgentInvocation } from "./agent-reconciliation.js";

function manifest(): AgentTaskManifest {
  return {
    taskGoal: "Reconciliation test",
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
  createdAt?: number;
}): AgentRunRecord {
  const createdAt = input.createdAt ?? 1;
  return {
    id: input.id,
    taskManifest: manifest(),
    status: input.status,
    currentAttempt: {
      attemptId: `attempt-${input.id}`,
      runtime: "fake",
      status: input.status,
      startedAt: createdAt,
    },
    runtimeSessionRefs: [],
    resultRefs: { evidenceRefs: [], proposalIds: [] },
    createdAt,
    updatedAt: createdAt,
  };
}

describe("agent reconciliation", () => {
  it("reconciles interrupted invocations incrementally and finalizes the run", async () => {
    const { db, readDb } = openDatabase(":memory:");
    const store = createSqliteAgentRunStore(db, { readDb });
    const run = runRecord({
      id: "run-reconcile",
      status: "running",
    });
    await store.saveRun(run);
    await store.recordToolInvocation({
      id: "invocation-1",
      runId: run.id,
      attemptId: run.currentAttempt.attemptId,
      toolId: "submit_canvas_proposal",
      toolVersion: "1",
      sideEffect: "propose",
      status: "executing",
      workspaceId: "ws-1",
      boardId: "board-1",
      argumentsHash: "hash-1",
      startedAt: 2,
      intent: {
        toolPolicyVersion: "v1",
        recordedAt: 2,
        idempotencyKey: "proposal:p1",
        target: "proposal:p1",
        resourceRefs: ["board:board-1", "discussion:d1"],
      },
    });
    await store.recordToolInvocation({
      id: "invocation-2",
      runId: run.id,
      attemptId: run.currentAttempt.attemptId,
      toolId: "write_something",
      toolVersion: "1",
      sideEffect: "environment_write",
      status: "executing",
      workspaceId: "ws-1",
      boardId: "board-1",
      argumentsHash: "hash-2",
      startedAt: 3,
      intent: {
        toolPolicyVersion: "v1",
        recordedAt: 3,
        idempotencyKey: "write:1",
        target: "file:1",
      },
    });

    const recovered = await recoverInterruptedAgentRuns(store, () => 100);
    expect(recovered.waitingForReconciliation).toBe(1);
    expect((await store.getRun(run.id))?.status).toBe(
      "waiting_for_reconciliation",
    );

    const first = await reconcileAgentInvocation({
      runId: run.id,
      invocationId: "invocation-1",
      outcome: "succeeded",
      note: "Proposal exists with deterministic id",
      externalRef: "proposal:p1",
      runStore: store,
      now: () => 200,
    });
    expect(first.remainingUnresolved).toBe(1);
    expect(first.run).toMatchObject({
      status: "waiting_for_reconciliation",
      updatedAt: 200,
    });
    expect(first.invocation).toMatchObject({
      status: "succeeded",
      finishedAt: 200,
      reconciliation: {
        outcome: "succeeded",
        resolvedAt: 200,
        resolvedBy: { type: "user" },
        note: "Proposal exists with deterministic id",
        externalRef: "proposal:p1",
      },
    });
    expect(first.invocation.errorCode).toBeUndefined();
    expect(first.invocation.errorMessage).toBeUndefined();
    expect(first.invocation.intent?.idempotencyKey).toBe("proposal:p1");

    const replay = await reconcileAgentInvocation({
      runId: run.id,
      invocationId: "invocation-1",
      outcome: "succeeded",
      runStore: store,
      now: () => 250,
    });
    expect(replay.remainingUnresolved).toBe(1);
    expect(replay.invocation.reconciliation?.resolvedAt).toBe(200);
    expect(replay.run.status).toBe("waiting_for_reconciliation");

    await expect(
      reconcileAgentInvocation({
        runId: run.id,
        invocationId: "invocation-1",
        outcome: "failed",
        runStore: store,
        now: () => 260,
      }),
    ).rejects.toMatchObject({ code: "RECONCILIATION_CONFLICT", status: 409 });

    const finalized = await reconcileAgentInvocation({
      runId: run.id,
      invocationId: "invocation-2",
      outcome: "failed",
      note: "Confirmed no file was written",
      runStore: store,
      now: () => 300,
    });
    expect(finalized.remainingUnresolved).toBe(0);
    expect(finalized.invocation).toMatchObject({
      status: "failed",
      finishedAt: 300,
      errorCode: "RECONCILED_FAILED",
      errorMessage: "Confirmed no file was written",
      reconciliation: {
        outcome: "failed",
        resolvedAt: 300,
        resolvedBy: { type: "user" },
        note: "Confirmed no file was written",
      },
    });
    expect(finalized.run).toMatchObject({
      status: "failed",
      failureSummary: expect.stringContaining(
        "reconciled after restart (1 succeeded, 1 failed, 0 not executed)",
      ),
      currentAttempt: {
        status: "failed",
        finishedAt: 300,
      },
      updatedAt: 300,
    });

    const reloaded = createSqliteAgentRunStore(db, { readDb });
    expect(await reloaded.getRun(run.id)).toEqual(finalized.run);
    expect(await reloaded.listToolInvocations(run.id)).toEqual([
      expect.objectContaining({
        id: "invocation-1",
        status: "succeeded",
      }),
      expect.objectContaining({
        id: "invocation-2",
        status: "failed",
      }),
    ]);
  });

  it("records not-executed cancellation and preserves successful result refs", async () => {
    const runStore = createInMemoryAgentRunStore();
    const run = runRecord({ id: "run-cancel-reconcile", status: "waiting_for_reconciliation" });
    await runStore.saveRun(run);
    await runStore.recordToolInvocation({
      id: "invocation-ok",
      runId: run.id,
      attemptId: run.currentAttempt.attemptId,
      toolId: "submit_canvas_proposal",
      toolVersion: "1",
      sideEffect: "propose",
      status: "succeeded",
      workspaceId: "ws-1",
      boardId: "board-1",
      argumentsHash: "hash-ok",
      startedAt: 1,
      finishedAt: 2,
      resultSummary: {
        sourceType: "external",
        sourceRefs: ["github:acme/demo@abc:README.md#sha256:123"],
        revision: "abc",
        observedAt: 2,
        truncated: false,
        trust: {
          authority: "external_unverified",
          verification: "unverified",
          derivation: "observation",
        },
        evidenceRefs: ["github:acme/demo@abc:README.md#sha256:123"],
        proposalIds: ["proposal-1"],
      },
    });
    await runStore.recordToolInvocation({
      id: "invocation-unknown",
      runId: run.id,
      attemptId: run.currentAttempt.attemptId,
      toolId: "write_something",
      toolVersion: "1",
      sideEffect: "environment_write",
      status: "outcome_unknown",
      workspaceId: "ws-1",
      boardId: "board-1",
      argumentsHash: "hash-unknown",
      startedAt: 4,
      errorCode: "OUTCOME_UNKNOWN",
      errorMessage: "Interrupted before result",
      intent: {
        toolPolicyVersion: "v1",
        recordedAt: 4,
        idempotencyKey: "write:2",
      },
    });

    const result = await reconcileAgentInvocation({
      runId: run.id,
      invocationId: "invocation-unknown",
      outcome: "not_executed",
      runStore,
      now: () => 500,
    });
    expect(result.remainingUnresolved).toBe(0);
    expect(result.invocation).toMatchObject({
      status: "cancelled",
      errorCode: "RECONCILED_NOT_EXECUTED",
      errorMessage: "Reconciled as not executed after interruption",
      reconciliation: {
        outcome: "not_executed",
        resolvedAt: 500,
      },
    });
    expect(result.run).toMatchObject({
      status: "failed",
      resultRefs: {
        evidenceRefs: ["github:acme/demo@abc:README.md#sha256:123"],
        proposalIds: ["proposal-1"],
      },
      failureSummary: expect.stringContaining(
        "reconciled after restart (1 succeeded, 0 failed, 1 not executed)",
      ),
    });
    expect(result.run.resultRefs.evidenceRecords).toEqual([
      expect.objectContaining({
        ref: "github:acme/demo@abc:README.md#sha256:123",
        sourceType: "external",
        revision: "abc",
        invocationId: "invocation-ok",
      }),
    ]);
    const stored = await runStore.getRun(run.id);
    expect(stored?.resultRefs.proposalIds).toEqual(["proposal-1"]);
  });

  it("rejects invalid reconciliation states and targets", async () => {
    const runStore = createInMemoryAgentRunStore();
    const waiting = runRecord({
      id: "run-errors",
      status: "waiting_for_reconciliation",
    });
    await runStore.saveRun(waiting);
    await runStore.recordToolInvocation({
      id: "invocation-succeeded",
      runId: waiting.id,
      attemptId: waiting.currentAttempt.attemptId,
      toolId: "submit_canvas_proposal",
      toolVersion: "1",
      sideEffect: "propose",
      status: "succeeded",
      workspaceId: "ws-1",
      boardId: "board-1",
      argumentsHash: "hash",
      startedAt: 1,
      finishedAt: 2,
    });

    await expect(
      reconcileAgentInvocation({
        runId: "missing-run",
        invocationId: "invocation-succeeded",
        outcome: "succeeded",
        runStore,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
    await expect(
      reconcileAgentInvocation({
        runId: waiting.id,
        invocationId: "missing-invocation",
        outcome: "succeeded",
        runStore,
      }),
    ).rejects.toMatchObject({ code: "INVOCATION_NOT_FOUND", status: 404 });
    await expect(
      reconcileAgentInvocation({
        runId: waiting.id,
        invocationId: "invocation-succeeded",
        outcome: "succeeded",
        runStore,
      }),
    ).rejects.toMatchObject({
      code: "INVOCATION_NOT_UNRESOLVED",
      status: 409,
    });

    const completed = runRecord({
      id: "run-completed",
      status: "completed",
    });
    await runStore.saveRun(completed);
    await expect(
      reconcileAgentInvocation({
        runId: completed.id,
        invocationId: "invocation-succeeded",
        outcome: "succeeded",
        runStore,
      }),
    ).rejects.toMatchObject({ code: "RUN_NOT_WAITING", status: 409 });
  });
});
