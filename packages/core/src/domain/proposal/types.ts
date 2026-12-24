import type {
  BoardId,
  DiscussionId,
  EntityBase,
  KnowledgeSource,
  MessageId,
  ObjectId,
  OutcomeId,
  PlacementId,
  RelationId,
  Revision,
  SectionId,
  Timestamp,
} from "../common/types.js";
import type { AIProposalDraft } from "../../contracts/schemas/proposal.js";

export type ProposalStatus =
  | "pending"
  | "partially_applied"
  | "applied"
  | "rejected"
  | "completed";

export type ProposalOperationStatus = "pending" | "applied" | "rejected";

export interface ProposalOperationState {
  opId: string;
  status: ProposalOperationStatus;
  /**
   * Legacy/generic resolved id retained for compatibility. Its entity type
   * depends on the operation; prefer the explicit typed fields below.
   */
  resolvedEntityId?: string;
  resolvedObjectId?: ObjectId;
  resolvedRelationId?: RelationId;
  resolvedSectionId?: SectionId;
  resolvedPlacementId?: PlacementId;
  resolvedAnnotationId?: string;
  appliedAt?: Timestamp;
  rejectionReason?: string;
}

export interface PromotionSource {
  outcomeId: OutcomeId;
  outcomeRevision: Revision;
  createObjectOpId: string;
  placeObjectOpId: string;
}

export type ProposalDependencySourceType =
  | "weave"
  | "external"
  | "environment"
  | "model";

/**
 * Inputs that materially influenced a Proposal. Mutable Weave inputs carry
 * their observed revision so acceptance can detect staleness; evidence refs
 * are pinned observations (commit/file hash/web hash/snapshot) retained for
 * provenance and review.
 */
export type ProposalInputDependency =
  | {
      kind: "object_revision";
      ref: string;
      objectId: ObjectId;
      revision: Revision;
    }
  | {
      kind: "relation_revision";
      ref: string;
      relationId: RelationId;
      revision: Revision;
    }
  | {
      kind: "decision_revision";
      ref: string;
      decisionId: string;
      frameRevision: Revision;
    }
  | {
      kind: "evidence";
      ref: string;
      sourceType?: ProposalDependencySourceType;
      revision?: Revision;
      observedAt?: Timestamp;
      /** Minimal bounded excerpt of the observed source, when available. */
      excerpt?: string;
      excerptTruncated?: boolean;
      /**
       * Research Result origin when this dependency was retained by
       * promoting a Run-local Finding. Optional for legacy dependencies.
       */
      sourceRunId?: string;
      sourceFindingId?: string;
    };

export interface AIProposalRecord extends EntityBase {
  boardId: BoardId;
  discussionId: DiscussionId;
  /** Absent for proposals created directly from discussion synthesis. */
  assistantMessageId?: MessageId;
  draft: AIProposalDraft;
  status: ProposalStatus;
  operationStates: ProposalOperationState[];
  /** Code-generated provenance per operation; never model-generated. */
  operationSources?: Record<string, KnowledgeSource[]>;
  /**
   * Board metadata revision observed when the draft was captured. This is
   * provenance/audit context only and deliberately does NOT gate
   * apply_proposal: Board.revision currently tracks board metadata edits, not
   * canvas structure. Mutation freshness is enforced by baseObjectRevisions,
   * baseRelationRevisions, promotionSource, and inputDependencies.
   */
  observedBoardRevision: Revision;
  baseObjectRevisions: Array<{ objectId: ObjectId; revision: Revision }>;
  /** Optional for legacy proposals stored before relation updates existed. */
  baseRelationRevisions?: Array<{
    relationId: RelationId;
    revision: Revision;
  }>;
  /** Code-generated input dependencies captured when the Proposal was drafted. */
  inputDependencies?: ProposalInputDependency[];
  /** Present when this proposal promotes a kept discussion outcome. */
  promotionSource?: PromotionSource;
}

export function computeProposalStatus(
  states: ProposalOperationState[],
): ProposalStatus {
  if (states.length === 0) return "pending";
  const statuses = states.map((s) => s.status);
  const hasPending = statuses.includes("pending");
  const hasApplied = statuses.includes("applied");
  const hasRejected = statuses.includes("rejected");
  if (hasPending && !hasApplied && !hasRejected) return "pending";
  if (hasPending && hasApplied) return "partially_applied";
  if (!hasPending && hasApplied && !hasRejected) return "applied";
  if (!hasPending && !hasApplied && hasRejected) return "rejected";
  return "completed";
}
