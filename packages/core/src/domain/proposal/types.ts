import type {
  BoardId,
  DiscussionId,
  EntityBase,
  KnowledgeSource,
  MessageId,
  ObjectId,
  OutcomeId,
  RelationId,
  Revision,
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
  resolvedEntityId?: string;
  appliedAt?: Timestamp;
  rejectionReason?: string;
}

export interface PromotionSource {
  outcomeId: OutcomeId;
  outcomeRevision: Revision;
  createObjectOpId: string;
  placeObjectOpId: string;
}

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
  baseBoardRevision: Revision;
  baseObjectRevisions: Array<{ objectId: ObjectId; revision: Revision }>;
  /** Optional for legacy proposals stored before relation updates existed. */
  baseRelationRevisions?: Array<{
    relationId: RelationId;
    revision: Revision;
  }>;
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
