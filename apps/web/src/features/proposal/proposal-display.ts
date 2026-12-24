import type {
  AIProposalDraft,
  AIProposalOperation,
  AIProposalRecord,
  BoardSnapshot,
  KnowledgeObjectType,
  RelationReviewStatus,
  RelationType,
} from "@thinking/core";

export interface ExistingRelationInfo {
  sourceObjectId: string;
  targetObjectId: string;
  type: RelationType;
  reviewStatus: RelationReviewStatus;
  statement?: string;
}

export interface ProposalLookup {
  createdObjectTitles: Map<string, string>;
  createdSectionTitles: Map<string, string>;
  existingObjectTitles: Map<string, string>;
  existingObjectTypes: Map<string, KnowledgeObjectType>;
  existingSectionTitles: Map<string, string>;
  existingRelations: Map<string, ExistingRelationInfo>;
}

export interface GroupedProposalOperations {
  newObjects: AIProposalOperation[];
  objectUpdates: AIProposalOperation[];
  objectAnnotations: AIProposalOperation[];
  objectReclassifications: AIProposalOperation[];
  relations: AIProposalOperation[];
  relationUpdates: AIProposalOperation[];
  layout: AIProposalOperation[];
}

export function buildProposalLookup(
  draft: AIProposalDraft,
  snapshot: BoardSnapshot | null | undefined,
): ProposalLookup {
  const lookup: ProposalLookup = {
    createdObjectTitles: new Map(),
    createdSectionTitles: new Map(),
    existingObjectTitles: new Map(),
    existingObjectTypes: new Map(),
    existingSectionTitles: new Map(),
    existingRelations: new Map(),
  };

  for (const op of draft.operations) {
    if (op.type === "create_object") {
      lookup.createdObjectTitles.set(op.ref, op.object.title);
    } else if (op.type === "create_section") {
      lookup.createdSectionTitles.set(op.ref, op.title);
    }
  }

  for (const item of snapshot?.placements ?? []) {
    lookup.existingObjectTitles.set(item.object.id, item.object.title);
    lookup.existingObjectTypes.set(item.object.id, item.object.type);
  }
  for (const section of snapshot?.sections ?? []) {
    lookup.existingSectionTitles.set(section.id, section.title);
  }
  for (const relation of snapshot?.relations ?? []) {
    lookup.existingRelations.set(relation.id, {
      sourceObjectId: relation.sourceObjectId,
      targetObjectId: relation.targetObjectId,
      type: relation.type,
      reviewStatus: relation.reviewStatus,
      ...(relation.statement !== undefined
        ? { statement: relation.statement }
        : {}),
    });
  }

  return lookup;
}

export function groupProposalOperations(
  operations: AIProposalOperation[],
): GroupedProposalOperations {
  return {
    newObjects: operations.filter((op) => op.type === "create_object"),
    objectUpdates: operations.filter((op) => op.type === "update_object"),
    objectAnnotations: operations.filter(
      (op) => op.type === "append_object_annotation",
    ),
    objectReclassifications: operations.filter(
      (op) => op.type === "reclassify_object",
    ),
    relations: operations.filter((op) => op.type === "create_relation"),
    relationUpdates: operations.filter((op) => op.type === "update_relation"),
    layout: operations.filter(
      (op) => op.type === "create_section" || op.type === "place_object",
    ),
  };
}

export function resolveObjectRefTitle(
  ref: { kind: "existing"; objectId: string } | { kind: "new"; ref: string },
  lookup: ProposalLookup,
): string {
  if (ref.kind === "existing") {
    return (
      lookup.existingObjectTitles.get(ref.objectId) ??
      `Object ${ref.objectId.slice(0, 8)}`
    );
  }
  return lookup.createdObjectTitles.get(ref.ref) ?? ref.ref;
}

export function resolveSectionRefTitle(
  ref: { kind: "existing"; sectionId: string } | { kind: "new"; ref: string },
  lookup: ProposalLookup,
): string {
  if (ref.kind === "existing") {
    return (
      lookup.existingSectionTitles.get(ref.sectionId) ??
      `Section ${ref.sectionId.slice(0, 8)}`
    );
  }
  return lookup.createdSectionTitles.get(ref.ref) ?? ref.ref;
}

export interface AppliedProposalObject {
  objectId: string;
  title: string;
  change: "created" | "updated";
}

/**
 * Resolve the current objects touched by applied Proposal operations so a
 * resolved Proposal remains a navigable entry point after Apply.
 */
