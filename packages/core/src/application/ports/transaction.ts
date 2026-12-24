import type {
  BoardId,
  DiscussionId,
  ObjectId,
  SectionId,
  Timestamp,
} from "../../domain/common/types.js";
import type { Workspace, Board, BoardPlacement, Section, BoardViewState } from "../../domain/board/types.js";
import type { KnowledgeObject } from "../../domain/knowledge/types.js";
import type { Relation } from "../../domain/relation/types.js";
import type { Discussion, Message } from "../../domain/discussion/types.js";
import type { DiscussionOutcome } from "../../domain/discussion/outcome.js";
import type {
  Decision,
  DecisionAnalysisRun,
} from "../../domain/decision/types.js";
import type { AIProposalRecord } from "../../domain/proposal/types.js";
import type { HistoryEntry, HistoryMetaEntry } from "../../domain/history/types.js";
import type { AuditEvent, EntityChangeAudit } from "../../domain/audit/types.js";
import type { Attachment } from "../../domain/attachment/types.js";

export type TableName =
  | "workspaces"
  | "boards"
  | "objects"
  | "relations"
  | "placements"
  | "sections"
  | "boardViewStates"
  | "discussions"
  | "discussionOutcomes"
  | "decisions"
  | "decisionAnalysisRuns"
  | "messages"
  | "proposals"
  | "history"
  | "auditEvents"
  | "entityChanges"
  | "attachments";

export interface DatabaseRecordMap {
  workspaces: Workspace;
  boards: Board;
  objects: KnowledgeObject;
  relations: Relation;
  placements: BoardPlacement;
  sections: Section;
  boardViewStates: BoardViewState;
  discussions: Discussion;
  discussionOutcomes: DiscussionOutcome;
  decisions: Decision;
  decisionAnalysisRuns: DecisionAnalysisRun;
  messages: Message;
  proposals: AIProposalRecord;
  history: HistoryEntry;
  auditEvents: AuditEvent;
  entityChanges: EntityChangeAudit;
  attachments: Attachment;
}

export type DatabaseRecord<K extends keyof DatabaseRecordMap> = DatabaseRecordMap[K];

export interface TransactionContext {
  now(): Timestamp;
  newId(): string;
  newRevision(): string;

  get<K extends TableName>(
    table: K,
    id: string,
  ): Promise<DatabaseRecord<K> | undefined>;
  add<K extends TableName>(table: K, record: DatabaseRecord<K>): Promise<void>;
  put<K extends TableName>(table: K, record: DatabaseRecord<K>): Promise<void>;
  delete<K extends TableName>(table: K, id: string): Promise<void>;

  listPlacementsByBoard(boardId: BoardId): Promise<BoardPlacement[]>;
  listPlacementsByObject(objectId: ObjectId): Promise<BoardPlacement[]>;
  listPlacementsBySection(sectionId: SectionId): Promise<BoardPlacement[]>;
  listRelationsByObject(objectId: ObjectId): Promise<Relation[]>;
  listRelationsByWorkspace(workspaceId: string): Promise<Relation[]>;
  findRelation(
    workspaceId: string,
    sourceObjectId: ObjectId,
    targetObjectId: ObjectId,
    type: string,
  ): Promise<Relation | undefined>;
  findMessageByRequestId(
    discussionId: string,
    requestId: string,
  ): Promise<Message | undefined>;
  listOutcomesByDiscussion(
    discussionId: DiscussionId,
  ): Promise<DiscussionOutcome[]>;
  findOutcomeByCaptureKey(
    discussionId: DiscussionId,
    captureKey: string,
  ): Promise<DiscussionOutcome | undefined>;
  listHistory(workspaceId: string): Promise<HistoryEntry[]>;
  listHistoryMeta(workspaceId: string): Promise<HistoryMetaEntry[]>;
  listDecisionAnalysisRuns(
    decisionId: string,
  ): Promise<DecisionAnalysisRun[]>;
  listObjectsByIds(ids: ObjectId[]): Promise<KnowledgeObject[]>;
}

export interface TransactionRunner {
  run<T>(
    tables: readonly TableName[],
    fn: (tx: TransactionContext) => Promise<T>,
  ): Promise<T>;
}
