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
  const items = dedupeItems(input.extraction.items);
  if (items.length === 0) {
    throw new Error("Extraction contains no usable objects");
  }

  const operations: AIProposalDraft["operations"] = [];
  const refs: string[] = [];

  for (const [index, item] of items.entries()) {
    const ref = `item_${index + 1}`;
    refs.push(ref);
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
    if (
      relation.sourceIndex < 0 ||
      relation.targetIndex < 0 ||
      relation.sourceIndex >= items.length ||
      relation.targetIndex >= items.length ||
      relation.sourceIndex === relation.targetIndex
    ) {
      continue;
    }
    const sourceRef = refs[relation.sourceIndex];
    const targetRef = refs[relation.targetIndex];
    if (!sourceRef || !targetRef) continue;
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

function dedupeItems(items: ObjectExtractionItem[]): ObjectExtractionItem[] {
  const seen = new Set<string>();
  const out: ObjectExtractionItem[] = [];
  for (const item of items) {
    const key = `${item.type}\u0000${item.title}\u0000${item.body}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out.slice(0, 6);
}
