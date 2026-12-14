import {
  inspectDecisionAnalysisRun,
  type AIProposalRecord,
  type BoardSnapshot,
  type Decision,
  type DecisionAnalysisChangedMember,
  type DecisionAnalysisRunInspection,
  type DiscussionContextSnapshot,
  type DiscussionOutcome,
  type DiscussionSummary,
  type DiscussionSummaryClaim,
  type RelationType,
} from "@thinking/core";

export interface ReEntryObjectChange {
  objectId: string;
  title: string;
  kind: "changed" | "not_on_board";
}

export interface ReEntryRelationChange {
  relationId: string;
  type: RelationType;
  sourceObjectId: string;
  targetObjectId: string;
  sourceTitle: string;
  targetTitle: string;
  kind: "changed" | "not_visible";
}

export interface ReEntryDecisionState {
  decisionId: string;
  title: string;
  currentDecisionText?: string;
  currentDecisionAt?: number;
  latestRunId?: string;
  latestRunAt?: number;
  runCount: number;
  stale: boolean;
  frameChanged: boolean;
  changedMembers: DecisionAnalysisChangedMember[];
  affectedEvaluationCount: number;
  affectedScenarioCount: number;
  affectedRuleIds: string[];
  unknownEvaluationCount: number;
  evidenceGapCount: number;
  uncertaintyCount: number;
}

export interface ReEntryState {
  newOutcomes: DiscussionOutcome[];
  unresolved: DiscussionSummaryClaim[];
  pendingProposals: AIProposalRecord[];
  objectChanges: ReEntryObjectChange[];
  relationChanges: ReEntryRelationChange[];
  decision?: ReEntryDecisionState;
  hasContent: boolean;
}

export interface BuildReEntryInput {
  lastSnapshot: DiscussionContextSnapshot | null;
  outcomes: DiscussionOutcome[];
  summary?: DiscussionSummary;
  proposals: AIProposalRecord[];
  board: BoardSnapshot | null;
  decision?: Decision | null;
}

function buildDecisionState(
  decision: Decision | null | undefined,
  outcomes: DiscussionOutcome[],
  board: BoardSnapshot | null,
): ReEntryDecisionState | undefined {
  if (!decision) return undefined;
  const runs = decision.analysisRuns ?? [];
  const latestRun = runs[runs.length - 1];
  const currentOutcome = decision.currentDecision
    ? outcomes.find(
        (outcome) => outcome.id === decision.currentDecision?.outcomeId,
      )
    : undefined;

  let inspection: DecisionAnalysisRunInspection | undefined;
  if (latestRun && board) {
    const objects = new Map(
      board.placements.map(({ object }) => [
        object.id,
        {
          objectId: object.id,
          revision: object.revision,
          title: object.title,
        },
      ]),
    );
    inspection = inspectDecisionAnalysisRun(decision, latestRun, objects);
  }
  const frameChanged = latestRun
    ? latestRun.frameRevision !== decision.frame.revision
    : false;

  return {
    decisionId: decision.id,
    title: decision.title,
    ...(currentOutcome
      ? {
          currentDecisionText: currentOutcome.text,
          currentDecisionAt: currentOutcome.keptAt,
        }
      : {}),
    ...(latestRun
      ? { latestRunId: latestRun.id, latestRunAt: latestRun.savedAt }
      : {}),
    runCount: runs.length,
    stale: inspection?.stale ?? frameChanged,
    frameChanged: inspection?.frameChanged ?? frameChanged,
    changedMembers: inspection?.changedMembers ?? [],
    affectedEvaluationCount: inspection?.impact.evaluations.length ?? 0,
    affectedScenarioCount: inspection?.impact.scenarioIds.length ?? 0,
    affectedRuleIds: inspection?.impact.ruleIds ?? [],
    unknownEvaluationCount: inspection?.review.unknownEvaluationCount ?? 0,
    evidenceGapCount: inspection?.review.evidenceGapCount ?? 0,
    uncertaintyCount: inspection?.review.uncertaintyCount ?? 0,
  };
}

