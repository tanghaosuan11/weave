import type {
  ComparisonHttpRequest,
  ComparisonResult,
} from "@thinking/core";

export async function requestComparison(
  request: ComparisonHttpRequest,
  signal?: AbortSignal,
): Promise<ComparisonResult> {
  const response = await fetch("/api/v1/ai/compare", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(request),
    signal,
  });
  const data = (await response.json()) as {
    comparison?: ComparisonResult;
    code?: string;
    message?: string;
  };
  if (!response.ok || !data.comparison) {
    throw Object.assign(
      new Error(data.message ?? response.statusText),
      { code: data.code ?? "AI_COMPARISON_FAILED" },
    );
  }
  return data.comparison;
}
