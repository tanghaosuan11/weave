import type {
  AIProposalRecord,
  BoardSnapshot,
  DiscussionContextSnapshot,
  DiscussionOutcome,
  DiscussionSummary,
  DiscussionSummaryClaim,
  RelationType,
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

export interface ReEntryState {
  newOutcomes: DiscussionOutcome[];
  unresolved: DiscussionSummaryClaim[];
  pendingProposals: AIProposalRecord[];
  objectChanges: ReEntryObjectChange[];
  relationChanges: ReEntryRelationChange[];
  hasContent: boolean;
}

export interface BuildReEntryInput {
  lastSnapshot: DiscussionContextSnapshot | null;
  outcomes: DiscussionOutcome[];
  summary?: DiscussionSummary;
  proposals: AIProposalRecord[];
  board: BoardSnapshot | null;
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
    hasContent:
      newOutcomes.length > 0 ||
      unresolved.length > 0 ||
      pendingProposals.length > 0 ||
      objectChanges.length > 0 ||
      relationChanges.length > 0,
  };
}
