import {
  discussionCrystallizationExtractionSchema,
  type DiscussionCrystallizationExtraction,
  type DiscussionCrystallizationHttpRequest,
} from "@thinking/core";

export async function requestDiscussionCrystallization(
  request: DiscussionCrystallizationHttpRequest,
  signal?: AbortSignal,
): Promise<DiscussionCrystallizationExtraction> {
  const response = await fetch("/api/v1/ai/crystallize", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(request),
    signal,
  });
  const data = (await response.json().catch(() => null)) as
    | { extraction?: unknown; message?: string }
    | null;
  if (!response.ok) {
    throw new Error(
      data?.message || `Crystallization request failed (${response.status})`,
    );
  }
  const parsed = discussionCrystallizationExtractionSchema.safeParse(
    data?.extraction,
  );
  if (!parsed.success) {
    throw new Error("Invalid crystallization response");
  }
  return parsed.data;
}
