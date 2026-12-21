import type {
  Actor,
  BoardId,
  DiscussionId,
  EntityBase,
  MessageId,
  ObjectId,
  OutcomeId,
  ProposalId,
  RelationId,
  Revision,
  Timestamp,
} from "../common/types.js";
import type { KnowledgeObjectType, KnowledgeObjectDetails } from "../knowledge/types.js";
import type { DecisionFrameRole, OptionComposition } from "../decision/types.js";
import type { OutcomeContextSnapshot } from "./outcome.js";
import type {
  RelationReviewStatus,
  RelationType,
} from "../relation/types.js";

export type DiscussionTitleSource = "auto" | "user";

export type DiscussionScope =
  | { kind: "inquiry"; rootObjectIds: ObjectId[] }
  | { kind: "selection"; objectIds: ObjectId[] }
  | { kind: "open" };

export interface DiscussionSummaryClaim {
  text: string;
  sourceMessageIds: MessageId[];
}

export interface DiscussionSummary {
  overview: string;
  userAsserted: DiscussionSummaryClaim[];
  aiSuggested: DiscussionSummaryClaim[];
  unresolved: DiscussionSummaryClaim[];
  coveredThroughMessageId: MessageId;
  /** Present on summaries generated after per-claim source tracking. */
  summaryVersion?: 2;
  updatedAt: Timestamp;
}

