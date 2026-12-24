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

export class AnswerAuditApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryAfterMs?: number;

  constructor(
    message: string,
    input: { code: string; status: number; retryAfterMs?: number },
  ) {
    super(message);
    this.name = "AnswerAuditApiError";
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

export function nextAnswerAuditPollDelayMs(input: {
  attempt: number;
  hidden?: boolean;
  retryAfterMs?: number;
}): number {
  const base = Math.min(
    5_000,
    1_500 * 2 ** Math.min(Math.max(0, input.attempt), 3),
  );
  const hiddenMinimum = input.hidden ? 10_000 : 0;
  if (input.retryAfterMs !== undefined) {
    return Math.max(hiddenMinimum, 1_000, input.retryAfterMs);
  }
  return Math.max(hiddenMinimum, base);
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
    | (AnswerAuditJob & { code?: string })
    | { code?: string; message?: string }
    | null;
  if (!response.ok) {
    const error = data as { code?: string; message?: string } | null;
    const retryAfterMs = parseRetryAfterMs(
      response.headers.get("retry-after"),
    );
    throw new AnswerAuditApiError(
      error?.message ?? `Answer audit start failed (${response.status})`,
      {
        code: error?.code ?? "INTERNAL_ERROR",
        status: response.status,
        ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      },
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
    | (AnswerAuditJob & { code?: string })
    | { code?: string; message?: string }
    | null;
  if (!response.ok) {
    const error = data as { code?: string; message?: string } | null;
    const retryAfterMs = parseRetryAfterMs(
      response.headers.get("retry-after"),
    );
    throw new AnswerAuditApiError(
      error?.message ?? `Answer audit job lookup failed (${response.status})`,
      {
        code: error?.code ?? "INTERNAL_ERROR",
        status: response.status,
        ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      },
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
