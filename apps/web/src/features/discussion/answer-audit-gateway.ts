import {
  answerAuditSchema,
  type AnswerAudit,
  type AnswerAuditHttpRequest,
} from "@thinking/core";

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
