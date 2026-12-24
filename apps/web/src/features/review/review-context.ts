import {
  activeObjectAnnotations,
  knowledgeObjectsOf,
  knowledgeRelationsOf,
  resolveObjectDetails,
  type BoardSnapshot,
  type RelationType,
  type ReviewContext,
  type ReviewObjectContext,
  type ReviewRelationContext,
} from "@thinking/core";

export type ReviewScopeKind = "selection" | "inquiry";

const MAX_OBJECTS = 24;
const MAX_RELATIONS = 40;
const MAX_BODY_EXCERPT = 1000;
const MAX_SELECTION_ROOTS = 12;
const MAX_INQUIRY_ROOTS = 3;
const MAX_HOPS = 2;

const PRIMARY_RELATIONS: ReadonlySet<RelationType> = new Set([
  "supports",
  "contradicts",
  "depends_on",
  "part_of",
]);

function excerpt(text: string, max = MAX_BODY_EXCERPT): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max)}…`;
}

function relationPriority(type: RelationType): number {
  return PRIMARY_RELATIONS.has(type) ? 0 : 1;
}

/**
 * Build a bounded, alias-based review context.
 *
 * Selection: selected roots + one hop.
 * Inquiry: roots + up to two hops, preferring semantic relations over
 * generic `related_to`. Relation direction is preserved in the payload.
 */
export function buildReviewContext(
  snapshot: BoardSnapshot,
  selectedObjectIds: string[],
  scopeKind: ReviewScopeKind,
): ReviewContext | null {
  const boardObjectIds = new Set(
    snapshot.placements.map((item) => item.object.id),
  );
  const objectById = new Map(
    knowledgeObjectsOf(snapshot).map((item) => [item.id, item]),
  );
  const relationById = knowledgeRelationsOf(snapshot).filter(
    (relation) =>
      objectById.has(relation.sourceObjectId) &&
      objectById.has(relation.targetObjectId),
  );
  const incident = new Map<string, typeof relationById>();
  for (const relation of relationById) {
    const source = incident.get(relation.sourceObjectId) ?? [];
    source.push(relation);
    incident.set(relation.sourceObjectId, source);
    const target = incident.get(relation.targetObjectId) ?? [];
    target.push(relation);
    incident.set(relation.targetObjectId, target);
  }

  const rootLimit =
    scopeKind === "inquiry" ? MAX_INQUIRY_ROOTS : MAX_SELECTION_ROOTS;
  const roots = [...new Set(selectedObjectIds)]
    .filter((id) => boardObjectIds.has(id))
    .slice(0, rootLimit);
  if (roots.length === 0) return null;

  const maxDepth = scopeKind === "inquiry" ? MAX_HOPS : 1;
  const includedOrder = [...roots];
  const included = new Set(roots);
  const depthByObject = new Map(roots.map((id) => [id, 0]));
  const queue = [...roots];

  while (queue.length > 0 && includedOrder.length < MAX_OBJECTS) {
    const current = queue.shift()!;
    const depth = depthByObject.get(current) ?? 0;
    if (depth >= maxDepth) continue;
    const neighbors = [...(incident.get(current) ?? [])].sort(
      (a, b) => relationPriority(a.type) - relationPriority(b.type),
    );
    for (const relation of neighbors) {
      if (includedOrder.length >= MAX_OBJECTS) break;
      const next =
        relation.sourceObjectId === current
          ? relation.targetObjectId
          : relation.sourceObjectId;
      if (included.has(next)) continue;
      included.add(next);
      includedOrder.push(next);
      depthByObject.set(next, depth + 1);
      queue.push(next);
    }
  }

  const objects: ReviewObjectContext[] = includedOrder.map(
    (objectId, index) => {
      const object = objectById.get(objectId)!;
      return {
        alias: `O${index + 1}`,
        objectId: object.id,
        revision: object.revision,
        type: object.type,
        title: object.title,
        bodyExcerpt: excerpt(object.body.text),
        details: resolveObjectDetails(object.type, object.details),
        origin: object.origin,
        annotations: activeObjectAnnotations(object)
          .slice(-3)
          .map((annotation) => ({
            text: excerpt(annotation.text, 500),
            origin: annotation.origin,
            createdAt: annotation.createdAt,
            ...(annotation.editedAt !== undefined
              ? { editedAt: annotation.editedAt }
              : {}),
          })),
      };
    },
  );
  const aliasByObject = new Map(
    objects.map((object) => [object.objectId, object.alias]),
  );

  const includedRelations = relationById
    .filter(
      (relation) =>
        aliasByObject.has(relation.sourceObjectId) &&
        aliasByObject.has(relation.targetObjectId),
    )
    .sort((a, b) => relationPriority(a.type) - relationPriority(b.type))
    .slice(0, MAX_RELATIONS);

  const relations: ReviewRelationContext[] = includedRelations.map(
    (relation, index) => ({
      alias: `R${index + 1}`,
      relationId: relation.id,
      revision: relation.revision,
      sourceAlias: aliasByObject.get(relation.sourceObjectId)!,
      targetAlias: aliasByObject.get(relation.targetObjectId)!,
      type: relation.type,
      ...(relation.statement !== undefined
        ? { statement: relation.statement }
        : {}),
      reviewStatus: relation.reviewStatus,
      origin: relation.origin,
    }),
  );

  return {
    board: {
      id: snapshot.board.id,
      title: snapshot.board.title,
      revision: snapshot.board.revision,
    },
    scope:
      scopeKind === "inquiry"
        ? { kind: "inquiry", rootObjectIds: roots }
        : { kind: "selection", objectIds: roots },
    objects,
    relations,
  };
}
