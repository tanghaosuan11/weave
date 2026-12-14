import type {
  Actor,
  DiscussionId,
  EntityBase,
  MessageId,
  ObjectId,
  OutcomeId,
  Revision,
  Timestamp,
} from "../common/types.js";

export const DISCUSSION_OUTCOME_KINDS = [
  "finding",
  "decision",
  "open_question",
  "next_step",
] as const;

export type DiscussionOutcomeKind =
  (typeof DISCUSSION_OUTCOME_KINDS)[number];

export const DISCUSSION_OUTCOME_STATUSES = [
  "kept",
  "dismissed",
  "promoted",
] as const;

export type DiscussionOutcomeStatus =
  (typeof DISCUSSION_OUTCOME_STATUSES)[number];

export const OUTCOME_CAPTURED_FROM_CATEGORIES = [
  "userAsserted",
  "aiSuggested",
  "unresolved",
] as const;

export type OutcomeCapturedFromCategory =
  (typeof OUTCOME_CAPTURED_FROM_CATEGORIES)[number];

export interface SummaryClaimCapturedFrom {
  kind: "summary_claim";
  summaryUpdatedAt: Timestamp;
  coveredThroughMessageId: MessageId;
  category: OutcomeCapturedFromCategory;
}

export interface DecisionAnalysisCapturedFrom {
  kind: "decision_analysis";
  decisionId: string;
  analysisRunId: string;
  ruleId?: string;
}

export type OutcomeCapturedFrom =
  | SummaryClaimCapturedFrom
  | DecisionAnalysisCapturedFrom;

/**
 * A user-controlled working result captured from a discussion summary claim.
 *
 * Product-wise this belongs to a Discussion, but it is persisted and versioned
 * independently so summary updates and entity-level undo cannot overwrite it.
 */
export interface DiscussionOutcome extends EntityBase {
  discussionId: DiscussionId;

  kind: DiscussionOutcomeKind;
  text: string;
  status: DiscussionOutcomeStatus;

  origin: Actor;
  keptBy: Actor;

  sourceMessageIds: MessageId[];
  capturedFrom: OutcomeCapturedFrom;

  /** Immutable dedupe key computed when the outcome is created. */
  captureKey: string;

  keptAt: Timestamp;

  originalText?: string;
  editedAt?: Timestamp;
  editedBy?: Actor;

  dismissedAt?: Timestamp;

  /** Reserved for the later promotion slice. */
  promotedAt?: Timestamp;
  promotedObjectId?: ObjectId;
}

export interface AIContextOutcome {
  id: OutcomeId;
  revision: Revision;
  kind: DiscussionOutcomeKind;
  text: string;
  origin: Actor;
  keptBy: Actor;
  keptAt: Timestamp;
  sourceMessageIds: MessageId[];
  capturedFrom: OutcomeCapturedFrom;
}

export interface OutcomeContextSnapshot {
  outcomeId: OutcomeId;
  revision: Revision;
  kind: DiscussionOutcomeKind;
  text: string;
  origin: Actor;
  keptBy: Actor;
  keptAt: Timestamp;
  sourceMessageIds: MessageId[];
  capturedFrom: OutcomeCapturedFrom;
  truncated?: boolean;
}

export interface BuildDiscussionOutcomeCaptureKeyInput {
  discussionId: DiscussionId;
  category: OutcomeCapturedFromCategory;
  text: string;
  sourceMessageIds: MessageId[];
}

export function normalizeOutcomeCaptureText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Stable identity for "the same summary claim kept again".
 *
 * Deliberately excludes the mutable `kind` and the summary's `updatedAt`:
 * reclassifying an outcome or regenerating the summary must not duplicate it.
 */
export function buildDiscussionOutcomeCaptureKey(
  input: BuildDiscussionOutcomeCaptureKeyInput,
): string {
  const sources = [...new Set(input.sourceMessageIds)].sort();
  return [
    input.discussionId,
    input.category,
    normalizeOutcomeCaptureText(input.text),
    ...sources,
  ].join("\u001f");
}

export function buildDecisionAnalysisOutcomeCaptureKey(input: {
  discussionId: DiscussionId;
  decisionId: string;
  analysisRunId: string;
  ruleId?: string;
  text: string;
  sourceMessageIds: MessageId[];
}): string {
  const sources = [...new Set(input.sourceMessageIds)].sort();
  return [
    input.discussionId,
    "decision_analysis",
    input.decisionId,
    input.analysisRunId,
    input.ruleId ?? "",
    normalizeOutcomeCaptureText(input.text),
    ...sources,
  ].join("\u001f");
}
