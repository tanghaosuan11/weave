const AGENT_RUN_REQUEST_PREFIX = "agent-run:";

/** Extract the Run id from a Discussion assistant message's deterministic request id. */
export function agentRunIdFromRequestId(
  requestId: string | undefined,
): string | null {
  if (!requestId?.startsWith(AGENT_RUN_REQUEST_PREFIX)) return null;
  const runId = requestId.slice(AGENT_RUN_REQUEST_PREFIX.length).trim();
  if (!runId || runId.length > 128 || !/^[A-Za-z0-9_-]+$/.test(runId)) {
    return null;
  }
  return runId;
}

/** Find the Run referenced by the latest agent result message in a discussion. */
export function latestAgentResultRunId(
  messages: ReadonlyArray<{
    role: string;
    requestId?: string;
  }>,
): string | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (message.role !== "assistant") continue;
    const runId = agentRunIdFromRequestId(message.requestId);
    if (runId) return runId;
  }
  return null;
}
