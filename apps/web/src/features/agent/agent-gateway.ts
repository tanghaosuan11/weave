import type {
  AgentFindingProposalRequestDto,
  AgentRunRecordDto,
  AgentToolInvocationDto,
  ExportAgentSessionResponse,
  PromoteAgentFindingResponseDto,
  ReconcileAgentInvocationInput,
  ReconcileAgentInvocationResponse,
  ShareAgentAnswerResponse,
  StartAgentRunInput,
} from "./agent-types";

export class AgentApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryAfterMs?: number;

  constructor(
    message: string,
    input: { code: string; status: number; retryAfterMs?: number },
  ) {
    super(message);
    this.name = "AgentApiError";
    this.code = input.code;
    this.status = input.status;
    if (input.retryAfterMs !== undefined) {
      this.retryAfterMs = input.retryAfterMs;
    }
  }
}

function parseRetryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) {
    return Math.max(0, seconds * 1000);
  }
  const date = Date.parse(value);
  if (Number.isFinite(date)) {
    return Math.max(0, date - Date.now());
  }
  return undefined;
}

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
  const text = await response.text();
  let data: (T & { code?: string; message?: string }) | null = null;
  if (text) {
    try {
      data = JSON.parse(text) as T & { code?: string; message?: string };
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const retryAfterMs = parseRetryAfterMs(
      response.headers.get("retry-after"),
    );
    throw new AgentApiError(
      data?.message ?? response.statusText,
      {
        code: data?.code ?? "INTERNAL_ERROR",
        status: response.status,
        ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      },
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

  promoteFinding(
    runId: string,
    findingId: string,
    input: AgentFindingProposalRequestDto,
  ) {
    return agentRequest<PromoteAgentFindingResponseDto>(
      `/api/v1/agent/runs/${encodeURIComponent(runId)}/findings/${encodeURIComponent(findingId)}/promote`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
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
