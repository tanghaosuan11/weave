export type Id = string;
export type WorkspaceId = Id;
export type BoardId = Id;
export type ObjectId = Id;
export type RelationId = Id;
export type PlacementId = Id;
export type SectionId = Id;
export type DiscussionId = Id;
export type MessageId = Id;
export type OutcomeId = Id;
export type ProposalId = Id;
export type HistoryId = Id;
export type AttachmentId = Id;

/** Unix epoch milliseconds. */
export type Timestamp = number;
/** Opaque version token; compare by equality only. */
export type Revision = string;

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue =
  | JsonPrimitive
  | JsonValue[]
  | { [key: string]: JsonValue };

export interface EntityBase {
  id: Id;
  workspaceId: WorkspaceId;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  revision: Revision;
}

export type Actor =
  | { type: "user" }
  | { type: "ai"; provider?: string; model?: string }
  | { type: "import"; source: string };

/** Persistent provenance for knowledge created from a discussion. */
export interface KnowledgeSource {
  kind: "discussion_message";
  discussionId: DiscussionId;
  messageId: MessageId;
}

/**
 * Creation process pointer. This explains which proposal operation generated
 * an entity; it is deliberately separate from KnowledgeSource content origin
 * and must not be treated as evidence.
 */
export interface ProposalGeneration {
  kind: "proposal_operation";
  proposalId: ProposalId;
  operationId: string;
  discussionId: DiscussionId;
  assistantMessageId?: MessageId;
}

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Point, Size {}

export type Result<T, E> =
  | { ok: true; value: T }
  | { ok: false; error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}
