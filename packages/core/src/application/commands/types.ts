import type {
  Actor,
  BoardId,
  DiscussionId,
  HistoryId,
  JsonValue,
  KnowledgeSource,
  MessageId,
  ObjectId,
  OutcomeId,
  PlacementId,
  Point,
  ProposalId,
  Rect,
  RelationId,
  Revision,
  SectionId,
  Timestamp,
  WorkspaceId,
} from "../../domain/common/types.js";
import type { CardHeightMode } from "../../domain/board/types.js";
import type {
  CreateKnowledgeObjectInput,
  KnowledgeObjectDetails,
  KnowledgeObjectType,
  RevisitCondition,
  RevisitReviewOutcome,
} from "../../domain/knowledge/types.js";
import type {
  RelationReviewStatus,
  RelationType,
} from "../../domain/relation/types.js";
import type {
  AnswerAudit,
  DiscussionContextSnapshot,
  DiscussionScope,
  DiscussionTitleSource,
} from "../../domain/discussion/types.js";
import type {
  DiscussionOutcomeKind,
  SummaryClaimCapturedFrom,
} from "../../domain/discussion/outcome.js";
import type { DiscussionSummaryInput } from "../../contracts/schemas/discussion-summary.js";
import type { DecisionFrameInput } from "../../contracts/schemas/decision.js";
import type { DecisionAnalysis } from "../../contracts/schemas/decision-analysis.js";
import type { DecisionAnalysisInputSnapshot } from "../../domain/decision/types.js";
import type { AIProposalDraft } from "../../contracts/schemas/proposal.js";
import type {
  PromotionSource,
  ProposalInputDependency,
} from "../../domain/proposal/types.js";

export interface CommandMeta {
  commandId: string;
  actor: Actor;
  issuedAt: Timestamp;
  correlationId?: string;
  historyGroupId?: string;
}

export interface CommandEnvelope<TCommand extends AppCommand = AppCommand> {
  meta: CommandMeta;
  command: TCommand;
}

export interface CommandResult {
  commandId: string;
  changedEntityIds: string[];
  createdEntityIds: string[];
  result?: JsonValue;
  historyId: HistoryId | null;
}

export interface CommandError {
  code:
    | "NOT_FOUND"
    | "VALIDATION_FAILED"
    | "REVISION_CONFLICT"
    | "HISTORY_STATE_CHANGED"
    | "DUPLICATE_PLACEMENT"
    | "DUPLICATE_RELATION"
    | "INVALID_REFERENCE"
    | "PROPOSAL_DEPENDENCY_MISSING"
    | "PROPOSAL_STALE"
    | "PERMISSION_DENIED"
    | "INTERNAL_ERROR";
  message: string;
  details?: JsonValue;
}

export type AppCommand =
  | CreateBoardCommand
  | UpdateBoardCommand
  | CreateObjectCommand
  | CreateObjectAndPlaceCommand
  | UpdateObjectCommand
  | RecordRevisitReviewCommand
  | UpdateObjectAnnotationCommand
  | RemoveObjectAnnotationCommand
  | ReclassifyObjectCommand
  | DeleteObjectCommand
  | CreateRelationCommand
  | UpdateRelationCommand
  | DeleteRelationCommand
  | PlaceObjectCommand
  | MovePlacementCommand
  | MovePlacementsCommand
  | ResizePlacementCommand
  | AssignPlacementToSectionCommand
  | RemovePlacementCommand
  | CreateSectionCommand
  | UpdateSectionCommand
  | MoveSectionCommand
  | DeleteSectionCommand
  | ApplyProposalCommand
  | CreateDiscussionCommand
  | UpdateDiscussionCommand
  | UpdateDiscussionBranchCommand
  | UpdateDiscussionSummaryCommand
  | AppendUserMessageCommand
  | StartAssistantTurnCommand
  | CompleteAssistantTurnCommand
  | AppendAssistantAnswerCommand
  | FailAssistantTurnCommand
  | RecordAnswerAuditCommand
  | CorrectAnswerClaimCommand
  | RestoreAnswerClaimCommand
  | CreateDiscussionProposalCommand
  | KeepDiscussionOutcomeCommand
  | UpdateDiscussionOutcomeCommand
  | DismissDiscussionOutcomeCommand
  | RestoreDiscussionOutcomeCommand
  | CreateDecisionCommand
  | UpdateDecisionFrameCommand
  | ArchiveDecisionCommand
  | SaveDecisionAnalysisRunCommand
  | CommitDecisionCommand
  | RejectProposalOperationsCommand;

