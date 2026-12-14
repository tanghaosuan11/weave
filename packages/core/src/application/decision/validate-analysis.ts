import type { Decision } from "../../domain/decision/types.js";
import type { DecisionAnalysis } from "../../contracts/schemas/decision-analysis.js";

/**
 * Structural validation for a saved decision analysis. This deliberately does
 * not judge whether the evidence is sufficient; it checks coverage, references,
 * and the no-unsourced-claim invariant.
 */
export function validateDecisionAnalysisForFrame(
  decision: Decision,
  analysis: DecisionAnalysis,
): string[] {
  const errors: string[] = [];
  const optionIds = new Set(decision.frame.optionObjectIds);
  const criterionIds = new Set(decision.frame.criterionObjectIds);
  const scenarioIds = new Set(decision.frame.scenarioObjectIds);
  const evidenceIds = new Set(decision.frame.evidenceObjectIds);

  const pairs = new Set<string>();
  for (const evaluation of analysis.evaluations) {
    if (!optionIds.has(evaluation.optionId)) {
      errors.push("Evaluation references an option outside the frame");
    }
    if (!criterionIds.has(evaluation.criterionId)) {
      errors.push("Evaluation references a criterion outside the frame");
    }
    const key = `${evaluation.optionId}\u001f${evaluation.criterionId}`;
    if (pairs.has(key)) {
      errors.push("Evaluation duplicates an Option × Criterion cell");
    }
    pairs.add(key);
    if (evaluation.sourceRefs.some((ref) => !evidenceIds.has(ref.objectId))) {
      errors.push("Evaluation cites a source outside the frame evidence");
    }
    if (
      evaluation.basis !== "unknown" &&
      evaluation.sourceRefs.length === 0
    ) {
      errors.push("A direct or inferred evaluation has no evidence source");
    }
  }
  for (const optionId of decision.frame.optionObjectIds) {
    for (const criterionId of decision.frame.criterionObjectIds) {
      if (!pairs.has(`${optionId}\u001f${criterionId}`)) {
        errors.push("Analysis is missing an Option × Criterion cell");
      }
    }
  }

  const rankedScenarios = new Set<string>();
  for (const ranking of analysis.scenarioRankings) {
    if (!scenarioIds.has(ranking.scenarioId)) {
      errors.push("Scenario ranking references a scenario outside the frame");
    }
    if (rankedScenarios.has(ranking.scenarioId)) {
      errors.push("Scenario ranking is duplicated");
    }
    rankedScenarios.add(ranking.scenarioId);
    if (ranking.applicable) {
      if (
        ranking.orderedOptionIds.length !== optionIds.size ||
        new Set(ranking.orderedOptionIds).size !== optionIds.size ||
        ranking.orderedOptionIds.some((id) => !optionIds.has(id))
      ) {
        errors.push(
          "An applicable scenario must rank every option exactly once",
        );
      }
    } else if (!ranking.notApplicableReason?.trim()) {
      errors.push("A non-applicable scenario needs a reason");
    }
    if (ranking.sourceRefs.some((ref) => !evidenceIds.has(ref.objectId))) {
      errors.push("Scenario ranking cites a source outside the frame evidence");
    }
  }
  for (const scenarioId of decision.frame.scenarioObjectIds) {
    if (!rankedScenarios.has(scenarioId)) {
      errors.push("Analysis is missing a scenario ranking");
    }
  }

  const ruleIds = new Set<string>();
  for (const rule of analysis.rules) {
    if (ruleIds.has(rule.id)) errors.push("Rule id is duplicated");
    ruleIds.add(rule.id);
    if (rule.then.optionIds.some((id) => !optionIds.has(id))) {
      errors.push("Rule references an option outside the frame");
    }
    if (rule.when.scenarioIds.some((id) => !scenarioIds.has(id))) {
      errors.push("Rule references a scenario outside the frame");
    }
    if (rule.sourceRefs.some((ref) => !evidenceIds.has(ref.objectId))) {
      errors.push("Rule cites a source outside the frame evidence");
    }
  }

  for (const gap of analysis.missingEvidence) {
    if (gap.optionId && !optionIds.has(gap.optionId)) {
      errors.push("Evidence gap references an option outside the frame");
    }
    if (gap.criterionId && !criterionIds.has(gap.criterionId)) {
      errors.push("Evidence gap references a criterion outside the frame");
    }
    if (gap.scenarioId && !scenarioIds.has(gap.scenarioId)) {
      errors.push("Evidence gap references a scenario outside the frame");
    }
  }

  return [...new Set(errors)];
}
