import type {
  AIProposalDraft,
  AIProposalOperation,
  BoardSnapshot,
  KnowledgeObjectType,
} from "@thinking/core";

export interface ProposalLookup {
  createdObjectTitles: Map<string, string>;
  createdSectionTitles: Map<string, string>;
  existingObjectTitles: Map<string, string>;
  existingObjectTypes: Map<string, KnowledgeObjectType>;
  existingSectionTitles: Map<string, string>;
}

export interface GroupedProposalOperations {
  newObjects: AIProposalOperation[];
  objectUpdates: AIProposalOperation[];
  relations: AIProposalOperation[];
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

  return lookup;
}

export function groupProposalOperations(
  operations: AIProposalOperation[],
): GroupedProposalOperations {
  return {
    newObjects: operations.filter((op) => op.type === "create_object"),
    objectUpdates: operations.filter((op) => op.type === "update_object"),
    relations: operations.filter((op) => op.type === "create_relation"),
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
