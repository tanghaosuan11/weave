import type {
  BoardId,
  EntityBase,
  JsonValue,
  Timestamp,
} from "../common/types.js";

export type HistoryTableName =
  | "boards"
  | "objects"
  | "relations"
  | "placements"
  | "sections"
  | "proposals"
  | "discussions"
  | "discussionOutcomes"
  | "decisions";

export interface EntitySnapshotChange {
  table: HistoryTableName;
  entityId: string;
  before: JsonValue | null;
  after: JsonValue | null;
}

export interface HistoryMetaEntry {
  id: string;
  sequence: number;
  status: "applied" | "undone";
  createdAt: Timestamp;
}

export interface HistoryChangeCounts {
  created: number;
  updated: number;
  deleted: number;
}

export interface HistorySummary {
  id: string;
  sequence: number;
  commandType: string;
  groupId: string | null;
  status: "applied" | "undone";
  createdAt: Timestamp;
  undoneAt: Timestamp | null;
  boardId: BoardId | null;
  changeCounts: HistoryChangeCounts;
}

export interface HistoryListPage {
  entries: HistorySummary[];
  totalEntries: number;
  totalBytes: number;
  limit: number;
}

export interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
  undoEntry?: HistorySummary;
  redoEntry?: HistorySummary;
}

export interface HistoryEntry extends EntityBase {
  /** Monotonic per-workspace order. */
  sequence: number;
  boardId: BoardId | null;
  commandType: string;
  groupId: string | null;
  status: "applied" | "undone";
  changes: EntitySnapshotChange[];
  undoneAt: Timestamp | null;
}

export const HISTORY_TABLES = new Set<HistoryTableName>([
  "boards",
  "objects",
  "relations",
  "placements",
  "sections",
  "proposals",
  "discussions",
  "discussionOutcomes",
  "decisions",
]);
