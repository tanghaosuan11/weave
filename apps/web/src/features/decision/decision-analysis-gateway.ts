import {
  decisionAnalysisDraftSchema,
  type DecisionAnalysisDraft,
  type DecisionAnalysisRequest,
} from "@thinking/core";

export async function requestDecisionAnalysis(
  request: DecisionAnalysisRequest,
  signal?: AbortSignal,
): Promise<DecisionAnalysisDraft> {
  const response = await fetch("/api/v1/ai/decision-analysis", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(request),
    signal,
  });
  const data = (await response.json().catch(() => null)) as
    | { analysis?: unknown; code?: string; message?: string }
    | null;
  if (!response.ok) {
    throw Object.assign(
      new Error(
        data?.message ||
          `Decision analysis failed (${response.status})`,
      ),
      { code: data?.code ?? "ANALYSIS_FAILED" },
    );
  }
  const parsed = decisionAnalysisDraftSchema.safeParse(data?.analysis);
  if (!parsed.success) {
    throw new Error("Invalid decision analysis response");
  }
  return parsed.data;
}
