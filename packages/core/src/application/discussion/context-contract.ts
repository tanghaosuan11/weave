import type { AIContext, AITaskMode } from "../ports/ai.js";
import type {
  Actor,
  BoardId,
  DiscussionId,
  JsonValue,
  MessageId,
  ObjectId,
  RelationId,
  Revision,
  Timestamp,
} from "../../domain/common/types.js";
import type { DiscussionScope } from "../../domain/discussion/types.js";
import type { RelationReviewStatus, RelationType } from "../../domain/relation/types.js";

/**
 * Phase 0 contract for the Discussion context pipeline.
 *
 * This file defines the shared vocabulary only. The existing web context
 * builder is still authoritative until Phase A wires a single resolver and
 * server-side finalization through these types.
 */
export const CONTEXT_CONTRACT_SCHEMA_VERSION = 1 as const;

export type ContextItemRole =
  | "root"
  | "pinned"
  | "turn_reference"
  | "related"
  | "search_result"
  | "summary"
  | "outcome"
  | "decision";

export type ContextItemKind =
  | "object"
  | "message"
  | "summary"
  | "outcome"
  | "decision";

export type ContextItemOrigin = "user" | "system";

/** Half-open character range `[start, end)` in the original text. */
export interface TextSpan {
  start: number;
  end: number;
}

/**
 * Policy controlling how system-derived related material is expanded.
 * Keeping this explicit prevents scope expansion from being an accidental
 * side effect of canvas selection.
 */
export interface ContextPolicy {
  includeRelated: boolean;
  allowedRelationTypes: RelationType[];
  includeUnreviewedRelations: boolean;
  preferEndorsedRelations: boolean;
  crossSectionRelated: "explicit_only" | "allow_with_reason" | "exclude";
  explicitReferenceBudget: "full_if_fits" | "digest_fallback";
}

/**
 * User/application intent for one context resolution.
 *
 * `prompt` is associated with the resolution for convenience, but it is not
 * part of `contextHash`. The prompt and model configuration belong to
 * `RequestIdentity` / `requestHash`.
 */
export interface ContextIntent {
  boardId: BoardId;
  discussionId: DiscussionId;
  prompt: string;
  scope: DiscussionScope;
  pinnedObjectIds: ObjectId[];
  turnReferenceIds: ObjectId[];
  policy: ContextPolicy;
}

export interface ContextItem {
  /** Stable identifier within one ResolvedContext. */
  key: string;
  kind: ContextItemKind;
  role: ContextItemRole;
  /** Whether this item was explicitly supplied by the user or derived. */
  source: ContextItemOrigin;
  /** Why this item is present (e.g. scope root, user pinned, supports relation). */
  reason: string;
  /** Object/message/outcome/decision id in the domain store. */
  sourceId: string;
  objectId?: ObjectId;
  messageId?: MessageId;
  revision?: Revision;
  /** Exact text included in the model-facing context for this item. */
  includedText: string;
  /** Length before truncation/digesting. */
  originalChars: number;
  /** Length of `includedText`. */
  includedChars: number;
  truncated: boolean;
  /** True when `includedText` is a digest rather than original text. */
  digest?: boolean;
  /** Ranges from the original text that were omitted. */
  omittedRanges?: TextSpan[];
}

export type ContextOmissionReason =
  | "count_limit"
  | "char_limit"
  | "token_budget"
  | "scope_filter"
  | "unsupported";

export interface ContextOmission {
  kind: ContextItemKind;
  sourceId: string;
  reason: ContextOmissionReason;
  originalChars?: number;
  omittedRanges?: TextSpan[];
  /** True when the source still appeared as a digest/summary item. */
  representedAsDigest?: boolean;
}

export interface ResolvedContextRelation {
  relationId: RelationId;
  revision: Revision;
  sourceObjectId: ObjectId;
  targetObjectId: ObjectId;
  type: RelationType;
  statement?: string;
  reviewStatus?: RelationReviewStatus;
  origin?: Actor;
  /** Why this relation was included in the resolved context. */
  inclusionReason: string;
}

