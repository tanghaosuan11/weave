import type {
  Actor,
  EntityBase,
  Id,
  KnowledgeSource,
  ProposalGeneration,
  ProposalId,
  Revision,
  Timestamp,
} from "../common/types.js";

export type KnowledgeObjectType =
  | "note"
  | "question"
  | "claim"
  | "evidence"
  | "fact"
  | "hypothesis"
  | "counterargument"
  | "conclusion";

export const KNOWLEDGE_OBJECT_TYPES: KnowledgeObjectType[] = [
  "note",
  "question",
  "claim",
  "evidence",
  "fact",
  "hypothesis",
  "counterargument",
  "conclusion",
];

export type QuestionStatus = "open" | "answered" | "parked";
export type HypothesisStatus =
  | "untested"
  | "testing"
  | "supported"
  | "refuted";
export type ConclusionStatus = "draft" | "tentative" | "settled";

export interface EvidenceDetails {
  sourceKind: "url" | "document" | "dataset" | "quote" | "other";
  sourceUrl?: string;
  sourceTitle?: string;
  author?: string;
  publishedAt?: Timestamp;
  accessedAt?: Timestamp;
  excerpt?: string;
}

export interface EmptyDetails {
  kind: "none";
}

export interface EvidenceObjectDetails {
  kind: "evidence";
  evidence: EvidenceDetails;
}

export interface QuestionDetails {
  kind: "question";
  status: QuestionStatus;
}

export interface HypothesisVerificationPlan {
  question?: string;
  method?: string;
  measures?: string[];
  supportCriteria?: string;
  refuteCriteria?: string;
}

export interface HypothesisDetails {
  kind: "hypothesis";
  status: HypothesisStatus;
  verificationPlan?: HypothesisVerificationPlan;
}

export interface ConclusionDetails {
  kind: "conclusion";
  status: ConclusionStatus;
}

export interface CounterargumentDetails {
  kind: "counterargument";
}

export type KnowledgeObjectDetails =
  | EmptyDetails
  | EvidenceObjectDetails
  | QuestionDetails
  | HypothesisDetails
  | ConclusionDetails
  | CounterargumentDetails;

export interface RevisitCondition {
  assumptions: string[];
  when?: string;
  rationale?: string;
}

export type RevisitReviewOutcome =
  | "still_valid"
  | "condition_changed"
  | "invalidated";

/** Append-only record of a completed revisit. */
export interface RevisitReview {
  id: Id;
  candidateKey: string;
  /** Object revision at the moment the review started. */
  objectRevision: Revision;
  outcome: RevisitReviewOutcome;
  note?: string;
  /** Next check date for a still-valid card; due dates resurface it. */
  nextReviewAt?: Timestamp;
  reviewedAt: Timestamp;
  reviewedBy: Actor;
}

export interface KnowledgeObjectBase<T extends KnowledgeObjectType>
  extends EntityBase {
  type: T;
  title: string;
  body: {
    format: "markdown";
    text: string;
  };
  details: KnowledgeObjectDetails;
  tags: string[];
  origin: Actor;
  /** Persistent provenance when created from discussion synthesis. */
  sources?: KnowledgeSource[];
  /** The proposal operation that created this object, when known. */
  generatedBy?: ProposalGeneration;
  /** Conditions that should bring this card back for review. */
  revisit?: RevisitCondition;
  /** Latest 20 completed revisit records, oldest first. */
  revisitReviews?: RevisitReview[];
  /**
   * Additive notes kept separate from the user-authored body. Optional for
   * legacy rows created before annotations existed.
   */
  annotations?: ObjectAnnotation[];
}

/**
 * Immutable, provenance-bearing addition to a knowledge object. The object
 * body stays user-authored; annotations are rendered separately. User edits
 * retain the original AI text, and removals are tombstones so provenance
 * survives.
 */
export interface ObjectAnnotation {
  id: Id;
  text: string;
  origin: Actor;
  proposalId?: ProposalId;
  /** The proposal operation that created this annotation. */
  generatedBy?: ProposalGeneration;
  createdAt: Timestamp;
  sources?: KnowledgeSource[];
  /** Original AI text once the user edits the annotation. */
  originalText?: string;
  editedAt?: Timestamp;
  editedBy?: Actor;
  removedAt?: Timestamp;
  removedBy?: Actor;
}

