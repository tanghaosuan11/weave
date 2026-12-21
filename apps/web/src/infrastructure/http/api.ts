import type {
  AppCommand,
  Attachment,
  BoardSnapshot,
  BoardViewState,
  CommandError,
  CommandResult,
  Discussion,
  DiscussionOutcome,
  Decision,
  KnowledgeObject,
  Message,
  AIProposalRecord,
  ProposalFreshnessReport,
  AuditEvent,
  HistoryListPage,
  HistoryState,
  AnnotationTrace,
  ObjectTrace,
  RelationTrace,
  Result,
  Workspace,
  Board,
} from "@thinking/core";

async function request<T>(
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
  const data = await response.json();
  if (!response.ok) {
    const err = data as CommandError;
    throw Object.assign(new Error(err.message ?? response.statusText), {
      code: err.code ?? "INTERNAL_ERROR",
      details: err.details,
    });
  }
  return data as T;
}

export const api = {
  bootstrap() {
    return request<{ workspace: Workspace; board: Board }>("/api/v1/data/bootstrap");
  },

  getWorkspace() {
    return request<{ workspace: Workspace; boards: Board[] }>("/api/v1/data/workspace");
  },

  getBoardSnapshot(boardId: string) {
    return request<BoardSnapshot>(`/api/v1/data/boards/${boardId}/snapshot`);
  },

  getObject(objectId: string) {
    return request<KnowledgeObject>(`/api/v1/data/objects/${objectId}`);
  },

  getObjectTrace(objectId: string, boardId?: string | null) {
    const query = boardId
      ? `?boardId=${encodeURIComponent(boardId)}`
      : "";
    return request<ObjectTrace>(
      `/api/v1/data/objects/${objectId}/trace${query}`,
    );
  },

  getRelationTrace(relationId: string) {
    return request<RelationTrace>(
      `/api/v1/data/relations/${relationId}/trace`,
    );
  },

  getAnnotationTrace(objectId: string, annotationId: string) {
    return request<AnnotationTrace>(
      `/api/v1/data/objects/${objectId}/annotations/${annotationId}/trace`,
    );
  },

  saveViewState(state: BoardViewState) {
    return request<{ ok: true }>(
      `/api/v1/data/boards/${state.boardId}/view-state`,
      { method: "PUT", body: JSON.stringify(state) },
    );
  },

  listDiscussions(boardId: string) {
    return request<Discussion[]>(`/api/v1/data/boards/${boardId}/discussions`);
  },

  getDiscussion(discussionId: string) {
    return request<Discussion>(`/api/v1/data/discussions/${discussionId}`);
  },

  listDecisions(boardId: string) {
    return request<Decision[]>(`/api/v1/data/boards/${boardId}/decisions`);
  },

  getDecision(decisionId: string) {
    return request<Decision>(`/api/v1/data/decisions/${decisionId}`);
  },

  listMessages(discussionId: string) {
    return request<Message[]>(
      `/api/v1/data/discussions/${discussionId}/messages`,
    );
  },

  listDiscussionOutcomes(discussionId: string) {
    return request<DiscussionOutcome[]>(
      `/api/v1/data/discussions/${discussionId}/outcomes`,
    );
  },

  listProposals(discussionId: string) {
    return request<AIProposalRecord[]>(
      `/api/v1/data/discussions/${discussionId}/proposals`,
    );
  },

  getProposal(proposalId: string) {
    return request<AIProposalRecord>(`/api/v1/data/proposals/${proposalId}`);
  },

  getProposalFreshness(proposalId: string) {
    return request<ProposalFreshnessReport>(
      `/api/v1/data/proposals/${proposalId}/freshness`,
    );
  },

  getHistoryState(workspaceId: string) {
    return request<HistoryState>(
      `/api/v1/data/workspace/${workspaceId}/history-state`,
    );
  },

  getHistory(workspaceId: string, limit = 50) {
    return request<HistoryListPage>(
      `/api/v1/data/workspace/${workspaceId}/history?limit=${limit}`,
    );
  },

  getAuditEvents(workspaceId: string, limit = 100) {
    return request<AuditEvent[]>(
      `/api/v1/data/workspace/${workspaceId}/audit?limit=${limit}`,
    );
  },

  async dispatch(
    command: AppCommand,
    options?: { historyGroupId?: string },
  ): Promise<Result<CommandResult, CommandError>> {
    const response = await fetch("/api/v1/data/commands", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        command,
        ...(options?.historyGroupId
          ? { historyGroupId: options.historyGroupId }
          : {}),
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      return { ok: false, error: data as CommandError };
    }
    return { ok: true, value: data as CommandResult };
  },

  async undo(workspaceId: string, historyId?: string) {
    const response = await fetch("/api/v1/data/undo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId, ...(historyId ? { historyId } : {}) }),
    });
    const data = await response.json();
    if (!response.ok) return { ok: false as const, error: data as CommandError };
    return { ok: true as const, value: data as CommandResult };
  },

  async redo(workspaceId: string, historyId?: string) {
    const response = await fetch("/api/v1/data/redo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId, ...(historyId ? { historyId } : {}) }),
    });
    const data = await response.json();
    if (!response.ok) return { ok: false as const, error: data as CommandError };
    return { ok: true as const, value: data as CommandResult };
  },

  exportWorkspace(workspaceId: string) {
    return request<unknown>(`/api/v1/data/workspace/${workspaceId}/export`);
  },

  importWorkspace(envelope: unknown) {
    return request<{ workspace: Workspace; board: Board }>(
      "/api/v1/data/workspace/import",
      { method: "POST", body: JSON.stringify(envelope) },
    );
  },

  uploadAttachment(input: {
    workspaceId: string;
    filename: string;
    mimeType: string;
    dataBase64: string;
  }) {
    return request<Attachment>("/api/v1/data/attachments", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  getAttachmentMeta(id: string) {
    return request<Attachment>(`/api/v1/data/attachments/${id}`);
  },

  attachmentContentUrl(id: string) {
    return `/api/v1/data/attachments/${id}/content`;
  },
};

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
