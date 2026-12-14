import type { HypothesisVerificationPlan } from "@thinking/core";

/**
 * Drop empty fields and whitespace-only measures so a blank form does not
 * create a meaningless verification plan.
 */
export function normalizeVerificationPlan(
  plan: HypothesisVerificationPlan | undefined,
): HypothesisVerificationPlan | undefined {
  if (!plan) return undefined;
  const question = plan.question?.trim();
  const method = plan.method?.trim();
  const measures = (plan.measures ?? [])
    .map((measure) => measure.trim())
    .filter(Boolean)
    .slice(0, 8);
  const supportCriteria = plan.supportCriteria?.trim();
  const refuteCriteria = plan.refuteCriteria?.trim();
  if (
    !question &&
    !method &&
    measures.length === 0 &&
    !supportCriteria &&
    !refuteCriteria
  ) {
    return undefined;
  }
  return {
    ...(question ? { question } : {}),
    ...(method ? { method } : {}),
    ...(measures.length > 0 ? { measures } : {}),
    ...(supportCriteria ? { supportCriteria } : {}),
    ...(refuteCriteria ? { refuteCriteria } : {}),
  };
}