export function resolveObjectAnnotations(
  object: Pick<KnowledgeObject, "annotations">,
): ObjectAnnotation[] {
  return object.annotations ?? [];
}

export function activeObjectAnnotations(
  object: Pick<KnowledgeObject, "annotations">,
): ObjectAnnotation[] {
  return resolveObjectAnnotations(object).filter(
    (annotation) => annotation.removedAt === undefined,
  );
}

export type KnowledgeObject =
  | (KnowledgeObjectBase<"note"> & { details: EmptyDetails })
  | (KnowledgeObjectBase<"question"> & { details: QuestionDetails })
  | (KnowledgeObjectBase<"claim"> & { details: EmptyDetails })
  | (KnowledgeObjectBase<"evidence"> & { details: EvidenceObjectDetails })
  | (KnowledgeObjectBase<"fact"> & { details: EmptyDetails })
  | (KnowledgeObjectBase<"hypothesis"> & { details: HypothesisDetails })
  | (KnowledgeObjectBase<"counterargument"> & {
      details: CounterargumentDetails;
    })
  | (KnowledgeObjectBase<"conclusion"> & { details: ConclusionDetails });

export interface CreateKnowledgeObjectInput {
  type: KnowledgeObjectType;
  title: string;
  body?: string;
  tags?: string[];
  details?: KnowledgeObjectDetails;
  /** Validated discussion-message provenance when created from chat text. */
  sources?: KnowledgeSource[];
}

function detailsKindForType(
  type: KnowledgeObjectType,
): KnowledgeObjectDetails["kind"] {
  switch (type) {
    case "evidence":
      return "evidence";
    case "question":
      return "question";
    case "hypothesis":
      return "hypothesis";
    case "conclusion":
      return "conclusion";
    case "counterargument":
      return "counterargument";
    default:
      return "none";
  }
}

export function defaultDetailsForType(
  type: KnowledgeObjectType,
): KnowledgeObjectDetails {
  switch (type) {
    case "evidence":
      return {
        kind: "evidence",
        evidence: { sourceKind: "other" },
      };
    case "question":
      return { kind: "question", status: "open" };
    case "hypothesis":
      return { kind: "hypothesis", status: "untested" };
    case "conclusion":
      return { kind: "conclusion", status: "draft" };
    case "counterargument":
      return { kind: "counterargument" };
    default:
      return { kind: "none" };
  }
}

export function assertObjectDetailsMatchType(
  type: KnowledgeObjectType,
  details: KnowledgeObjectDetails,
): void {
  const expected = detailsKindForType(type);
  if (details.kind !== expected) {
    throw Object.assign(
      new Error(`${type} object requires details.kind=${expected}`),
      { code: "VALIDATION_FAILED" },
    );
  }
}

/**
 * Normalize details for create/update. Coerces legacy `none` payloads for
 * typed objects into the current default shape.
 */
export function normalizeObjectDetails(
  type: KnowledgeObjectType,
  details?: KnowledgeObjectDetails,
): KnowledgeObjectDetails {
  const expected = detailsKindForType(type);
  if (!details || details.kind === "none") {
    if (expected === "none") return { kind: "none" };
    return defaultDetailsForType(type);
  }
  if (details.kind !== expected) {
    throw Object.assign(
      new Error(`${type} object requires details.kind=${expected}`),
      { code: "VALIDATION_FAILED" },
    );
  }
  return details;
}

/** Display/read helper: never throw; coerce legacy rows to usable defaults. */
export function resolveObjectDetails(
  type: KnowledgeObjectType,
  details: KnowledgeObjectDetails | null | undefined,
): KnowledgeObjectDetails {
  try {
    return normalizeObjectDetails(type, details ?? undefined);
  } catch {
    return defaultDetailsForType(type);
  }
}

/**
 * Repair legacy typed objects whose details were persisted as `kind: "none"`.
 * Only default states can be recovered; non-default user states were lost at
 * creation time and must not be invented.
 */
export function repairLegacyObjectDetails(object: KnowledgeObject): {
  object: KnowledgeObject;
  changed: boolean;
} {
  if (object.details.kind !== "none") {
    return { object, changed: false };
  }
  const repaired = defaultDetailsForType(object.type);
  if (repaired.kind === "none") {
    return { object, changed: false };
  }
  return {
    object: { ...object, details: repaired } as KnowledgeObject,
    changed: true,
  };
}