export interface CreateBoardCommand {
  type: "create_board";
  workspaceId: WorkspaceId;
  title: string;
}

export interface UpdateBoardCommand {
  type: "update_board";
  boardId: BoardId;
  expectedRevision: Revision;
  patch: { title?: string; description?: string };
}

export interface RecordRevisitReviewCommand {
  type: "record_revisit_review";
  boardId: BoardId;
  objectId: ObjectId;
  objectRevision: Revision;
  candidateKey: string;
  outcome: RevisitReviewOutcome;
  note?: string;
  nextReviewAt?: Timestamp;
}

export interface CreateObjectCommand {
  type: "create_object";
  workspaceId: WorkspaceId;
  input: CreateKnowledgeObjectInput;
}

export interface UpdateObjectCommand {
  type: "update_object";
  objectId: ObjectId;
  expectedRevision: Revision;
  patch: {
    title?: string;
    body?: { format: "markdown"; text: string };
    tags?: string[];
    details?: KnowledgeObjectDetails;
    revisit?: RevisitCondition | null;
  };
}

export interface UpdateObjectAnnotationCommand {
  type: "update_object_annotation";
  objectId: ObjectId;
  annotationId: string;
  expectedRevision: Revision;
  text: string;
}

export interface RemoveObjectAnnotationCommand {
  type: "remove_object_annotation";
  objectId: ObjectId;
  annotationId: string;
  expectedRevision: Revision;
}

export interface ReclassifyObjectCommand {
  type: "reclassify_object";
  objectId: ObjectId;
  expectedRevision: Revision;
  targetType: KnowledgeObjectType;
}

export interface DeleteObjectCommand {
  type: "delete_object";
  objectId: ObjectId;
  expectedRevision: Revision;
  confirmed: true;
}

export interface CreateObjectAndPlaceCommand {
  type: "create_object_and_place";
  workspaceId: WorkspaceId;
  boardId: BoardId;
  input: CreateKnowledgeObjectInput;
  rect: Rect;
  sectionId?: SectionId | null;
}

export interface CreateRelationCommand {
  type: "create_relation";
  workspaceId: WorkspaceId;
  sourceObjectId: ObjectId;
  targetObjectId: ObjectId;
  relationType: RelationType;
  statement?: string;
  reviewStatus?: RelationReviewStatus;
}

export interface UpdateRelationCommand {
  type: "update_relation";
  relationId: string;
  expectedRevision: Revision;
  patch: {
    type?: RelationType;
    statement?: string | null;
    reviewStatus?: RelationReviewStatus;
  };
}

export interface DeleteRelationCommand {
  type: "delete_relation";
  relationId: string;
  expectedRevision: Revision;
}

export interface PlaceObjectCommand {
  type: "place_object";
  boardId: BoardId;
  objectId: ObjectId;
  rect: Rect;
  sectionId?: SectionId | null;
}

export interface MovePlacementsCommand {
  type: "move_placements";
  moves: Array<{
    placementId: PlacementId;
    expectedRevision: Revision;
    position: Point;
  }>;
}

export interface MovePlacementCommand {
  type: "move_placement";
  placementId: PlacementId;
  expectedRevision: Revision;
  position: Point;
}

