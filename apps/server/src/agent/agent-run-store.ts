import type {
  AgentRunRecord,
  AgentRunStore,
  AgentToolInvocationRecord,
} from "./contracts.js";

/**
 * In-memory store used by focused vertical-slice tests. Production paths use
 * the SQLite-backed store so Run Audit survives process restarts.
 */
export function createInMemoryAgentRunStore(): AgentRunStore {
  const runs = new Map<string, AgentRunRecord>();
  const invocations = new Map<string, AgentToolInvocationRecord>();

  return {
    saveRun(run) {
      runs.set(run.id, structuredClone(run));
    },
    getRun(runId) {
      const run = runs.get(runId);
      return run ? structuredClone(run) : null;
    },
    listRunningRuns() {
      return [...runs.values()]
        .filter((run) => run.status === "running")
        .map((run) => structuredClone(run));
    },
    recordToolInvocation(record) {
      // Invocation intent is written before execution and finalized with the
      // same id, so the store upserts by invocation id.
      invocations.set(record.id, structuredClone(record));
    },
    listToolInvocations(runId) {
      return [...invocations.values()]
        .filter((record) => record.runId === runId)
        .sort((left, right) => left.startedAt - right.startedAt)
        .map((record) => structuredClone(record));
    },
  };
}
