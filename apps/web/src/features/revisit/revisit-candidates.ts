import type {
  BoardSnapshot,
  KnowledgeObject,
  KnowledgeObjectType,
  Relation,
  RelationReviewStatus,
  RelationType,
  RevisitReview,
} from "@thinking/core";

export type RevisitKind =
  | "new_evidence"
  | "changed_premise"
  | "new_challenge"
  | "revisit_condition";

export type RevisitTrigger =
  | {
      kind: "object";
      objectId: string;
      revision: string;
      title: string;
      objectType: KnowledgeObjectType;
      updatedAt: number;
    }
  | {
      kind: "relation";
      relationId: string;
      revision: string;
      sourceObjectId: string;
      targetObjectId: string;
      sourceTitle: string;
      targetTitle: string;
      relationType: RelationType;
      reviewStatus: RelationReviewStatus;
      updatedAt: number;
    };

export interface RevisitCandidate {
  key: string;
  kind: RevisitKind;
  /** Primary signal: graph changes or a user-maintained reminder. */
  source: "graph" | "manual";
  /** True when a graph candidate also carries a stored revisit condition. */
  hasManualReminder: boolean;
  targetObjectId: string;
  targetRevision: string;
  targetTitle: string;
  targetType: KnowledgeObjectType;
  targetStatus: string | null;
  triggers: RevisitTrigger[];
  evidenceCount: number;
  premiseCount: number;
  challengeCount: number;
  latestAt: number;
  /** Stored condition from a crystallized card. */
  revisitWhen?: string;
  assumptions?: string[];
  revisitRationale?: string;
}

const TARGET_TYPES = new Set<KnowledgeObjectType>(["conclusion", "hypothesis"]);
const MAX_NEIGHBORHOOD_OBJECTS = 24;
const MAX_TRIGGERS = 8;

function triggerKey(trigger: RevisitTrigger): string {
  return trigger.kind === "object"
    ? `o:${trigger.objectId}@${trigger.revision}`
    : `r:${trigger.relationId}@${trigger.revision}`;
}

function objectStatus(object: KnowledgeObject): string | null {
  if (object.type === "conclusion" || object.type === "hypothesis") {
    return object.details.kind === object.type ? object.details.status : null;
  }
  return null;
}

/**
 * Deterministic revisit candidates from the current graph.
 * No status is changed automatically; this only suggests where to look.
 */
export function findRevisitCandidates(
  snapshot: BoardSnapshot,
): RevisitCandidate[] {
  const objectById = new Map(
    snapshot.placements.map((item) => [item.object.id, item.object]),
  );
  const relations = snapshot.relations.filter(
    (relation) =>
      objectById.has(relation.sourceObjectId) &&
      objectById.has(relation.targetObjectId),
  );
  const incident = new Map<string, Relation[]>();
  for (const relation of relations) {
    for (const objectId of [
      relation.sourceObjectId,
      relation.targetObjectId,
    ]) {
      const list = incident.get(objectId) ?? [];
      list.push(relation);
      incident.set(objectId, list);
    }
  }

  const candidates: RevisitCandidate[] = [];

  for (const target of objectById.values()) {
    if (!TARGET_TYPES.has(target.type) || target.details.kind === "none") {
      continue;
    }
    const latestReview =
      target.revisitReviews?.[target.revisitReviews.length - 1];
    // Editing metadata (for example a verification plan) must not make an
    // older evidence trigger look resolved. A review is the resolution
    // boundary; otherwise the card's creation time is.
    const baselineAt = latestReview?.reviewedAt ?? target.createdAt;
    const triggers = new Map<string, RevisitTrigger>();
    let evidenceCount = 0;
    let premiseCount = 0;
    let challengeCount = 0;

    // Evidence or changed premises within two semantic hops.
    const neighborhood = collectNeighborhood(target.id, incident, objectById);
    for (const objectId of neighborhood) {
      if (objectId === target.id) continue;
      const object = objectById.get(objectId);
      if (!object || object.updatedAt <= baselineAt) continue;
      if (object.type === "evidence") {
        evidenceCount += 1;
        addTrigger(triggers, {
          kind: "object",
          objectId: object.id,
          revision: object.revision,
          title: object.title,
          objectType: object.type,
          updatedAt: object.updatedAt,
        });
      }
    }

    const direct = incident.get(target.id) ?? [];
    for (const relation of direct) {
      const otherId =
        relation.sourceObjectId === target.id
          ? relation.targetObjectId
          : relation.sourceObjectId;
      const other = objectById.get(otherId);
      if (!other) continue;

      const isPremise =
        (relation.type === "depends_on" &&
          relation.sourceObjectId === target.id) ||
        (relation.type === "part_of" &&
          relation.sourceObjectId === target.id) ||
        ((relation.type === "supports" ||
          relation.type === "contradicts") &&
          relation.targetObjectId === target.id);
      if (
        isPremise &&
        other.type !== "evidence" &&
        other.updatedAt > baselineAt
      ) {
        premiseCount += 1;
        addTrigger(triggers, {
          kind: "object",
          objectId: other.id,
          revision: other.revision,
          title: other.title,
          objectType: other.type,
          updatedAt: other.updatedAt,
        });
      }

      if (
        (relation.type === "contradicts" ||
          relation.reviewStatus === "challenged") &&
        relation.updatedAt > baselineAt
      ) {
        challengeCount += 1;
        addTrigger(triggers, {
          kind: "relation",
          relationId: relation.id,
          revision: relation.revision,
          sourceObjectId: relation.sourceObjectId,
          targetObjectId: relation.targetObjectId,
          sourceTitle:
            objectById.get(relation.sourceObjectId)?.title ??
            relation.sourceObjectId,
          targetTitle:
            objectById.get(relation.targetObjectId)?.title ??
            relation.targetObjectId,
          relationType: relation.type,
          reviewStatus: relation.reviewStatus,
          updatedAt: relation.updatedAt,
        });
      }
    }

    if (triggers.size === 0) continue;
    const triggerList = [...triggers.values()]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_TRIGGERS);
    const kind: RevisitKind =
      challengeCount > 0
        ? "new_challenge"
        : evidenceCount > 0
          ? "new_evidence"
          : "changed_premise";
    const key = [
      kind,
      target.id,
      target.revision,
      ...triggerList.map(triggerKey).sort(),
    ].join("|");
    candidates.push({
      key,
      kind,
      source: "graph",
      hasManualReminder: false,
      targetObjectId: target.id,
      targetRevision: target.revision,
      targetTitle: target.title,
      targetType: target.type,
      targetStatus: objectStatus(target),
      triggers: triggerList,
      evidenceCount,
      premiseCount,
      challengeCount,
      latestAt: triggerList[0]?.updatedAt ?? target.updatedAt,
    });
  }

  // Stored revisit conditions from crystallized cards. Attach the condition
  // to an existing graph candidate when possible; otherwise surface it on
  // its own so the user sees why the card should be reviewed.
  for (const target of objectById.values()) {
    if (!target.revisit) continue;
    const when = target.revisit.when?.trim();
    const assumptions = target.revisit.assumptions.filter(Boolean);
    if (!when && assumptions.length === 0) continue;
    const existing = candidates.find(
      (candidate) => candidate.targetObjectId === target.id,
    );
    if (existing) {
      existing.revisitWhen = when || undefined;
      existing.assumptions = assumptions;
      existing.revisitRationale = target.revisit.rationale;
      existing.hasManualReminder = true;
      continue;
    }
    candidates.push({
      key: [
        "revisit_condition",
        target.id,
        target.revision,
        when ?? "",
        ...assumptions,
      ].join("|"),
      kind: "revisit_condition",
      source: "manual",
      hasManualReminder: true,
      targetObjectId: target.id,
      targetRevision: target.revision,
      targetTitle: target.title,
      targetType: target.type,
      targetStatus: objectStatus(target),
      triggers: [],
      evidenceCount: 0,
      premiseCount: 0,
      challengeCount: 0,
      latestAt: target.updatedAt,
      revisitWhen: when || undefined,
      assumptions,
      revisitRationale: target.revisit.rationale,
    });
  }

  return candidates.sort((a, b) => b.latestAt - a.latestAt);
}

