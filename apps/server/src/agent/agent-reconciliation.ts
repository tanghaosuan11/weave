import type {
  AgentReconciliationOutcome,
  AgentRunRecord,
  AgentRunStore,
  AgentToolInvocationRecord,
  AgentToolReconciliation,
} from "./contracts.js";
import {
  buildEvidenceRecords,
  stripToolResultSourceExcerpts,
} from "./agent-service.js";

export type AgentReconciliationErrorCode =
  | "NOT_FOUND"
  | "RUN_NOT_WAITING"
  | "INVOCATION_NOT_FOUND"
  | "INVOCATION_NOT_UNRESOLVED"
  | "RECONCILIATION_CONFLICT";

export class AgentReconciliationError extends Error {
  readonly code: AgentReconciliationErrorCode;
  readonly status: 404 | 409;

  constructor(
    code: AgentReconciliationErrorCode,
    message: string,
    status: 404 | 409,
  ) {
    super(message);
    this.name = "AgentReconciliationError";
    this.code = code;
    this.status = status;
  }
}

export interface ReconcileAgentInvocationInput {
  runId: string;
  invocationId: string;
  outcome: AgentReconciliationOutcome;
  note?: string;
  externalRef?: string;
  runStore: Pick<
    AgentRunStore,
    "getRun" | "saveRun" | "listToolInvocations" | "recordToolInvocation"
  >;
  now?: () => number;
}

export interface ReconcileAgentInvocationResult {
  run: AgentRunRecord;
  invocation: AgentToolInvocationRecord;
  remainingUnresolved: number;
}

function isUnresolved(invocation: AgentToolInvocationRecord): boolean {
  return (
    invocation.status === "executing" ||
    invocation.status === "outcome_unknown"
  );
}

function reconciledInvocation(
  invocation: AgentToolInvocationRecord,
  input: ReconcileAgentInvocationInput,
  timestamp: number,
): AgentToolInvocationRecord {
  const {
    errorCode: _previousErrorCode,
    errorMessage: _previousErrorMessage,
    ...base
  } = invocation;
  const note = input.note?.trim();
  const externalRef = input.externalRef?.trim();
  const reconciliation: AgentToolReconciliation = {
    outcome: input.outcome,
    resolvedAt: timestamp,
    resolvedBy: { type: "user" },
    ...(note ? { note } : {}),
    ...(externalRef ? { externalRef } : {}),
  };
  if (input.outcome === "succeeded") {
    return {
      ...base,
      status: "succeeded",
      finishedAt: timestamp,
      reconciliation,
    };
  }
  if (input.outcome === "failed") {
    return {
      ...base,
      status: "failed",
      finishedAt: timestamp,
      errorCode: "RECONCILED_FAILED",
      errorMessage:
        note || "Reconciled as failed after interruption",
      reconciliation,
    };
  }
  return {
    ...base,
    status: "cancelled",
    finishedAt: timestamp,
    errorCode: "RECONCILED_NOT_EXECUTED",
    errorMessage:
      note || "Reconciled as not executed after interruption",
    reconciliation,
  };
}

function finalizeReconciledRun(
  run: AgentRunRecord,
  invocations: AgentToolInvocationRecord[],
  timestamp: number,
): AgentRunRecord {
  const evidenceRefs = new Set(run.resultRefs.evidenceRefs);
  const proposalIds = new Set(run.resultRefs.proposalIds);
  for (const invocation of invocations) {
    if (invocation.status !== "succeeded") continue;
    for (const ref of invocation.resultSummary?.evidenceRefs ?? []) {
      evidenceRefs.add(ref);
    }
    for (const proposalId of invocation.resultSummary?.proposalIds ?? []) {
      proposalIds.add(proposalId);
    }
  }
  const citedEvidence = [...evidenceRefs];
  const evidenceRecords = buildEvidenceRecords(
    invocations,
    citedEvidence,
    run.resultRefs.evidenceRecords ?? [],
  );
  const succeeded = invocations.filter(
    (item) => item.status === "succeeded",
  ).length;
  const failed = invocations.filter((item) => item.status === "failed").length;
  const cancelled = invocations.filter(
    (item) => item.status === "cancelled",
  ).length;
  const failureSummary = `Run interrupted; reconciled after restart (${succeeded} succeeded, ${failed} failed, ${cancelled} not executed)`;
  return {
    ...run,
    status: "failed",
    currentAttempt: {
      ...run.currentAttempt,
      status: "failed",
      finishedAt: timestamp,
      failureSummary,
    },
    resultRefs: {
      ...run.resultRefs,
      evidenceRefs: citedEvidence,
      evidenceRecords,
      proposalIds: [...proposalIds],
    },
    failureSummary,
    updatedAt: timestamp,
  };
}

/**
 * Record an explicit human reconciliation outcome for an interrupted
 * invocation. Never retries side effects; partial reconciliation keeps the
 * Run waiting until every unresolved invocation has an outcome.
 */
export async function reconcileAgentInvocation(
  input: ReconcileAgentInvocationInput,
): Promise<ReconcileAgentInvocationResult> {
  const now = input.now ?? Date.now;
  const run = await input.runStore.getRun(input.runId);
  if (!run) {
    throw new AgentReconciliationError(
      "NOT_FOUND",
      "Agent run not found",
      404,
    );
  }
  if (run.status !== "waiting_for_reconciliation") {
    throw new AgentReconciliationError(
      "RUN_NOT_WAITING",
      `Agent run is ${run.status}; reconciliation is only available while waiting`,
      409,
    );
  }
  const invocations = await input.runStore.listToolInvocations(run.id);
  const invocation = invocations.find(
    (item) => item.id === input.invocationId,
  );
  if (!invocation) {
    throw new AgentReconciliationError(
      "INVOCATION_NOT_FOUND",
      "Tool invocation not found in this Run",
      404,
    );
  }

  let updatedInvocation: AgentToolInvocationRecord;
  const timestamp = now();
  if (invocation.reconciliation) {
    if (invocation.reconciliation.outcome !== input.outcome) {
      throw new AgentReconciliationError(
        "RECONCILIATION_CONFLICT",
        `Invocation was already reconciled as ${invocation.reconciliation.outcome}`,
        409,
      );
    }
    updatedInvocation = invocation;
  } else {
    if (!isUnresolved(invocation)) {
      throw new AgentReconciliationError(
        "INVOCATION_NOT_UNRESOLVED",
        `Invocation is ${invocation.status} and does not need reconciliation`,
        409,
      );
    }
    updatedInvocation = reconciledInvocation(invocation, input, timestamp);
    await input.runStore.recordToolInvocation(updatedInvocation);
  }

  const finalInvocations = invocations.map((item) =>
    item.id === updatedInvocation.id ? updatedInvocation : item,
  );
  const remainingUnresolved = finalInvocations.filter(isUnresolved).length;
  let nextRun: AgentRunRecord;
  let cleanedInvocations = finalInvocations;
  if (remainingUnresolved === 0) {
    const finalized = finalizeReconciledRun(run, finalInvocations, timestamp);
    nextRun = finalized;
    cleanedInvocations = await stripToolResultSourceExcerpts(
      input.runStore,
      finalInvocations,
    );
  } else {
    nextRun = { ...run, updatedAt: timestamp };
  }
  await input.runStore.saveRun(nextRun);

  return {
    run: nextRun,
    invocation:
      cleanedInvocations.find((item) => item.id === updatedInvocation.id) ??
      updatedInvocation,
    remainingUnresolved,
  };
}