export interface ResizePlacementCommand {
  type: "resize_placement";
  placementId: PlacementId;
  expectedRevision: Revision;
  rect: Rect;
  heightMode: CardHeightMode;
}

export interface AssignPlacementToSectionCommand {
  type: "assign_placement_to_section";
  placementId: PlacementId;
  expectedRevision: Revision;
  sectionId: SectionId | null;
}

export interface RemovePlacementCommand {
  type: "remove_placement";
  placementId: PlacementId;
  expectedRevision: Revision;
}

export interface CreateSectionCommand {
  type: "create_section";
  boardId: BoardId;
  title: string;
  rect: Rect;
  color?: string | null;
}

export interface UpdateSectionCommand {
  type: "update_section";
  sectionId: SectionId;
  expectedRevision: Revision;
  patch: {
    title?: string;
    color?: string | null;
    collapsed?: boolean;
    width?: number;
    height?: number;
  };
}

export interface MoveSectionCommand {
  type: "move_section";
  sectionId: SectionId;
  expectedRevision: Revision;
  position: Point;
}

export interface DeleteSectionCommand {
  type: "delete_section";
  sectionId: SectionId;
  expectedRevision: Revision;
}

export interface CreateDiscussionCommand {
  type: "create_discussion";
  boardId: BoardId;
  title: string;
  scope?: DiscussionScope;
  pinnedObjectIds?: ObjectId[];
  /** Anchor this discussion on a board card and derive its path scope. */
  anchorObjectId?: ObjectId;
  /** Parent discussion this branch was forked from. */
  parentDiscussionId?: DiscussionId;
}

export interface UpdateDiscussionCommand {
  type: "update_discussion";
  discussionId: DiscussionId;
  expectedRevision: Revision;
  patch: {
    title?: string;
    titleSource?: DiscussionTitleSource;
    scope?: DiscussionScope;
    pinnedObjectIds?: ObjectId[];
  };
}

export interface UpdateDiscussionBranchCommand {
  type: "update_discussion_branch";
  discussionId: DiscussionId;
  expectedRevision: Revision;
  patch: {
    status: "active" | "backtracked" | "concluded";
    backtrackReason?: string;
    conclusionSummary?: string | null;
    conclusionSourceMessageIds?: MessageId[] | null;
    conclusionSourceObjectIds?: ObjectId[] | null;
  };
}

export interface UpdateDiscussionSummaryCommand {
  type: "update_discussion_summary";
  discussionId: DiscussionId;
  expectedRevision: Revision;
  summary: DiscussionSummaryInput | null;
}

export interface AppendUserMessageCommand {
  type: "append_user_message";
  discussionId: DiscussionId;
  content: string;
  contextSnapshot: DiscussionContextSnapshot;
}

export interface StartAssistantTurnCommand {
  type: "start_assistant_turn";
  discussionId: DiscussionId;
  requestId: string;
}

export interface CompleteAssistantTurnCommand {
  type: "complete_assistant_turn";
  messageId: MessageId;
  content: string;
  provider?: string;
  model?: string;
  proposal?: {
    boardId: BoardId;
    draft: AIProposalDraft;
    operationSources?: Record<string, KnowledgeSource[]>;
    /** Board metadata revision observed at draft time; provenance only. */
    observedBoardRevision: Revision;
    baseObjectRevisions: Array<{ objectId: ObjectId; revision: Revision }>;
    baseRelationRevisions?: Array<{
      relationId: RelationId;
      revision: Revision;
    }>;
    inputDependencies?: ProposalInputDependency[];
  };
}

export interface AppendAssistantAnswerCommand {
  type: "append_assistant_answer";
  discussionId: DiscussionId;
  requestId: string;
  content: string;
  provider?: string;
  model?: string;
  proposalId?: ProposalId;
}