function addTrigger(
  triggers: Map<string, RevisitTrigger>,
  trigger: RevisitTrigger,
): void {
  triggers.set(triggerKey(trigger), trigger);
}

function collectNeighborhood(
  rootId: string,
  incident: Map<string, Relation[]>,
  objectById: Map<string, KnowledgeObject>,
): Set<string> {
  const visited = new Set<string>([rootId]);
  let frontier = [rootId];
  for (let depth = 0; depth < 2; depth += 1) {
    const next: string[] = [];
    for (const objectId of frontier) {
      for (const relation of incident.get(objectId) ?? []) {
        const otherId =
          relation.sourceObjectId === objectId
            ? relation.targetObjectId
            : relation.sourceObjectId;
        if (!objectById.has(otherId) || visited.has(otherId)) continue;
        visited.add(otherId);
        next.push(otherId);
        if (visited.size >= MAX_NEIGHBORHOOD_OBJECTS) return visited;
      }
    }
    frontier = next;
  }
  return visited;
}

/**
 * Status a card should move to when a revisit says it is invalidated.
 * Returns null when the card is already in that state, so the caller can
 * show "no change needed" instead of proposing a no-op.
 */
export function nextStatusForInvalidated(
  object: KnowledgeObject,
): "refuted" | "draft" | null {
  if (object.type === "hypothesis" && object.details.kind === "hypothesis") {
    return object.details.status === "refuted" ? null : "refuted";
  }
  if (object.type === "conclusion" && object.details.kind === "conclusion") {
    return object.details.status === "draft" ? null : "draft";
  }
  return null;
}

/**
 * A review resolves its candidate until something new happens. The
 * exceptions are actionable outcomes: condition_changed stays visible
 * until the card is edited, invalidated stays visible until the status is
 * changed, and still_valid with a future nextReviewAt hides until due.
 */
export function isRevisitCandidateVisible({
  candidate,
  object,
  latestReview,
  now = Date.now(),
}: {
  candidate: RevisitCandidate;
  object: KnowledgeObject;
  latestReview?: RevisitReview;
  now?: number;
}): boolean {
  if (!latestReview) return true;
  if (latestReview.outcome === "still_valid") {
    if (latestReview.nextReviewAt !== undefined) {
      return latestReview.nextReviewAt <= now;
    }
  } else if (latestReview.outcome === "condition_changed") {
    return object.updatedAt <= latestReview.reviewedAt;
  } else if (latestReview.outcome === "invalidated") {
    return nextStatusForInvalidated(object) !== null;
  }
  // Only a newer trigger should resurface a reviewed graph candidate.
  // Editing the card itself is not a new trigger.
  return candidate.latestAt > latestReview.reviewedAt;
}
