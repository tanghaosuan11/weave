import type {
  Actor,
  BoardId,
  JsonValue,
  ProposalId,
  Timestamp,
  WorkspaceId,
} from "../common/types.js";
import type { HistoryTableName } from "../history/types.js";

export type AuditEventKind = "command" | "undo" | "redo";

/**
 * Append-only record of durable, provenance-relevant actions. Audit events are
 * independent from the undo History: history pruning or branch truncation must
 * not delete them.
 */
export interface AuditEvent {
  id: string;
  workspaceId: string;
  boardId: BoardId | null;
  kind: AuditEventKind;
  commandType: string;
  actor: Actor;
  details: JsonValue | null;
  createdAt: Timestamp;
}

export type EntityChangeType = "created" | "updated" | "deleted";

/**
 * Append-only, entity-indexed modification fact emitted by the CommandBus for
 * every persisted domain change. Unlike HistoryEntry snapshots these rows are
 * never undone or trimmed; Undo/Redo have their own AuditEvent records.
 *
 * This is intentionally not a full revision history: it records which command
 * (and, for apply_proposal, which Proposal operations) changed an entity and
 * which top-level fields differed.
 */
export interface EntityChangeAudit {
  id: string;
  workspaceId: WorkspaceId;
  boardId: BoardId | null;
  entityTable: HistoryTableName;
  entityId: string;
  changeType: EntityChangeType;
  /** Top-level fields changed by the command; metadata fields are excluded. */
  changedFields: string[];
  commandId: string;
  historyId: string | null;
  commandType: string;
  actor: Actor;
  /** Present when the change was caused by apply_proposal. */
  proposalId?: ProposalId;
  /** Applied Proposal operations associated with the changed entity. */
  operationIds?: string[];
  createdAt: Timestamp;
}
