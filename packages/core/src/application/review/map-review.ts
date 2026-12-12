import type {
  ReviewContext,
  ReviewFindingDraft,
  ReviewFindingKind,
  ReviewTarget,
  ThinkingReview,
  ThinkingReviewDraft,
  ThinkingReviewFinding,
} from "../../contracts/schemas/review.js";

const ALLOWED_TARGET_KINDS: Record<
  ReviewFindingKind,
  ReadonlyArray<ReviewTarget["kind"]>
> = {
  unsupported_claim: ["object"],
  missing_evidence: ["object"],
  contradiction: ["object", "relation"],
  hidden_assumption: ["object"],
  open_question: ["object"],
  weak_relation: ["relation"],
};

function targetKey(target: ReviewTarget): string {
  return target.kind === "object"
    ? `o:${target.objectId}@${target.revision}`
    : `r:${target.relationId}@${target.revision}`;
}

function findingKey(kind: ReviewFindingKind, targets: ReviewTarget[]): string {
  return [kind, ...targets.map(targetKey).sort()].join("|");
}

/**
 * Convert model-facing aliases to real graph ids and revisions.
 * Unknown aliases and kind/target mismatches invalidate the whole finding.
 */
export function mapReviewDraftToThinkingReview(
  draft: ThinkingReviewDraft,
  context: ReviewContext,
): ThinkingReview {
  const objectByAlias = new Map(
    context.objects.map((object) => [object.alias, object]),
  );
  const relationByAlias = new Map(
    context.relations.map((relation) => [relation.alias, relation]),
  );

  const findings: ThinkingReviewFinding[] = [];
  const seen = new Set<string>();

  for (const raw of draft.findings) {
    const mapped = mapFinding(raw, objectByAlias, relationByAlias);
    if (!mapped) continue;
    const key = findingKey(mapped.kind, mapped.targets);
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({ ...mapped, key });
    if (findings.length >= 3) break;
  }

  return {
    schemaVersion: 1,
    scope: context.scope,
    reviewed: {
      objects: context.objects.map((object) => ({
        objectId: object.objectId,
        revision: object.revision,
      })),
      relations: context.relations.map((relation) => ({
        relationId: relation.relationId,
        revision: relation.revision,
      })),
    },
    summary: draft.summary,
    findings,
  };
}

function mapFinding(
  raw: ReviewFindingDraft,
  objectByAlias: Map<string, ReviewContext["objects"][number]>,
  relationByAlias: Map<string, ReviewContext["relations"][number]>,
): Omit<ThinkingReviewFinding, "key"> | null {
  const allowed = ALLOWED_TARGET_KINDS[raw.kind];
  const targets: ReviewTarget[] = [];
  const targetKeys = new Set<string>();

  for (const target of raw.targets) {
    if (!allowed.includes(target.kind)) return null;
    if (target.kind === "object") {
      const object = objectByAlias.get(target.alias);
      if (!object) return null;
      const mapped: ReviewTarget = {
        kind: "object",
        objectId: object.objectId,
        revision: object.revision,
        type: object.type,
        title: object.title,
      };
      const key = targetKey(mapped);
      if (!targetKeys.has(key)) {
        targetKeys.add(key);
        targets.push(mapped);
      }
    } else {
      const relation = relationByAlias.get(target.alias);
      if (!relation) return null;
      const source = objectByAlias.get(relation.sourceAlias);
      const targetObject = objectByAlias.get(relation.targetAlias);
      if (!source || !targetObject) return null;
      const mapped: ReviewTarget = {
        kind: "relation",
        relationId: relation.relationId,
        revision: relation.revision,
        sourceObjectId: source.objectId,
        targetObjectId: targetObject.objectId,
        sourceTitle: source.title,
        targetTitle: targetObject.title,
        type: relation.type,
      };
      const key = targetKey(mapped);
      if (!targetKeys.has(key)) {
        targetKeys.add(key);
        targets.push(mapped);
      }
    }
  }

  if (targets.length === 0) return null;
  return {
    kind: raw.kind,
    targets,
    explanation: raw.explanation,
    ...(raw.suggestedAction !== undefined
      ? { suggestedAction: raw.suggestedAction }
      : {}),
  };
}