export interface CreateDiscussionProposalCommand {
  type: "create_discussion_proposal";
  /** Optional deterministic id used for idempotent proposal creation. */
  proposalId?: ProposalId;
  discussionId: DiscussionId;
  draft: AIProposalDraft;
  operationSources?: Record<string, KnowledgeSource[]>;
  /** Board metadata revision observed at draft time; provenance only. */
  observedBoardRevision: Revision;
  baseObjectRevisions: Array<{ objectId: ObjectId; revision: Revision }>;
  baseRelationRevisions?: Array<{
    relationId: RelationId;
    revision: Revision;
  }>;
  inputDependencies?: ProposalInputDependency[];
  promotionSource?: PromotionSource;
}

export interface KeepDiscussionOutcomeCommand {
  type: "keep_discussion_outcome";
  discussionId: DiscussionId;
  kind?: DiscussionOutcomeKind;
  text: string;
  sourceMessageIds: MessageId[];
  capturedFrom: SummaryClaimCapturedFrom;
}

export interface UpdateDiscussionOutcomeCommand {
  type: "update_discussion_outcome";
  outcomeId: OutcomeId;
  expectedRevision: Revision;
  patch: {
    text?: string;
    kind?: DiscussionOutcomeKind;
  };
}

export interface DismissDiscussionOutcomeCommand {
  type: "dismiss_discussion_outcome";
  outcomeId: OutcomeId;
  expectedRevision: Revision;
}

export interface RestoreDiscussionOutcomeCommand {
  type: "restore_discussion_outcome";
  outcomeId: OutcomeId;
  expectedRevision: Revision;
}

export interface CreateDecisionCommand {
  type: "create_decision";
  boardId: BoardId;
  primaryDiscussionId: DiscussionId;
  title?: string;
  frame: DecisionFrameInput;
}

export interface UpdateDecisionFrameCommand {
  type: "update_decision_frame";
  decisionId: string;
  expectedRevision: Revision;
  title?: string;
  frame: DecisionFrameInput;
}

export interface ArchiveDecisionCommand {
  type: "archive_decision";
  decisionId: string;
  expectedRevision: Revision;
}

export interface SaveDecisionAnalysisRunCommand {
  type: "save_decision_analysis_run";
  decisionId: string;
  expectedRevision: Revision;
  expectedFrameRevision: Revision;
  inputHash: string;
  inputSnapshot: DecisionAnalysisInputSnapshot;
  generatedAnalysis: DecisionAnalysis;
  acceptedAnalysis: DecisionAnalysis;
  model?: {
    providerId: string;
    modelId: string;
  };
}

export interface CommitDecisionCommand {
  type: "commit_decision";
  decisionId: string;
  expectedRevision: Revision;
  analysisRunId: string;
  ruleId?: string;
  text: string;
}

export interface FailAssistantTurnCommand {
  type: "fail_assistant_turn";
  messageId: MessageId;
  status: "incomplete" | "error" | "cancelled";
  errorCode?: string;
  finalContent?: string;
}

export interface RecordAnswerAuditCommand {
  type: "record_answer_audit";
  messageId: MessageId;
  expectedRevision: Revision;
  audit: AnswerAudit;
}

export interface CorrectAnswerClaimCommand {
  type: "correct_answer_claim";
  messageId: MessageId;
  expectedRevision: Revision;
  claimIndex: number;
  provenance:
    | { kind: "board"; objectIds: ObjectId[] }
    | { kind: "inference"; basedOnObjectIds: ObjectId[] }
    | { kind: "external" }
    | { kind: "unverified" };
}

export interface RestoreAnswerClaimCommand {
  type: "restore_answer_claim";
  messageId: MessageId;
  expectedRevision: Revision;
  claimIndex: number;
}

export interface RejectProposalOperationsCommand {
  type: "reject_proposal_operations";
  proposalId: ProposalId;
  operationIds: string[];
  reason?: string;
}

export interface ApplyProposalCommand {
  type: "apply_proposal";
  proposalId: ProposalId;
  operationIds: string[];
}
