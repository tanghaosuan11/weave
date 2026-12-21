import type {
  AgentRunRecord,
  AgentRunStore,
  AgentToolInvocationRecord,
} from "./contracts.js";

/**
 * Phase 1 store used by FakeRuntime vertical-slice tests. The same interface
 * can later be backed by SQLite without changing Agent Application code.
 */
export function createInMemoryAgentRunStore(): AgentRunStore {
  const runs = new Map<string, AgentRunRecord>();
  const invocations = new Map<string, AgentToolInvocationRecord[]>();

  return {
    saveRun(run) {
      runs.set(run.id, structuredClone(run));
    },
    getRun(runId) {
      const run = runs.get(runId);
      return run ? structuredClone(run) : null;
    },
    recordToolInvocation(record) {
      const list = invocations.get(record.runId) ?? [];
      list.push(structuredClone(record));
      invocations.set(record.runId, list);
    },
    listToolInvocations(runId) {
      return structuredClone(invocations.get(runId) ?? []);
    },
  };
}
