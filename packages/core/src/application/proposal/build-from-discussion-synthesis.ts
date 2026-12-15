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
import type { RevisitCondition } from "../../domain/knowledge/types.js";
import type { RelationExtractionEndpoint } from "../../contracts/schemas/extraction.js";

export interface BuildDiscussionSynthesisInput {
  extraction: DiscussionSynthesisExtraction;
  discussionId: string;
  messages: ReadonlyArray<{ messageId: MessageId }>;
  existingObjects?: ReadonlyArray<{
    objectId: string;
    type?: DiscussionSynthesisItem["type"];
    title?: string;
    body?: string;
    annotationTexts?: string[];
  }>;
  /** Optional revisit metadata keyed by extraction item index. */
  revisitsByIndex?: Readonly<Record<number, RevisitCondition>>;
  /** Defaults to true for backward compatibility; UI defaults to opt-in. */
  includeOpenQuestionCards?: boolean;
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
  const existingByKey = buildExistingKeyMap(input.existingObjects);
  const { newItems, refByIndex } = mapItems(
    input.extraction.items,
    existingByKey,
  );
  const existingById = new Map(
    (input.existingObjects ?? []).map((object) => [
      object.objectId,
      object,
    ]),
  );
  const operations: AIProposalDraft["operations"] = [];
  const operationSources: Record<string, KnowledgeSource[]> = {};
  const keptRefs = new Set<string>();
  const openQuestionTexts: string[] = [];
  let createdCount = 0;
  const includeOpenQuestionCards = input.includeOpenQuestionCards !== false;

  for (const mapped of newItems) {
    const { item, originalIndex, ref } = mapped;
    const sources = resolveSources(
      input.extraction.items[originalIndex]!.sourceMessageIndexes,
      input,
    );
    if (sources.length === 0) continue;
    createdCount += 1;
    keptRefs.add(ref.ref);
    const createOpId = `create_${createdCount}`;
    const revisit = input.revisitsByIndex?.[originalIndex];
    operations.push({
      opId: createOpId,
      type: "create_object",
      ref: ref.ref,
      object: {
        type: item.type,
        title: item.title,
        body: item.body,
        ...(revisit ? { revisit } : {}),
      },
    });
    operationSources[createOpId] = sources;
    operations.push({
      opId: `place_${createdCount}`,
      type: "place_object",
      object: { kind: "new", ref: ref.ref },
    });
  }

  const seenSupplements = new Set<string>();
  let supplementCount = 0;
  for (const [index, item] of input.extraction.items.entries()) {
    const mapping = refByIndex[index];
    if (!mapping || mapping.kind !== "existing") continue;
    const existing = existingById.get(mapping.objectId);
    if (!existing) continue;
    const text = item.body.trim();
    const normalized = normalizeText(text);
    if (!normalized) continue;
    const existingBody = normalizeText(existing.body ?? "");
    if (existingBody === normalized) continue;
    if (existingBody && existingBody.includes(normalized)) continue;
    if (
      (existing.annotationTexts ?? []).some(
        (annotation) => normalizeText(annotation) === normalized,
      )
    ) {
      continue;
    }
    const key = `${mapping.objectId}\u0000${normalized}`;
    if (seenSupplements.has(key)) continue;
    const sources = resolveSources(item.sourceMessageIndexes, input);
    if (sources.length === 0) continue;
    seenSupplements.add(key);
    supplementCount += 1;
    const opId = `supplement_${supplementCount}`;
    operations.push({
      opId,
      type: "append_object_annotation",
      target: { kind: "existing", objectId: mapping.objectId },
      text: text.slice(0, 4000),
    });
    operationSources[opId] = sources;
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
    newItems.map(({ item }) => normalizeTitle(item.title)),
  );
  for (const existing of input.existingObjects ?? []) {
    if (existing.type === "question" && existing.title) {
      seenQuestions.add(normalizeTitle(existing.title));
    }
  }
  let questionCount = 0;
  for (const question of input.extraction.openQuestions) {
    const normalized = normalizeTitle(question.text);
    if (!normalized || seenQuestions.has(normalized)) continue;
    const sources = resolveSources(question.sourceMessageIndexes, input);
    if (sources.length === 0) continue;
    seenQuestions.add(normalized);
    openQuestionTexts.push(question.text.trim());
    if (!includeOpenQuestionCards) continue;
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
      ...(openQuestionTexts.length > 0
        ? { openQuestions: openQuestionTexts }
        : {}),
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
  refByIndex: (ResolvedObjectRef | null)[],
  keptRefs: ReadonlySet<string>,
  existingObjects: BuildDiscussionSynthesisInput["existingObjects"],
): ResolvedObjectRef | null {
  if (endpoint.kind === "extracted") {
    const ref = refByIndex[endpoint.index];
    if (!ref) return null;
    if (ref.kind === "existing") return ref;
    return keptRefs.has(ref.ref) ? ref : null;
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
  return {
    title: text.length <= 160 ? text : text.slice(0, 160).trimEnd(),
    // Cards render the body. Keep the full question visible even when the
    // title already fits, instead of producing a blank question card.
    body: text,
  };
}

function normalizeTitle(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

interface MappedItem {
  item: DiscussionSynthesisItem;
  originalIndex: number;
  ref: { kind: "new"; ref: string };
}

function buildExistingKeyMap(
  existingObjects: BuildDiscussionSynthesisInput["existingObjects"],
): Map<string, string> {
  const map = new Map<string, string>();
  for (const object of existingObjects ?? []) {
    if (!object.type || !object.title) continue;
    map.set(
      `${object.type}\u0000${normalizeTitle(object.title)}`,
      object.objectId,
    );
  }
  return map;
}

/**
 * Map extracted items to either an existing object (same type and normalized
 * title) or a new ref. Duplicate extracted items share the first mapping.
 */
function mapItems(
  items: DiscussionSynthesisItem[],
  existingByKey: ReadonlyMap<string, string>,
): {
  newItems: MappedItem[];
  refByIndex: (ResolvedObjectRef | null)[];
} {
  const refByIndex: (ResolvedObjectRef | null)[] = [];
  const newItems: MappedItem[] = [];
  const refByExtractedKey = new Map<string, ResolvedObjectRef>();
  for (const [index, item] of items.entries()) {
    const existingObjectId = existingByKey.get(
      `${item.type}\u0000${normalizeTitle(item.title)}`,
    );
    if (existingObjectId) {
      refByIndex[index] = { kind: "existing", objectId: existingObjectId };
      continue;
    }
    const extractedKey = `${item.type}\u0000${item.title}\u0000${item.body}`;
    const seen = refByExtractedKey.get(extractedKey);
    if (seen) {
      refByIndex[index] = seen;
      continue;
    }
    const ref = { kind: "new" as const, ref: `item_${newItems.length + 1}` };
    refByExtractedKey.set(extractedKey, ref);
    refByIndex[index] = ref;
    newItems.push({ item, originalIndex: index, ref });
  }
  return { newItems, refByIndex };
}
