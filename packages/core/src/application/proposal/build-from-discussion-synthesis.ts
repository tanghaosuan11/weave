import type { AIProposalDraft } from "../../contracts/schemas/proposal.js";
import type {
  DiscussionSynthesisExtraction,
  DiscussionSynthesisItem,
  DiscussionSynthesisOpenQuestion,
} from "../../contracts/schemas/discussion-synthesis.js";
import type {
  KnowledgeSource,
  MessageId,
} from "../../domain/common/types.js";
import type { RelationExtractionEndpoint } from "../../contracts/schemas/extraction.js";

export interface BuildDiscussionSynthesisInput {
  extraction: DiscussionSynthesisExtraction;
  discussionId: string;
  messages: ReadonlyArray<{ messageId: MessageId }>;
  existingObjects?: ReadonlyArray<{ objectId: string }>;
  summary: string;
}

export interface DiscussionSynthesisProposal {
  draft: AIProposalDraft;
  operationSources: Record<string, KnowledgeSource[]>;
}

type ResolvedObjectRef =
  | { kind: "new"; ref: string }
  | { kind: "existing"; objectId: string };

/**
 * Convert a discussion synthesis extraction into the existing proposal
 * format. Message indices are mapped to real IDs here; the model never sees
 * or generates ids.
 */
export function buildProposalFromDiscussionSynthesis(
  input: BuildDiscussionSynthesisInput,
): DiscussionSynthesisProposal {
  const { items, refByIndex } = dedupeItems(input.extraction.items);
  const operations: AIProposalDraft["operations"] = [];
  const operationSources: Record<string, KnowledgeSource[]> = {};
  const keptRefs = new Set<string>();

  for (const [index, item] of items.entries()) {
    const originalIndex = findOriginalIndex(
      input.extraction.items,
      item,
      index,
    );
    const sources = resolveSources(
      input.extraction.items[originalIndex]!.sourceMessageIndexes,
      input,
    );
    if (sources.length === 0) continue;
    const ref = `item_${index + 1}`;
    keptRefs.add(ref);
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
    operationSources[createOpId] = sources;
    operations.push({
      opId: `place_${index + 1}`,
      type: "place_object",
      object: { kind: "new", ref },
    });
  }

  const seenRelations = new Set<string>();
  for (const relation of input.extraction.relations) {
    const source = resolveEndpoint(
      relation.source,
      refByIndex,
      keptRefs,
      input.existingObjects,
    );
    const target = resolveEndpoint(
      relation.target,
      refByIndex,
      keptRefs,
      input.existingObjects,
    );
    if (!source || !target) continue;
    if (source.kind === "existing" && target.kind === "existing") continue;
    if (sameEndpoint(source, target)) continue;
    const sources = resolveSources(relation.sourceMessageIndexes, input);
    if (sources.length === 0) continue;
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
    operationSources[opId] = sources;
  }

  const seenQuestions = new Set(
    items.map((item) => normalizeTitle(item.title)),
  );
  let questionCount = 0;
  for (const question of input.extraction.openQuestions) {
    const normalized = normalizeTitle(question.text);
    if (!normalized || seenQuestions.has(normalized)) continue;
    const sources = resolveSources(question.sourceMessageIndexes, input);
    if (sources.length === 0) continue;
    seenQuestions.add(normalized);
    questionCount += 1;
    const ref = `question_${questionCount}`;
    const createOpId = `question_create_${questionCount}`;
    const { title, body } = questionFields(question);
    operations.push({
      opId: createOpId,
      type: "create_object",
      ref,
      object: { type: "question", title, body },
    });
    operationSources[createOpId] = sources;
    operations.push({
      opId: `question_place_${questionCount}`,
      type: "place_object",
      object: { kind: "new", ref },
    });
  }

  if (operations.length === 0) {
    throw new Error("Discussion synthesis contains no usable knowledge");
  }
  if (operations.length > 30) {
    throw new Error("Discussion synthesis produces too many operations");
  }

  return {
    draft: {
      schemaVersion: 1,
      summary: input.summary,
      response: "",
      operations,
    },
    operationSources,
  };
}

function resolveSources(
  indexes: number[],
  input: BuildDiscussionSynthesisInput,
): KnowledgeSource[] {
  const seen = new Set<string>();
  const sources: KnowledgeSource[] = [];
  for (const index of indexes) {
    const message = input.messages[index];
    if (!message || seen.has(message.messageId)) continue;
    seen.add(message.messageId);
    sources.push({
      kind: "discussion_message",
      discussionId: input.discussionId,
      messageId: message.messageId,
    });
  }
  return sources;
}

function resolveEndpoint(
  endpoint: RelationExtractionEndpoint,
  refByIndex: (string | null)[],
  keptRefs: ReadonlySet<string>,
  existingObjects: ReadonlyArray<{ objectId: string }> | undefined,
): ResolvedObjectRef | null {
  if (endpoint.kind === "extracted") {
    const ref = refByIndex[endpoint.index];
    return ref && keptRefs.has(ref) ? { kind: "new", ref } : null;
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

function questionFields(question: DiscussionSynthesisOpenQuestion): {
  title: string;
  body: string;
} {
  const text = question.text.trim();
  if (text.length <= 160) return { title: text, body: "" };
  return { title: text.slice(0, 160).trimEnd(), body: text };
}

function normalizeTitle(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

function dedupeItems(items: DiscussionSynthesisItem[]): {
  items: DiscussionSynthesisItem[];
  refByIndex: (string | null)[];
} {
  const refByKey = new Map<string, string>();
  const out: DiscussionSynthesisItem[] = [];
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

/**
 * `dedupeItems` returns unique items, so find the first original item matching
 * this content. Source indexes live on the original extraction entries.
 */
function findOriginalIndex(
  items: DiscussionSynthesisItem[],
  item: DiscussionSynthesisItem,
  fallback: number,
): number {
  const index = items.findIndex(
    (candidate) =>
      candidate.type === item.type &&
      candidate.title === item.title &&
      candidate.body === item.body,
  );
  return index >= 0 ? index : fallback;
}
