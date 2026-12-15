import type {
  Actor,
  BoardId,
  DiscussionId,
  MessageId,
  ObjectId,
  ProposalId,
  RelationId,
  Revision,
  Timestamp,
} from "../../domain/common/types.js";
import type { KnowledgeObjectType } from "../../domain/knowledge/types.js";
import type { RelationType } from "../../domain/relation/types.js";

export type TraceAttribution =
  | "user_selected"
  | "system_generated"
  | "ai_declared"
  | "system_included"
  | "system_recorded";

export type TraceItemKind =
  | "content_origin"
  | "generation"
  | "support"
  | "context"
  | "modification";

export type TraceSourceKind =
  | "message"
  | "proposal"
  | "relation"
  | "annotation"
  | "object";

export interface TraceSourceRef {
  kind: TraceSourceKind;
  id: string;
  /** Human-readable heading, not an internal id. */
  title?: string;
  excerpt?: string;
  originalExcerpt?: string;

  discussionId?: DiscussionId;
  discussionTitle?: string;
  discussionBoardId?: BoardId;
  messageId?: MessageId;
  messageRole?: "user" | "assistant";

  proposalId?: ProposalId;
  operationId?: string;

  relationId?: RelationId;
  relationType?: RelationType;
  direction?: "incoming" | "outgoing";
  objectId?: ObjectId;
  objectTitle?: string;

  annotationId?: string;
  change?: "created" | "edited" | "removed";

  timestamp?: Timestamp;
  revision?: Revision;
}

export interface TraceItem {
  /** Stable key for rendering; not a domain id to show to users. */
  id: string;
  kind: TraceItemKind;
  attribution: TraceAttribution;
  source: TraceSourceRef;
}

export type TraceNoticeCode =
  | "object_modified"
  | "missing_content_sources"
  | "missing_generation_proposal";

export interface TraceNotice {
  code: TraceNoticeCode;
  count?: number;
}

export interface ObjectTrace {
  subject: {
    kind: "object";
    id: ObjectId;
    objectType: KnowledgeObjectType;
    title: string;
    revision: Revision;
    createdAt: Timestamp;
    updatedAt: Timestamp;
    origin: Actor;
  };
  contentOrigins: TraceItem[];
  generation: TraceItem[];
  support: TraceItem[];
  context: TraceItem[];
  modifications: TraceItem[];
  notices: TraceNotice[];
}
