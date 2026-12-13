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
import type { KnowledgeObjectType } from "../knowledge/types.js";
import type {
  RelationReviewStatus,
  RelationType,
} from "../relation/types.js";

export type DiscussionTitleSource = "auto" | "user";

export interface Discussion extends EntityBase {
  boardId: BoardId;
  title: string;
  /** Legacy rows default to auto. */
  titleSource?: DiscussionTitleSource;
}

export interface ContextObjectSnapshot {
  objectId: ObjectId;
  revision: Revision;
  type: KnowledgeObjectType;
  title: string;
  excerpt: string;
  /** Added after v1; legacy persisted snapshots may omit it. */
  origin?: Actor;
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
  objects: ContextObjectSnapshot[];
  relations: ContextRelationSnapshot[];
  recentMessages: Array<{
    messageId: MessageId;
    role: "user" | "assistant";
    content: string;
  }>;
  boardRevision: number;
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
