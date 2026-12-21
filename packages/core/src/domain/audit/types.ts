import type {
  Actor,
  BoardId,
  JsonValue,
  Timestamp,
} from "../common/types.js";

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
