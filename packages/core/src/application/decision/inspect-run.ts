import type { DecisionAnalysis } from "../../contracts/schemas/decision-analysis.js";
import type {
  Decision,
  DecisionAnalysisRun,
  DecisionFrameRole,
} from "../../domain/decision/types.js";

export interface DecisionAnalysisCurrentObject {
  objectId: string;
  revision: string;
  title: string;
}

export interface DecisionAnalysisChangedMember {
  objectId: string;
  role: DecisionFrameRole;
  title: string;
  previousRevision: string;
  currentRevision?: string;
  kind: "changed" | "missing";
}

export interface DecisionAnalysisImpact {
  evaluations: Array<{ optionId: string; criterionId: string }>;
  scenarioIds: string[];
  ruleIds: string[];
}

export interface DecisionAnalysisReview {
  optionCount: number;
  criterionCount: number;
  scenarioCount: number;
  evidenceCount: number;
  expectedEvaluationCount: number;
  evaluationCount: number;
  unknownEvaluationCount: number;
  sourcedEvaluationCount: number;
  usedEvidenceCount: number;
  scenarioRankingCount: number;
  ruleCount: number;
  evidenceGapCount: number;
  assumptionCount: number;
  uncertaintyCount: number;
}

export interface DecisionAnalysisRunInspection {
  frameChanged: boolean;
  stale: boolean;
  changedMembers: DecisionAnalysisChangedMember[];
  impact: DecisionAnalysisImpact;
  review: DecisionAnalysisReview;
}

function countRole(run: DecisionAnalysisRun, role: DecisionFrameRole): number {
  return run.inputSnapshot.members.filter((member) => member.role === role)
    .length;
}

function reviewAnalysis(
  run: DecisionAnalysisRun,
  analysis: DecisionAnalysis,
): DecisionAnalysisReview {
  const optionCount = countRole(run, "option");
  const criterionCount = countRole(run, "criterion");
  const scenarioCount = countRole(run, "scenario");
  const usedEvidenceIds = new Set<string>();
  for (const evaluation of analysis.evaluations) {
    for (const ref of evaluation.sourceRefs) usedEvidenceIds.add(ref.objectId);
  }
  for (const ranking of analysis.scenarioRankings) {
    for (const ref of ranking.sourceRefs) usedEvidenceIds.add(ref.objectId);
  }
  for (const rule of analysis.rules) {
    for (const ref of rule.sourceRefs) usedEvidenceIds.add(ref.objectId);
  }
  const uncertainties = new Set<string>();
  for (const ranking of analysis.scenarioRankings) {
    for (const text of ranking.uncertainties) uncertainties.add(text.trim());
  }
  for (const rule of analysis.rules) {
    for (const text of rule.uncertainties) uncertainties.add(text.trim());
  }

  return {
    optionCount,
    criterionCount,
    scenarioCount,
    evidenceCount: countRole(run, "evidence"),
    expectedEvaluationCount: optionCount * criterionCount,
    evaluationCount: analysis.evaluations.length,
    unknownEvaluationCount: analysis.evaluations.filter(
      (evaluation) =>
        evaluation.assessment === "unknown" || evaluation.basis === "unknown",
    ).length,
    sourcedEvaluationCount: analysis.evaluations.filter(
      (evaluation) => evaluation.sourceRefs.length > 0,
    ).length,
    usedEvidenceCount: usedEvidenceIds.size,
    scenarioRankingCount: analysis.scenarioRankings.length,
    ruleCount: analysis.rules.length,
    evidenceGapCount: analysis.missingEvidence.length,
    assumptionCount: analysis.assumptions.length,
    uncertaintyCount: uncertainties.size,
  };
}

/**
 * Derive stale state and review counts for an immutable analysis run.
 *
 * Staleness is never persisted. It compares the run's frame revision and input
 * snapshot revisions with the current decision frame and board objects. Impact
 * is object-level only; it does not attempt dependency propagation.
 */
export function inspectDecisionAnalysisRun(
  decision: Decision,
  run: DecisionAnalysisRun,
  currentObjects: ReadonlyMap<string, DecisionAnalysisCurrentObject>,
): DecisionAnalysisRunInspection {
  const changedMembers: DecisionAnalysisChangedMember[] = [];
  for (const member of run.inputSnapshot.members) {
    const current = currentObjects.get(member.objectId);
    if (!current) {
      changedMembers.push({
        objectId: member.objectId,
        role: member.role,
        title: member.title,
        previousRevision: member.revision,
        kind: "missing",
      });
      continue;
    }
    if (current.revision !== member.revision) {
      changedMembers.push({
        objectId: member.objectId,
        role: member.role,
        title: current.title || member.title,
        previousRevision: member.revision,
        currentRevision: current.revision,
        kind: "changed",
      });
    }
  }

  const frameChanged = decision.frame.revision !== run.frameRevision;
  const changedIds = new Set(changedMembers.map((member) => member.objectId));
  const analysis = run.acceptedAnalysis;
  const refsChanged = (refs: Array<{ objectId: string }>): boolean =>
    refs.some((ref) => changedIds.has(ref.objectId));

  const evaluations = analysis.evaluations
    .filter(
      (evaluation) =>
        changedIds.has(evaluation.optionId) ||
        changedIds.has(evaluation.criterionId) ||
        refsChanged(evaluation.sourceRefs),
    )
    .map((evaluation) => ({
      optionId: evaluation.optionId,
      criterionId: evaluation.criterionId,
    }));
  const scenarioIds = [
    ...new Set(
      analysis.scenarioRankings
        .filter(
          (ranking) =>
            changedIds.has(ranking.scenarioId) ||
            refsChanged(ranking.sourceRefs),
        )
        .map((ranking) => ranking.scenarioId),
    ),
  ];
  const ruleIds = [
    ...new Set(
      analysis.rules
        .filter(
          (rule) =>
            refsChanged(rule.sourceRefs) ||
            rule.then.optionIds.some((id) => changedIds.has(id)) ||
            rule.when.scenarioIds.some((id) => changedIds.has(id)),
        )
        .map((rule) => rule.id),
    ),
  ];

  return {
    frameChanged,
    stale: frameChanged || changedMembers.length > 0,
    changedMembers,
    impact: { evaluations, scenarioIds, ruleIds },
    review: reviewAnalysis(run, analysis),
  };
}
