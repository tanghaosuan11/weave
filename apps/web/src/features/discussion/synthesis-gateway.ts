import {
  discussionSynthesisExtractionSchema,
  type DiscussionSynthesisExtraction,
  type DiscussionSynthesisHttpRequest,
} from "@thinking/core";

export async function requestDiscussionSynthesis(
  request: DiscussionSynthesisHttpRequest,
  signal?: AbortSignal,
): Promise<DiscussionSynthesisExtraction> {
  const response = await fetch("/api/v1/ai/synthesize", {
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
      data?.message || `Synthesis request failed (${response.status})`,
    );
  }
  const parsed = discussionSynthesisExtractionSchema.safeParse(
    data?.extraction,
  );
  if (!parsed.success) {
    throw new Error("Invalid synthesis response");
  }
  return parsed.data;
}
