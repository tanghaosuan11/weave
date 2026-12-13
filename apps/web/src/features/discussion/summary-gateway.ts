import {
  discussionSummaryDraftSchema,
  type DiscussionSummaryDraft,
  type DiscussionSummaryHttpRequest,
} from "@thinking/core";

export async function requestDiscussionSummary(
  request: DiscussionSummaryHttpRequest,
  signal?: AbortSignal,
): Promise<DiscussionSummaryDraft> {
  const response = await fetch("/api/v1/ai/summary", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(request),
    signal,
  });
  const data = (await response.json().catch(() => null)) as
    | { summary?: unknown; message?: string }
    | null;
  if (!response.ok) {
    throw new Error(
      data?.message || `Summary request failed (${response.status})`,
    );
  }
  const parsed = discussionSummaryDraftSchema.safeParse(data?.summary);
  if (!parsed.success) {
    throw new Error("Invalid summary response");
  }
  return parsed.data;
}
