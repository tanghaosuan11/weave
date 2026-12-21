import type {
  AgentRunRecord,
  AgentRunStore,
  AgentToolInvocationRecord,
} from "./contracts.js";

export interface AgentRecoveryResult {
  recoveredRuns: number;
  waitingForReconciliation: number;
  unresolvedInvocations: number;
}

/**
 * Called once at server startup, after any previous process ended abruptly.
 * Runs left in "running" state cannot continue in this process. If they have
 * unresolved non-read invocations, mark outcome_unknown and require explicit
 * reconciliation instead of pretending the run was cancelled or failed cleanly.
 */
export async function recoverInterruptedAgentRuns(
  store: AgentRunStore,
  now: () => number = Date.now,
): Promise<AgentRecoveryResult> {
  const runningRuns = await store.listRunningRuns();
  let waitingForReconciliation = 0;
  let unresolvedInvocations = 0;
  const recoveredAt = now();

  for (const run of runningRuns) {
    const invocations = await store.listToolInvocations(run.id);
    const unresolved = invocations.filter(
      (invocation) =>
        invocation.status === "executing" ||
        invocation.status === "outcome_unknown",
    );
    for (const invocation of unresolved) {
      if (invocation.status === "executing") {
        const updated: AgentToolInvocationRecord = {
          ...invocation,
          status: "outcome_unknown",
          errorCode: "OUTCOME_UNKNOWN",
          errorMessage:
            "Server restarted while tool invocation was executing; reconcile before retry",
        };
        await store.recordToolInvocation(updated);
      }
      unresolvedInvocations += 1;
    }
    const needsReconciliation = unresolved.length > 0;
    if (needsReconciliation) waitingForReconciliation += 1;
    const summary = needsReconciliation
      ? "Run interrupted with unresolved tool invocations; reconciliation required before resume"
      : "Server restarted while Run was active";
    const updatedRun: AgentRunRecord = {
      ...run,
      status: needsReconciliation ? "waiting_for_reconciliation" : "failed",
      currentAttempt: {
        ...run.currentAttempt,
        status: needsReconciliation ? "waiting_for_reconciliation" : "failed",
        finishedAt: recoveredAt,
        failureSummary: summary,
      },
      failureSummary: summary,
      updatedAt: recoveredAt,
    };
    await store.saveRun(updatedRun);
  }

  return {
    recoveredRuns: runningRuns.length,
    waitingForReconciliation,
    unresolvedInvocations,
  };
}
