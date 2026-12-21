import type {
  AgentRunRecordDto,
  AgentToolInvocationDto,
  ExportAgentSessionResponse,
  ReconcileAgentInvocationInput,
  ReconcileAgentInvocationResponse,
  ShareAgentAnswerResponse,
  StartAgentRunInput,
} from "./agent-types";

async function agentRequest<T>(
  input: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(input, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const data = (await response.json()) as T & {
    code?: string;
    message?: string;
  };
  if (!response.ok) {
    throw Object.assign(
      new Error(data.message ?? response.statusText),
      { code: data.code ?? "INTERNAL_ERROR" },
    );
  }
  return data as T;
}

export const agentApi = {
  startRun(input: StartAgentRunInput) {
    return agentRequest<AgentRunRecordDto>("/api/v1/agent/runs", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  listRuns(workspaceId: string, limit = 20) {
    return agentRequest<AgentRunRecordDto[]>(
      `/api/v1/agent/runs?workspaceId=${encodeURIComponent(workspaceId)}&limit=${limit}`,
    );
  },

  getRun(runId: string) {
    return agentRequest<AgentRunRecordDto>(
      `/api/v1/agent/runs/${encodeURIComponent(runId)}`,
    );
  },

  getInvocations(runId: string) {
    return agentRequest<AgentToolInvocationDto[]>(
      `/api/v1/agent/runs/${encodeURIComponent(runId)}/invocations`,
    );
  },

  cancelRun(runId: string) {
    return agentRequest<{ runId: string; cancelRequested: true }>(
      `/api/v1/agent/runs/${encodeURIComponent(runId)}/cancel`,
      { method: "POST" },
    );
  },

  reconcileInvocation(runId: string, input: ReconcileAgentInvocationInput) {
    return agentRequest<ReconcileAgentInvocationResponse>(
      `/api/v1/agent/runs/${encodeURIComponent(runId)}/reconcile`,
      { method: "POST", body: JSON.stringify(input) },
    );
  },

  exportSession(sessionRef: string) {
    return agentRequest<ExportAgentSessionResponse>(
      `/api/v1/agent/sessions/export?sessionRef=${encodeURIComponent(sessionRef)}`,
    );
  },

  shareAnswer(runId: string, discussionId?: string) {
    return agentRequest<ShareAgentAnswerResponse>(
      `/api/v1/agent/runs/${encodeURIComponent(runId)}/share-to-discussion`,
      {
        method: "POST",
        body: JSON.stringify(
          discussionId ? { discussionId } : {},
        ),
      },
    );
  },
};
