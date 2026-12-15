import type { AIProposalDraft } from "../../contracts/schemas/proposal.js";
import type { KnowledgeSource } from "../../domain/common/types.js";
import type {
  ObjectExtraction,
  ObjectExtractionItem,
  ObjectUpdateExtraction,
  RelationExtraction,
  RelationExtractionEndpoint,
} from "../../contracts/schemas/extraction.js";

export interface BuildExtractionProposalInput {
  extraction: ObjectExtraction;
  relations?: RelationExtraction | null;
  /** Existing objects referenced by relation indices, in request order. */
  existingObjects?: ReadonlyArray<{ objectId: string }>;
  updates?: ObjectUpdateExtraction | null;
  /** Selected objects referenced by update indices, in request order. */
  updateTargets?: ReadonlyArray<{ objectId: string }>;
  summary: string;
  response?: string;
  /** Operation-level provenance for every mutating operation. */
  sources?: KnowledgeSource[];
}

export interface ExtractionProposalBuildResult {
  draft: AIProposalDraft;
  operationSources: Record<string, KnowledgeSource[]>;
}

type ResolvedObjectRef =
  | { kind: "new"; ref: string }
  | { kind: "existing"; objectId: string };

/**
 * Programmatic conversion from a small extraction result to the existing
 * proposal format. The model never creates ids, refs, placements, or
 * dependencies.
 */
export function buildProposalFromExtraction(
  input: BuildExtractionProposalInput,
): ExtractionProposalBuildResult {
  const { items, refByIndex } = dedupeItems(input.extraction.items);
  if (items.length === 0) {
    throw new Error("Extraction contains no usable objects");
  }

  const operations: AIProposalDraft["operations"] = [];
  const operationSources: Record<string, KnowledgeSource[]> = {};
  const sources =
    input.sources && input.sources.length > 0
      ? input.sources
      : undefined;
  const addSources = (opId: string) => {
    if (sources) operationSources[opId] = sources;
  };

  for (const [index, item] of items.entries()) {
    const ref = `item_${index + 1}`;
    const createOpId = `create_${index + 1}`;
    operations.push({
      opId: createOpId,
      type: "create_object",
      ref,
      object: {
        type: item.type,
        title: item.title,
        body: item.body,
      },
    });
    addSources(createOpId);
    operations.push({
      opId: `place_${index + 1}`,
      type: "place_object",
      object: { kind: "new", ref },
    });
  }

  const seenRelations = new Set<string>();
  for (const relation of input.relations?.relations ?? []) {
    const source = resolveRelationEndpoint(
      relation.source,
      refByIndex,
      input.existingObjects,
    );
    const target = resolveRelationEndpoint(
      relation.target,
      refByIndex,
      input.existingObjects,
    );
    if (!source || !target) continue;
    // Captures may connect to the existing graph, but must not rewrite it.
    if (source.kind === "existing" && target.kind === "existing") continue;
    if (sameEndpoint(source, target)) continue;
    const key = `${endpointKey(source)}|${endpointKey(target)}|${relation.type}`;
    if (seenRelations.has(key)) continue;
    seenRelations.add(key);
    const opId = `relation_${seenRelations.size}`;
    operations.push({
      opId,
      type: "create_relation",
      source,
      target,
      relationType: relation.type,
      ...(relation.statement !== undefined
        ? { statement: relation.statement }
        : {}),
    });
    addSources(opId);
  }

  const seenAnnotations = new Set<string>();
  for (const update of input.updates?.updates ?? []) {
    const objectId = input.updateTargets?.[update.objectIndex]?.objectId;
    if (!objectId) continue;
    const text = update.annotation.trim();
    if (!text) continue;
    const key = `${objectId}\u0000${text}`;
    if (seenAnnotations.has(key)) continue;
    seenAnnotations.add(key);
    const opId = `annotation_${seenAnnotations.size}`;
    operations.push({
      opId,
      type: "append_object_annotation",
      target: { kind: "existing", objectId },
      text,
      ...(update.reason !== undefined
        ? { rationale: update.reason }
        : {}),
    });
    addSources(opId);
  }

  if (operations.length > 30) {
    throw new Error("Extraction produces too many proposal operations");
  }

  return {
    draft: {
      schemaVersion: 1,
      summary: input.summary,
      response: input.response ?? "",
      operations,
    },
    operationSources,
  };
}

function resolveRelationEndpoint(
  endpoint: RelationExtractionEndpoint,
  refByIndex: (string | null)[],
  existingObjects: ReadonlyArray<{ objectId: string }> | undefined,
): ResolvedObjectRef | null {
  if (endpoint.kind === "extracted") {
    const ref = refByIndex[endpoint.index];
    return ref ? { kind: "new", ref } : null;
  }
  const objectId = existingObjects?.[endpoint.index]?.objectId;
  return objectId ? { kind: "existing", objectId } : null;
}

function sameEndpoint(a: ResolvedObjectRef, b: ResolvedObjectRef): boolean {
  if (a.kind === "new" && b.kind === "new") return a.ref === b.ref;
  if (a.kind === "existing" && b.kind === "existing") {
    return a.objectId === b.objectId;
  }
  return false;
}

function endpointKey(endpoint: ResolvedObjectRef): string {
  return endpoint.kind === "new"
    ? `new:${endpoint.ref}`
    : `existing:${endpoint.objectId}`;
}

function dedupeItems(items: ObjectExtractionItem[]): {
  items: ObjectExtractionItem[];
  /** Maps each original extraction index to its kept ref (duplicates included). */
  refByIndex: (string | null)[];
} {
  const refByKey = new Map<string, string>();
  const out: ObjectExtractionItem[] = [];
  const refByIndex: (string | null)[] = [];
  for (const [index, item] of items.entries()) {
    const key = `${item.type}\u0000${item.title}\u0000${item.body}`;
    const existing = refByKey.get(key);
    if (existing) {
      refByIndex[index] = existing;
      continue;
    }
    const ref = `item_${out.length + 1}`;
    refByKey.set(key, ref);
    refByIndex[index] = ref;
    out.push(item);
  }
  return { items: out, refByIndex };
}