export function resolveAppliedProposalObjects(
  proposal: AIProposalRecord,
  lookup: ProposalLookup,
): AppliedProposalObject[] {
  const states = new Map(
    proposal.operationStates.map((state) => [state.opId, state]),
  );
  const seen = new Set<string>();
  const result: AppliedProposalObject[] = [];
  for (const op of proposal.draft.operations) {
    const state = states.get(op.opId);
    if (state?.status !== "applied") continue;
    let objectId: string | undefined;
    let fallbackTitle: string | undefined;
    let change: AppliedProposalObject["change"] = "updated";
    if (op.type === "create_object") {
      objectId = state.resolvedObjectId ?? state.resolvedEntityId;
      fallbackTitle = op.object.title;
      change = "created";
    } else if (
      op.type === "update_object" ||
      op.type === "reclassify_object" ||
      op.type === "append_object_annotation"
    ) {
      objectId = op.target.objectId;
    } else {
      continue;
    }
    if (!objectId || seen.has(objectId)) continue;
    seen.add(objectId);
    result.push({
      objectId,
      title:
        lookup.existingObjectTitles.get(objectId) ??
        fallbackTitle ??
        `Object ${objectId.slice(0, 8)}`,
      change,
    });
  }
  return result;
}

export function describeObjectUpdate(
  op: Extract<AIProposalOperation, { type: "update_object" }>,
  lookup: ProposalLookup,
): {
  currentTitle: string;
  currentType: KnowledgeObjectType | null;
  changedFields: Array<"title" | "body" | "tags" | "details">;
  nextTitle?: string;
} {
  const objectId = op.target.objectId;
  const changedFields: Array<"title" | "body" | "tags" | "details"> = [];
  if (op.patch.title !== undefined) changedFields.push("title");
  if (op.patch.body !== undefined) changedFields.push("body");
  if (op.patch.tags !== undefined) changedFields.push("tags");
  if (op.patch.details !== undefined) changedFields.push("details");

  return {
    currentTitle:
      lookup.existingObjectTitles.get(objectId) ??
      `Object ${objectId.slice(0, 8)}`,
    currentType: lookup.existingObjectTypes.get(objectId) ?? null,
    changedFields,
    ...(op.patch.title !== undefined ? { nextTitle: op.patch.title } : {}),
  };
}

export function describeObjectAnnotation(
  op: Extract<AIProposalOperation, { type: "append_object_annotation" }>,
  lookup: ProposalLookup,
): {
  title: string;
  text: string;
} {
  return {
    title:
      lookup.existingObjectTitles.get(op.target.objectId) ??
      `Object ${op.target.objectId.slice(0, 8)}`,
    text: op.text,
  };
}

export function describeReclassification(
  op: Extract<AIProposalOperation, { type: "reclassify_object" }>,
  lookup: ProposalLookup,
): {
  title: string;
  currentType: KnowledgeObjectType | null;
  nextType: KnowledgeObjectType;
} {
  return {
    title:
      lookup.existingObjectTitles.get(op.target.objectId) ??
      `Object ${op.target.objectId.slice(0, 8)}`,
    currentType:
      lookup.existingObjectTypes.get(op.target.objectId) ?? null,
    nextType: op.targetType,
  };
}

export function describeRelationUpdate(
  op: Extract<AIProposalOperation, { type: "update_relation" }>,
  lookup: ProposalLookup,
): {
  sourceTitle: string;
  targetTitle: string;
  currentType: RelationType | null;
  currentReviewStatus: RelationReviewStatus | null;
  changedFields: Array<"type" | "statement" | "reviewStatus">;
  nextType?: RelationType;
  nextReviewStatus?: RelationReviewStatus;
} {
  const relation = lookup.existingRelations.get(op.target.relationId);
  const changedFields: Array<"type" | "statement" | "reviewStatus"> = [];
  if (op.patch.type !== undefined) changedFields.push("type");
  if (op.patch.statement !== undefined) changedFields.push("statement");
  if (op.patch.reviewStatus !== undefined) changedFields.push("reviewStatus");

  return {
    sourceTitle: relation
      ? (lookup.existingObjectTitles.get(relation.sourceObjectId) ??
        `Object ${relation.sourceObjectId.slice(0, 8)}`)
      : `Relation ${op.target.relationId.slice(0, 8)}`,
    targetTitle: relation
      ? (lookup.existingObjectTitles.get(relation.targetObjectId) ??
        `Object ${relation.targetObjectId.slice(0, 8)}`)
      : "",
    currentType: relation?.type ?? null,
    currentReviewStatus: relation?.reviewStatus ?? null,
    changedFields,
    ...(op.patch.type !== undefined ? { nextType: op.patch.type } : {}),
    ...(op.patch.reviewStatus !== undefined
      ? { nextReviewStatus: op.patch.reviewStatus }
      : {}),
  };
}