/**
 * Build a deterministic re-entry view from records the user can inspect.
 *
 * It intentionally does not call the model. The last user turn's snapshot is
 * the baseline; absence from the current board is described as "not on this
 * board" rather than inferred deletion.
 */
export function buildReEntryState({
  lastSnapshot,
  outcomes,
  summary,
  proposals,
  board,
  decision,
}: BuildReEntryInput): ReEntryState {
  const newOutcomes = outcomes
    .filter(
      (outcome) =>
        outcome.status === "kept" &&
        (!lastSnapshot || outcome.keptAt > lastSnapshot.createdAt),
    )
    .sort((a, b) => a.keptAt - b.keptAt);
  const unresolved = summary?.unresolved ?? [];
  const pendingProposals = proposals.filter(
    (proposal) =>
      proposal.status === "pending" ||
      proposal.status === "partially_applied",
  );

  const objectChanges: ReEntryObjectChange[] = [];
  const relationChanges: ReEntryRelationChange[] = [];
  const decisionState = buildDecisionState(decision, outcomes, board);

  if (lastSnapshot) {
    const currentObjects = new Map(
      (board?.placements ?? []).map((item) => [item.object.id, item.object]),
    );
    const snapshotObjects = new Map(
      (lastSnapshot.objects ?? []).map((object) => [
        object.objectId,
        object,
      ]),
    );
    const previousRevision = new Map<string, string>();
    for (const object of lastSnapshot.objects ?? []) {
      previousRevision.set(object.objectId, object.revision);
    }
    for (const included of lastSnapshot.includedObjects ?? []) {
      previousRevision.set(included.objectId, included.revision);
    }

    for (const objectId of previousRevision.keys()) {
      const snapshotObject = snapshotObjects.get(objectId);
      const current = currentObjects.get(objectId);
      if (!current) {
        objectChanges.push({
          objectId,
          title: snapshotObject?.title ?? objectId,
          kind: "not_on_board",
        });
        continue;
      }
      if (
        current.revision !== previousRevision.get(objectId) ||
        (snapshotObject && current.title !== snapshotObject.title)
      ) {
        objectChanges.push({
          objectId,
          title: current.title,
          kind: "changed",
        });
      }
    }

    const currentRelations = new Map(
      (board?.relations ?? []).map((relation) => [relation.id, relation]),
    );
    const titleById = new Map<string, string>();
    for (const object of snapshotObjects.values()) {
      titleById.set(object.objectId, object.title);
    }
    for (const item of board?.placements ?? []) {
      titleById.set(item.object.id, item.object.title);
    }

    for (const relation of lastSnapshot.relations ?? []) {
      const current = currentRelations.get(relation.relationId);
      const sourceTitle =
        titleById.get(relation.sourceObjectId) ?? relation.sourceObjectId;
      const targetTitle =
        titleById.get(relation.targetObjectId) ?? relation.targetObjectId;
      if (!current) {
        relationChanges.push({
          relationId: relation.relationId,
          type: relation.type,
          sourceObjectId: relation.sourceObjectId,
          targetObjectId: relation.targetObjectId,
          sourceTitle,
          targetTitle,
          kind: "not_visible",
        });
        continue;
      }
      if (current.revision !== relation.revision) {
        relationChanges.push({
          relationId: relation.relationId,
          type: current.type,
          sourceObjectId: current.sourceObjectId,
          targetObjectId: current.targetObjectId,
          sourceTitle: titleById.get(current.sourceObjectId) ?? sourceTitle,
          targetTitle: titleById.get(current.targetObjectId) ?? targetTitle,
          kind: "changed",
        });
      }
    }
  }

  return {
    newOutcomes,
    unresolved,
    pendingProposals,
    objectChanges,
    relationChanges,
    ...(decisionState ? { decision: decisionState } : {}),
    hasContent:
      Boolean(decisionState) ||
      newOutcomes.length > 0 ||
      unresolved.length > 0 ||
      pendingProposals.length > 0 ||
      objectChanges.length > 0 ||
      relationChanges.length > 0,
  };
}