function normalizeSummaryClaims(value: unknown): DiscussionSummaryClaim[] {
  if (!Array.isArray(value)) return [];
  const claims: DiscussionSummaryClaim[] = [];
  for (const item of value) {
    if (typeof item === "string") {
      claims.push({ text: item, sourceMessageIds: [] });
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const text = (item as { text?: unknown }).text;
    if (typeof text !== "string" || !text.trim()) continue;
    const sourceIds = (item as { sourceMessageIds?: unknown }).sourceMessageIds;
    claims.push({
      text,
      sourceMessageIds: Array.isArray(sourceIds)
        ? sourceIds.filter((id): id is MessageId => typeof id === "string")
        : [],
    });
  }
  return claims;
}

/**
 * Read legacy string summaries and current claim summaries through one type.
 * Legacy claims keep empty source ids and are not used for attribution.
 */
export function normalizeDiscussionSummary(
  value: unknown,
): DiscussionSummary | undefined {
  if (!value || typeof value !== "object") return undefined;
  const summary = value as Record<string, unknown>;
  if (
    typeof summary.overview !== "string" ||
    typeof summary.coveredThroughMessageId !== "string" ||
    typeof summary.updatedAt !== "number"
  ) {
    return undefined;
  }
  return {
    overview: summary.overview,
    userAsserted: normalizeSummaryClaims(summary.userAsserted),
    aiSuggested: normalizeSummaryClaims(summary.aiSuggested),
    unresolved: normalizeSummaryClaims(summary.unresolved),
    coveredThroughMessageId: summary.coveredThroughMessageId as MessageId,
    ...(summary.summaryVersion === 2 ? { summaryVersion: 2 as const } : {}),
    updatedAt: summary.updatedAt as Timestamp,
  };
}

export type DiscussionBranchStatus = "active" | "backtracked" | "concluded";

/**
 * Optional branch metadata anchored to a board card. The path context is
 * derived from `part_of` relations instead of being persisted, so moving a
 * card in the tree cannot leave stale ancestors behind.
 */
export interface DiscussionBranch {
  anchorObjectId: ObjectId;
  parentDiscussionId?: DiscussionId;
  status: DiscussionBranchStatus;
  backtrackReason?: string;
  backtrackedAt?: Timestamp;
  concludedAt?: Timestamp;
  /** User-captured conclusion summary shown in comparison and export. */
  conclusionSummary?: string;
  /** Discussion messages that support the conclusion (optional provenance). */
  conclusionSourceMessageIds?: MessageId[];
  /** Board cards/evidence that support the conclusion (optional provenance). */
  conclusionSourceObjectIds?: ObjectId[];
}

export interface Discussion extends EntityBase {
  boardId: BoardId;
  title: string;
  /** Legacy rows default to auto. */
  titleSource?: DiscussionTitleSource;
  /** Legacy rows default to open. */
  scope?: DiscussionScope;
  /** User-explicit context additions; legacy rows default to empty. */
  pinnedObjectIds?: ObjectId[];
  /** Present when this discussion is a branch anchored on a card node. */
  branch?: DiscussionBranch;
  /** Optional decision frame linked to this discussion. */
  decisionId?: string;
  /** Derived memory covering earlier messages; never authoritative. */
  summary?: DiscussionSummary;
}

export interface ContextObjectSnapshot {
  objectId: ObjectId;
  revision: Revision;
  type: KnowledgeObjectType;
  title: string;
  tags?: string[];
  decisionRole?: DecisionFrameRole;
  excerpt: string;
  /** Added after v1; legacy persisted snapshots may omit it. */
  origin?: Actor;
  /** Added after v1; actual details sent to the model. */
  details?: KnowledgeObjectDetails;
  /** Added after v1; actual active annotations sent to the model. */
  annotations?: Array<{
    text: string;
    origin: Actor;
    createdAt: Timestamp;
    editedAt?: Timestamp;
  }>;
}

export interface ContextBodyOmission {
  objectId: ObjectId;
  revision: Revision;
  role:
    | "root"
    | "pinned"
    | "turn_reference"
    | "related"
    | "search_result";
  originalChars: number;
  includedChars: number;
  omittedRanges: Array<{ start: number; end: number }>;
  reason: "role_limit" | "context_budget";
}

export interface ContextRelationSnapshot {
  relationId: RelationId;
  revision: Revision;
  sourceObjectId: ObjectId;
  targetObjectId: ObjectId;
  type: RelationType;
  statement?: string;
  /** Added after v1; legacy persisted snapshots may omit it. */
  reviewStatus?: RelationReviewStatus;
  /** Added after v1; legacy persisted snapshots may omit it. */
  origin?: Actor;
}

export interface DiscussionContextSnapshot {
  boardId: BoardId;
  selectedObjectIds: ObjectId[];
  /** Added after v1; the scope in effect for this turn. */
  scope?: DiscussionScope;
  pinnedObjectIds?: ObjectId[];
  turnReferenceIds?: ObjectId[];
  includedObjects?: Array<{
    objectId: ObjectId;
    revision: Revision;
    includedAs:
      | "root"
      | "pinned"
      | "turn_reference"
      | "related"
      | "search_result";
  }>;
  objects: ContextObjectSnapshot[];
  /** Exact body ranges omitted from model-facing object excerpts. */
  omissions?: ContextBodyOmission[];
  relations: ContextRelationSnapshot[];
  recentMessages: Array<{
    messageId: MessageId;
    role: "user" | "assistant";
    content: string;
  }>;
  /** User-kept working outcomes actually sent to the model for this turn. */
  outcomes?: OutcomeContextSnapshot[];
  budget?: {
    maxObjects: number;
    maxMessages: number;
    contextCharLimit: number;
    truncatedObjectIds: ObjectId[];
    truncatedMessageIds: MessageId[];
    /** Added after v2; detailed budget accounting. */
    maxFocusObjects?: number;
    maxRelatedObjects?: number;
    maxBodyChars?: number;
    maxRelatedBodyChars?: number;
    maxAnnotationChars?: number;
    maxMessageChars?: number;
    maxOutcomes?: number;
    maxOutcomeChars?: number;
    maxOutcomeBudget?: number;
    usedBodyChars?: number;
    usedAnnotationChars?: number;
    usedMessageChars?: number;
    usedOutcomeChars?: number;
    truncatedOutcomeIds?: OutcomeId[];
    truncatedFields?: Array<{
      objectId: ObjectId;
      field: "body" | "annotation";
    }>;
    /** Evidence objects found while walking the graph but left out of this turn. */
    omittedEvidenceObjectIds?: ObjectId[];
  };
  /** Added after v1; the summary used for this turn. */
  summary?: DiscussionSummary;
  decisionId?: string;
  decisionFrameRevision?: Revision;
  decisionComposition?: OptionComposition;
  decisionCompositionNotes?: string;
  boardRevision: number;
  /** Added after v1; real board revision token. */
  boardRevisionId?: Revision;
  /** Added after v1; explicit name for the existing updatedAt value. */
  boardUpdatedAt?: Timestamp;
  contextBuilderVersion?: string;
  /** Server-resolved canonical context identity, when prepared by the context service. */
  contextHash?: string;
  /** Full request identity (context + prompt + model configuration). */
  requestHash?: string;
  createdAt: Timestamp;
}

export interface UserMessage extends EntityBase {
  discussionId: DiscussionId;
  role: "user";
  content: string;
  contextSnapshot: DiscussionContextSnapshot;
  status: "complete";
}

export interface AssistantMessage extends EntityBase {
  discussionId: DiscussionId;
  requestId: string;
  role: "assistant";
  content: string;
  status: "streaming" | "complete" | "incomplete" | "error" | "cancelled";
  provider?: string;
  model?: string;
  proposalId: ProposalId | null;
  errorCode?: string;
  /** Post-hoc audit of factual claims against the exact turn context. */
  answerAudit?: AnswerAudit;
}

export interface AnswerAuditSource {
  objectId: ObjectId;
  revision: Revision;
  title: string;
}

export type AnswerClaimProvenance =
  | { kind: "board"; objects: AnswerAuditSource[] }
  | { kind: "external" }
  | { kind: "inference"; basedOn: AnswerAuditSource[] }
  | { kind: "unverified" };

export interface AnswerClaimAudit {
  text: string;
  provenance: AnswerClaimProvenance;
  /** Set when a user corrects the model's classification. */
  review?: AnswerClaimReview;
}

export interface AnswerClaimReview {
  editedAt: Timestamp;
  editedBy: Actor;
  /** The model classification before the first user correction. */
  originalProvenance: AnswerClaimProvenance;
  /** Set when the user restores the model's original classification. */
  restoredAt?: Timestamp;
  restoredBy?: Actor;
}

export type AnswerAuditScope =
  | "canonical_context"
  | "knowledge_cards_only"
  | "custom";

export type AnswerAuditLayerStatus =
  | "not_run"
  | "completed"
  | "failed"
  | "not_applicable";

export interface AnswerAudit {
  schemaVersion: 1;
  auditedAt: Timestamp;
  claims: AnswerClaimAudit[];
  /** Canonical context identity used to produce this audit, when available. */
  contextHash?: string;
  /** Full request identity of the audited answer turn. */
  requestHash?: string;
  auditScope?: AnswerAuditScope;
  layers?: {
    contextReceipt: AnswerAuditLayerStatus;
    claimAttribution: AnswerAuditLayerStatus;
    evidenceSupport: AnswerAuditLayerStatus;
  };
}

export type Message = UserMessage | AssistantMessage;
