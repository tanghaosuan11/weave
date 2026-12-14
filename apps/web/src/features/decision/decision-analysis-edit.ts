import type { DecisionAnalysis } from "@thinking/core";

export type DecisionAnalysisEvaluation =
  DecisionAnalysis["evaluations"][number];

export function evaluationKey(
  evaluation: Pick<
    DecisionAnalysisEvaluation,
    "optionId" | "criterionId"
  >,
): string {
  return `${evaluation.optionId}\u001f${evaluation.criterionId}`;
}

function sourceRefKey(ref: {
  objectId: string;
  revision: string;
}): string {
  return `${ref.objectId}\u001f${ref.revision}`;
}

function sourceRefsKey(
  refs: DecisionAnalysisEvaluation["sourceRefs"],
): string {
  return refs.map(sourceRefKey).sort().join("|");
}

export function evaluationEquals(
  left: DecisionAnalysisEvaluation,
  right: DecisionAnalysisEvaluation,
): boolean {
  return (
    left.assessment === right.assessment &&
    left.basis === right.basis &&
    left.rationale === right.rationale &&
    sourceRefsKey(left.sourceRefs) === sourceRefsKey(right.sourceRefs)
  );
}

/** Keys whose accepted cell no longer matches the generated cell. */
export function editedEvaluationKeys(
  generated: DecisionAnalysis,
  accepted: DecisionAnalysis,
): Set<string> {
  const generatedByKey = new Map(
    generated.evaluations.map((evaluation) => [
      evaluationKey(evaluation),
      evaluation,
    ]),
  );
  const edited = new Set<string>();
  for (const evaluation of accepted.evaluations) {
    const original = generatedByKey.get(evaluationKey(evaluation));
    if (!original || !evaluationEquals(original, evaluation)) {
      edited.add(evaluationKey(evaluation));
    }
  }
  for (const evaluation of generated.evaluations) {
    if (
      !accepted.evaluations.some(
        (item) => evaluationKey(item) === evaluationKey(evaluation),
      )
    ) {
      edited.add(evaluationKey(evaluation));
    }
  }
  return edited;
}

export function replaceEvaluation(
  analysis: DecisionAnalysis,
  updated: DecisionAnalysisEvaluation,
): DecisionAnalysis {
  const key = evaluationKey(updated);
  let replaced = false;
  const evaluations = analysis.evaluations.map((evaluation) => {
    if (evaluationKey(evaluation) !== key) return evaluation;
    replaced = true;
    return updated;
  });
  if (!replaced) evaluations.push(updated);
  return { ...analysis, evaluations };
}

export function resetEvaluation(
  analysis: DecisionAnalysis,
  generated: DecisionAnalysis,
  key: string,
): DecisionAnalysis {
  const original = generated.evaluations.find(
    (evaluation) => evaluationKey(evaluation) === key,
  );
  return original ? replaceEvaluation(analysis, original) : analysis;
}
