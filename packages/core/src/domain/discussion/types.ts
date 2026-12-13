import type {
  Actor,
  BoardId,
  DiscussionId,
  EntityBase,
  MessageId,
  ObjectId,
  ProposalId,
  RelationId,
  Revision,
  Timestamp,
} from "../common/types.js";
import type { KnowledgeObjectType, KnowledgeObjectDetails } from "../knowledge/types.js";
import type {
  RelationReviewStatus,
  RelationType,
} from "../relation/types.js";

export type DiscussionTitleSource = "auto" | "user";

export type DiscussionScope =
  | { kind: "inquiry"; rootObjectIds: ObjectId[] }
  | { kind: "selection"; objectIds: ObjectId[] }
  | { kind: "open" };

export interface DiscussionSummary {
  overview: string;
  userAsserted: string[];
  aiSuggested: string[];
  unresolved: string[];
  coveredThroughMessageId: MessageId;
  updatedAt: Timestamp;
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
  /** Derived memory covering earlier messages; never authoritative. */
  summary?: DiscussionSummary;
}

export interface ContextObjectSnapshot {
  objectId: ObjectId;
  revision: Revision;
  type: KnowledgeObjectType;
  title: string;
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
  relations: ContextRelationSnapshot[];
  recentMessages: Array<{
    messageId: MessageId;
    role: "user" | "assistant";
    content: string;
  }>;
  budget?: {
    maxObjects: number;
    maxMessages: number;
    contextCharLimit: number;
    truncatedObjectIds: ObjectId[];
    truncatedMessageIds: MessageId[];
  };
  /** Added after v1; the summary used for this turn. */
  summary?: DiscussionSummary;
  boardRevision: number;
  /** Added after v1; real board revision token. */
  boardRevisionId?: Revision;
  /** Added after v1; explicit name for the existing updatedAt value. */
  boardUpdatedAt?: Timestamp;
  contextBuilderVersion?: string;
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
  status: "streaming" | "complete" | "error" | "cancelled";
  provider?: string;
  model?: string;
  proposalId: ProposalId | null;
  errorCode?: string;
}

export type Message = UserMessage | AssistantMessage;
