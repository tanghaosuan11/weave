import {
  answerAuditSchema,
  type AnswerAudit,
  type AnswerAuditHttpRequest,
} from "@thinking/core";

export type AnswerAuditJobStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export interface AnswerAuditJob {
  messageId: string;
  workspaceId: string;
  discussionId: string;
  boardId: string;
  status: AnswerAuditJobStatus;
  contextHash?: string;
  requestHash?: string;
  auditScope?: AnswerAudit["auditScope"];
  errorCode?: string;
  errorMessage?: string;
  createdAt: number;
  updatedAt: number;
}

export async function startAnswerAuditJob(
  messageId: string,
  force: boolean,
  signal?: AbortSignal,
): Promise<AnswerAuditJob> {
  const response = await fetch("/api/v1/ai/answer-audit/jobs", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ messageId, force }),
    signal,
  });
  const data = (await response.json().catch(() => null)) as
    | AnswerAuditJob
    | { code?: string; message?: string }
    | null;
  if (!response.ok) {
    const error = data as { message?: string } | null;
    throw new Error(
      error?.message ?? `Answer audit start failed (${response.status})`,
    );
  }
  return data as AnswerAuditJob;
}

export async function getAnswerAuditJob(
  messageId: string,
  signal?: AbortSignal,
): Promise<AnswerAuditJob> {
  const response = await fetch(
    `/api/v1/ai/answer-audit/jobs/${encodeURIComponent(messageId)}`,
    {
      headers: { Accept: "application/json" },
      signal,
    },
  );
  const data = (await response.json().catch(() => null)) as
    | AnswerAuditJob
    | { message?: string }
    | null;
  if (!response.ok) {
    const error = data as { message?: string } | null;
    throw new Error(
      error?.message ?? `Answer audit job lookup failed (${response.status})`,
    );
  }
  return data as AnswerAuditJob;
}

export async function requestAnswerAudit(
  request: AnswerAuditHttpRequest,
  signal?: AbortSignal,
): Promise<AnswerAudit> {
  const response = await fetch("/api/v1/ai/audit-answer", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(request),
    signal,
  });
  const data = (await response.json().catch(() => null)) as
    | { audit?: unknown; message?: string }
    | null;
  if (!response.ok) {
    throw new Error(
      data?.message || `Answer audit failed (${response.status})`,
    );
  }
  const parsed = answerAuditSchema.safeParse(data?.audit);
  if (!parsed.success) {
    throw new Error("Invalid answer audit response");
  }
  return parsed.data;
}