export interface ContextBudget {
  estimatedInputTokens: number;
  availableInputTokens: number;
  reservedOutputTokens: number;
  safetyMarginTokens: number;
  estimationMethod: string;
  modelContextTokens?: number;
  /** Effective resolver body-budget after token-aware shrinking, if any. */
  maxContextChars?: number;
}

/**
 * The single authoritative resolution result for a turn.
 *
 * `payload` is the canonical model-facing context derived from this
 * resolution. Snapshot persistence, audit input and the provider request must
 * all derive from the same `ResolvedContext` / `contextHash`, rather than
 * rebuilding or independently truncating context.
 */
export interface ResolvedContext {
  schemaVersion: typeof CONTEXT_CONTRACT_SCHEMA_VERSION;
  resolverVersion: string;
  contextHash: string;
  intent: ContextIntent;
  items: ContextItem[];
  relations: ResolvedContextRelation[];
  omissions: ContextOmission[];
  budget: ContextBudget;
  createdAt: Timestamp;
  payload: AIContext;
}

/**
 * Identity of one generation request. The context hash covers only the
 * resolved context; the request hash additionally covers prompt, system
 * prompt version, task mode, provider, model and generation parameters.
 */
export interface RequestIdentity {
  contextHash: string;
  prompt: string;
  systemPromptVersion: string;
  mode: AITaskMode;
  provider: string;
  model: string;
  parameters: Record<string, JsonValue>;
  requestHash: string;
}

export type AuditScopeKind =
  | "canonical_context"
  | "knowledge_cards_only"
  | "custom";

export interface AuditScope {
  kind: AuditScopeKind;
  ruleVersion: string;
  contextHash?: string;
  requestHash?: string;
  includesMessages: boolean;
  includesRelations: boolean;
  includesSummary: boolean;
  includesOutcomes: boolean;
  includesDecision: boolean;
}

export type AuditStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export type AuditLayerStatus =
  | "not_run"
  | "completed"
  | "failed"
  | "not_applicable";

export interface AuditRunIdentity {
  auditId: string;
  answerMessageId: MessageId;
  answerRevision: Revision;
  contextHash: string;
  requestHash: string;
  scope: AuditScope;
  status: AuditStatus;
  layers?: {
    /** Deterministic record of what was submitted. */
    contextReceipt: AuditLayerStatus;
    /** AI-judged attribution of answer claims to input items. */
    claimAttribution: AuditLayerStatus;
    /** Independent support/contradiction review against cited material. */
    evidenceSupport: AuditLayerStatus;
  };
  error?: string;
}

export type AssistantTurnStatus =
  | "streaming"
  | "complete"
  | "incomplete"
  | "error"
  | "cancelled";

export type ProviderFinishReason =
  | "stop"
  | "length"
  | "content_filter"
  | "timeout"
  | "cancelled"
  | "unexpected_eof"
  | "provider_error";

export interface ExecutionAttempt {
  attemptId: string;
  requestHash: string;
  provider: string;
  model: string;
  status: AssistantTurnStatus;
  finishReason?: ProviderFinishReason;
  errorCode?: string;
  startedAt: Timestamp;
  finishedAt?: Timestamp;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
  };
  partialMessageId?: MessageId;
}

/**
 * Explicit role classification used by context policy and tests. Only scope
 * roots, pinned objects and turn references are explicit context input;
 * related/search results are system-derived.
 */
export function isUserExplicitContextRole(role: ContextItemRole): boolean {
  return role === "root" || role === "pinned" || role === "turn_reference";
}

/**
 * Only a confirmed normal stop maps to `complete`. Truncation, timeout,
 * cancellation, filter blocks, provider failures and unexpected EOF must never
 * be reported as a completed assistant turn.
 */
export function turnStatusForFinishReason(
  reason: ProviderFinishReason,
): Extract<AssistantTurnStatus, "complete" | "incomplete" | "error" | "cancelled"> {
  switch (reason) {
    case "stop":
      return "complete";
    case "length":
    case "timeout":
    case "unexpected_eof":
      return "incomplete";
    case "cancelled":
      return "cancelled";
    case "content_filter":
    case "provider_error":
      return "error";
  }
}
