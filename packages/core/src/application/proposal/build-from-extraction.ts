import type { AIProposalDraft } from "../../contracts/schemas/proposal.js";
import type {
  ObjectExtraction,
  ObjectExtractionItem,
  RelationExtraction,
} from "../../contracts/schemas/extraction.js";

export interface BuildExtractionProposalInput {
  extraction: ObjectExtraction;
  relations?: RelationExtraction | null;
  summary: string;
  response?: string;
}

/**
 * Programmatic conversion from a small extraction result to the existing
 * proposal format. The model never creates ids, refs, placements, or
 * dependencies.
 */
export function buildProposalFromExtraction(
  input: BuildExtractionProposalInput,
): AIProposalDraft {
  const { items, refByIndex } = dedupeItems(input.extraction.items);
  if (items.length === 0) {
    throw new Error("Extraction contains no usable objects");
  }

  const operations: AIProposalDraft["operations"] = [];

  for (const [index, item] of items.entries()) {
    const ref = `item_${index + 1}`;
    operations.push({
      opId: `create_${index + 1}`,
      type: "create_object",
      ref,
      object: {
        type: item.type,
        title: item.title,
        body: item.body,
      },
    });
    operations.push({
      opId: `place_${index + 1}`,
      type: "place_object",
      object: { kind: "new", ref },
    });
  }

  const seenRelations = new Set<string>();
  for (const relation of input.relations?.relations ?? []) {
    const sourceRef = refByIndex[relation.sourceIndex];
    const targetRef = refByIndex[relation.targetIndex];
    if (!sourceRef || !targetRef || sourceRef === targetRef) continue;
    const key = `${sourceRef}|${targetRef}|${relation.type}`;
    if (seenRelations.has(key)) continue;
    seenRelations.add(key);
    operations.push({
      opId: `relation_${seenRelations.size}`,
      type: "create_relation",
      source: { kind: "new", ref: sourceRef },
      target: { kind: "new", ref: targetRef },
      relationType: relation.type,
      ...(relation.statement !== undefined
        ? { statement: relation.statement }
        : {}),
    });
  }

  if (operations.length > 30) {
    throw new Error("Extraction produces too many proposal operations");
  }

  return {
    schemaVersion: 1,
    summary: input.summary,
    response: input.response ?? "",
    operations,
  };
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
