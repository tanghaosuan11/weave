import {
  thinkingReviewSchema,
  type AIReviewHttpRequest,
  type ThinkingReview,
} from "@thinking/core";

export async function requestThinkingReview(
  request: AIReviewHttpRequest,
  signal?: AbortSignal,
): Promise<ThinkingReview> {
  const response = await fetch("/api/v1/ai/review", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(request),
    signal,
  });
  const data = (await response.json().catch(() => null)) as
    | { review?: unknown; message?: string }
    | null;
  if (!response.ok) {
    throw new Error(data?.message || `Review request failed (${response.status})`);
  }
  const parsed = thinkingReviewSchema.safeParse(data?.review);
  if (!parsed.success) {
    throw new Error("Invalid thinking review response");
  }
  return parsed.data;
}
