import { and, asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type {
  BoardPlacement,
  DatabaseRecord,
  DiscussionOutcome,
  HistoryEntry,
  HistoryMetaEntry,
  KnowledgeObject,
  Message,
  Relation,
  TableName,
  TransactionContext,
  TransactionRunner,
} from "@thinking/core";
import type { AppDb, SqliteDb } from "./client.js";
import * as tables from "./schema.js";
import {
  createWriteCoordinator,
  type WriteCoordinator,
} from "./write-coordinator.js";

type PayloadRow = { payload: string };

function parse<T>(row: PayloadRow | undefined): T | undefined {
  if (!row) return undefined;
  return JSON.parse(row.payload) as T;
}

function encode(record: unknown): string {
  return JSON.stringify(record);
}

function recordId(table: TableName, record: DatabaseRecord<TableName>): string {
  if (table === "boardViewStates") {
    return (record as { boardId: string }).boardId;
  }
  return (record as { id: string }).id;
}

export function createSqliteTransactionRunner(
  db: AppDb,
  sqlite: SqliteDb,
  coordinator: WriteCoordinator = createWriteCoordinator(sqlite),
): TransactionRunner {
  const createTx = (): TransactionContext => ({
    now: () => Date.now(),
    newId: () => randomUUID(),
    newRevision: () => randomUUID(),

    async get(table, id) {
      switch (table) {
        case "workspaces":
          return parse(
            db.select().from(tables.workspaces).where(eq(tables.workspaces.id, id)).get(),
          );
        case "boards":
          return parse(
            db.select().from(tables.boards).where(eq(tables.boards.id, id)).get(),
          );
        case "objects":
          return parse(
            db.select().from(tables.objects).where(eq(tables.objects.id, id)).get(),
          );
        case "relations":
          return parse(
            db.select().from(tables.relations).where(eq(tables.relations.id, id)).get(),
          );
        case "placements":
          return parse(
            db.select().from(tables.placements).where(eq(tables.placements.id, id)).get(),
          );
        case "sections":
          return parse(
            db.select().from(tables.sections).where(eq(tables.sections.id, id)).get(),
          );
        case "boardViewStates":
          return parse(
            db
              .select()
              .from(tables.boardViewStates)
              .where(eq(tables.boardViewStates.boardId, id))
              .get(),
          );
        case "discussions":
          return parse(
            db
              .select()
              .from(tables.discussions)
              .where(eq(tables.discussions.id, id))
              .get(),
          );
        case "discussionOutcomes":
          return parse(
            db
              .select()
              .from(tables.discussionOutcomes)
              .where(eq(tables.discussionOutcomes.id, id))
              .get(),
          );
        case "decisions":
          return parse(
            db
              .select()
              .from(tables.decisions)
              .where(eq(tables.decisions.id, id))
              .get(),
          );
        case "decisionAnalysisRuns":
          return parse(
            db
              .select()
              .from(tables.decisionAnalysisRuns)
              .where(eq(tables.decisionAnalysisRuns.id, id))
              .get(),
          );
        case "messages":
          return parse(
            db.select().from(tables.messages).where(eq(tables.messages.id, id)).get(),
          );
        case "proposals":
          return parse(
            db.select().from(tables.proposals).where(eq(tables.proposals.id, id)).get(),
          );
        case "history":
          return parse(
            db.select().from(tables.history).where(eq(tables.history.id, id)).get(),
          );
        case "auditEvents":
          return parse(
            db
              .select()
              .from(tables.auditEvents)
              .where(eq(tables.auditEvents.id, id))
              .get(),
          );
        case "entityChanges":
          return parse(
            db
              .select()
              .from(tables.entityChanges)
              .where(eq(tables.entityChanges.id, id))
              .get(),
          );
        case "attachments":
          return parse(
            db
              .select()
              .from(tables.attachments)
              .where(eq(tables.attachments.id, id))
              .get(),
          );
        default:
          return undefined;
      }
    },

    async add(table, record) {
      await insertRow(db, table, record, "insert");
    },

    async put(table, record) {
      await insertRow(db, table, record, "upsert");
    },

    async delete(table, id) {
      switch (table) {
        case "workspaces":
          db.delete(tables.workspaces).where(eq(tables.workspaces.id, id)).run();
          break;
        case "boards":
          db.delete(tables.boards).where(eq(tables.boards.id, id)).run();
          break;
        case "objects":
          db.delete(tables.objects).where(eq(tables.objects.id, id)).run();
          break;
        case "relations":
          db.delete(tables.relations).where(eq(tables.relations.id, id)).run();
          break;
        case "placements":
          db.delete(tables.placements).where(eq(tables.placements.id, id)).run();
          break;
        case "sections":
          db.delete(tables.sections).where(eq(tables.sections.id, id)).run();
          break;
        case "boardViewStates":
          db
            .delete(tables.boardViewStates)
            .where(eq(tables.boardViewStates.boardId, id))
            .run();
          break;
        case "discussions":
          db.delete(tables.discussions).where(eq(tables.discussions.id, id)).run();
          break;
        case "discussionOutcomes":
          db
            .delete(tables.discussionOutcomes)
            .where(eq(tables.discussionOutcomes.id, id))
            .run();
          break;
        case "decisions":
          db.delete(tables.decisions).where(eq(tables.decisions.id, id)).run();
          break;
        case "decisionAnalysisRuns":
          db.delete(tables.decisionAnalysisRuns)
            .where(eq(tables.decisionAnalysisRuns.id, id))
            .run();
          break;
        case "messages":
          db.delete(tables.messages).where(eq(tables.messages.id, id)).run();
          break;
        case "proposals":
          db.delete(tables.proposals).where(eq(tables.proposals.id, id)).run();
          break;
        case "history":
          db.delete(tables.history).where(eq(tables.history.id, id)).run();
          break;
        case "auditEvents":
          db.delete(tables.auditEvents)
            .where(eq(tables.auditEvents.id, id))
            .run();
          break;
        case "entityChanges":
          db.delete(tables.entityChanges)
            .where(eq(tables.entityChanges.id, id))
            .run();
          break;
        case "attachments":
          db.delete(tables.attachments).where(eq(tables.attachments.id, id)).run();
          break;
      }
    },

    async listPlacementsByBoard(boardId) {
      return db
        .select()
        .from(tables.placements)
        .where(eq(tables.placements.boardId, boardId))
        .all()
        .map((row) => JSON.parse(row.payload) as BoardPlacement);
    },

    async listPlacementsByObject(objectId) {
      return db
        .select()
        .from(tables.placements)
        .where(eq(tables.placements.objectId, objectId))
        .all()
        .map((row) => JSON.parse(row.payload) as BoardPlacement);
    },

    async listPlacementsBySection(sectionId) {
      return db
        .select()
        .from(tables.placements)
        .where(eq(tables.placements.sectionId, sectionId))
        .all()
        .map((row) => JSON.parse(row.payload) as BoardPlacement);
    },

    async listRelationsByObject(objectId) {
      const asSource = db
        .select()
        .from(tables.relations)
        .where(eq(tables.relations.sourceObjectId, objectId))
        .all();
      const asTarget = db
        .select()
        .from(tables.relations)
        .where(eq(tables.relations.targetObjectId, objectId))
        .all();
      const map = new Map<string, Relation>();
      for (const row of [...asSource, ...asTarget]) {
        const rel = JSON.parse(row.payload) as Relation;
        map.set(rel.id, rel);
      }
      return [...map.values()];
    },

    async listRelationsByWorkspace(workspaceId) {
      return db
        .select()
        .from(tables.relations)
        .where(eq(tables.relations.workspaceId, workspaceId))
        .all()
        .map((row) => JSON.parse(row.payload) as Relation);
    },

    async findRelation(workspaceId, sourceObjectId, targetObjectId, type) {
      const row = db
        .select()
        .from(tables.relations)
        .where(
          and(
            eq(tables.relations.workspaceId, workspaceId),
            eq(tables.relations.sourceObjectId, sourceObjectId),
            eq(tables.relations.targetObjectId, targetObjectId),
            eq(tables.relations.type, type),
          ),
        )
        .get();
      return parse<Relation>(row);
    },

    async findMessageByRequestId(discussionId, requestId) {
      const row = db
        .select()
        .from(tables.messages)
        .where(
          and(
            eq(tables.messages.discussionId, discussionId),
            eq(tables.messages.requestId, requestId),
          ),
        )
        .get();
      return parse<Message>(row);
    },

    async listOutcomesByDiscussion(discussionId) {
      return db
        .select()
        .from(tables.discussionOutcomes)
        .where(eq(tables.discussionOutcomes.discussionId, discussionId))
        .orderBy(asc(tables.discussionOutcomes.createdAt))
        .all()
        .map((row) => JSON.parse(row.payload) as DiscussionOutcome);
    },

    async findOutcomeByCaptureKey(discussionId, captureKey) {
      const row = db
        .select()
        .from(tables.discussionOutcomes)
        .where(
          and(
            eq(tables.discussionOutcomes.discussionId, discussionId),
            eq(tables.discussionOutcomes.captureKey, captureKey),
          ),
        )
        .get();
      return parse<DiscussionOutcome>(row);
    },

    async listHistory(workspaceId) {
      return db
        .select()
        .from(tables.history)
        .where(eq(tables.history.workspaceId, workspaceId))
        .all()
        .map((row) => {
          const entry = JSON.parse(row.payload) as HistoryEntry;
          return {
            ...entry,
            sequence: row.sequence ?? entry.sequence ?? 0,
            status:
              row.status === "undone" || row.status === "applied"
                ? row.status
                : entry.status,
          };
        });
    },

    async listHistoryMeta(workspaceId) {
      return db
        .select({
          id: tables.history.id,
          sequence: tables.history.sequence,
          status: tables.history.status,
          createdAt: tables.history.createdAt,
        })
        .from(tables.history)
        .where(eq(tables.history.workspaceId, workspaceId))
        .orderBy(asc(tables.history.sequence))
        .all()
        .map((row) => ({
          id: row.id,
          sequence: row.sequence ?? 0,
          status: row.status === "undone" ? "undone" : "applied",
          createdAt: row.createdAt,
        })) satisfies HistoryMetaEntry[];
    },

    async listDecisionAnalysisRuns(decisionId) {
      return db
        .select()
        .from(tables.decisionAnalysisRuns)
        .where(eq(tables.decisionAnalysisRuns.decisionId, decisionId))
        .orderBy(asc(tables.decisionAnalysisRuns.createdAt))
        .all()
        .map((row) => parse(row) as never);
    },

    async listObjectsByIds(ids) {
      const result: KnowledgeObject[] = [];
      for (const id of ids) {
        const row = db
          .select()
          .from(tables.objects)
          .where(eq(tables.objects.id, id))
          .get();
        const object = parse<KnowledgeObject>(row);
        if (object) result.push(object);
      }
      return result;
    },
  });

  return {
    async run(_tables, fn) {
      return coordinator.runTransaction(async () => fn(createTx()));
    },
  };
}

function insertRow(
  db: AppDb,
  table: TableName,
  record: DatabaseRecord<TableName>,
  mode: "insert" | "upsert",
) {
  const payload = encode(record);
  const id = recordId(table, record);

  switch (table) {
    case "workspaces": {
      const r = record as DatabaseRecord<"workspaces">;
      const values = { id: r.id, updatedAt: r.updatedAt, payload };
      if (mode === "insert") db.insert(tables.workspaces).values(values).run();
      else
        db.insert(tables.workspaces)
          .values(values)
          .onConflictDoUpdate({
            target: tables.workspaces.id,
            set: { updatedAt: r.updatedAt, payload },
          })
          .run();
      break;
    }
    case "boards": {
      const r = record as DatabaseRecord<"boards">;
      const values = {
        id: r.id,
        workspaceId: r.workspaceId,
        updatedAt: r.updatedAt,
        payload,
      };
      if (mode === "insert") db.insert(tables.boards).values(values).run();
      else
        db.insert(tables.boards)
          .values(values)
          .onConflictDoUpdate({
            target: tables.boards.id,
            set: {
              workspaceId: r.workspaceId,
              updatedAt: r.updatedAt,
              payload,
            },
          })
          .run();
      break;
    }
    case "objects": {
      const r = record as DatabaseRecord<"objects">;
      const values = {
        id: r.id,
        workspaceId: r.workspaceId,
        type: r.type,
        updatedAt: r.updatedAt,
        payload,
      };
      if (mode === "insert") db.insert(tables.objects).values(values).run();
      else
        db.insert(tables.objects)
          .values(values)
          .onConflictDoUpdate({
            target: tables.objects.id,
            set: {
              workspaceId: r.workspaceId,
              type: r.type,
              updatedAt: r.updatedAt,
              payload,
            },
          })
          .run();
      break;
    }
    case "relations": {
      const r = record as DatabaseRecord<"relations">;
      const values = {
        id: r.id,
        workspaceId: r.workspaceId,
        sourceObjectId: r.sourceObjectId,
        targetObjectId: r.targetObjectId,
        type: r.type,
        payload,
      };
      if (mode === "insert") db.insert(tables.relations).values(values).run();
      else
        db.insert(tables.relations)
          .values(values)
          .onConflictDoUpdate({
            target: tables.relations.id,
            set: {
              workspaceId: r.workspaceId,
              sourceObjectId: r.sourceObjectId,
              targetObjectId: r.targetObjectId,
              type: r.type,
              payload,
            },
          })
          .run();
      break;
    }
    case "placements": {
      const r = record as DatabaseRecord<"placements">;
      const values = {
        id: r.id,
        workspaceId: r.workspaceId,
        boardId: r.boardId,
        objectId: r.objectId,
        sectionId: r.sectionId,
        updatedAt: r.updatedAt,
        payload,
      };
      if (mode === "insert") db.insert(tables.placements).values(values).run();
      else
        db.insert(tables.placements)
          .values(values)
          .onConflictDoUpdate({
            target: tables.placements.id,
            set: {
              workspaceId: r.workspaceId,
              boardId: r.boardId,
              objectId: r.objectId,
              sectionId: r.sectionId,
              updatedAt: r.updatedAt,
              payload,
            },
          })
          .run();
      break;
    }
    case "sections": {
      const r = record as DatabaseRecord<"sections">;
      const values = {
        id: r.id,
        workspaceId: r.workspaceId,
        boardId: r.boardId,
        updatedAt: r.updatedAt,
        payload,
      };
      if (mode === "insert") db.insert(tables.sections).values(values).run();
      else
        db.insert(tables.sections)
          .values(values)
          .onConflictDoUpdate({
            target: tables.sections.id,
            set: {
              workspaceId: r.workspaceId,
              boardId: r.boardId,
              updatedAt: r.updatedAt,
              payload,
            },
          })
          .run();
      break;
    }
    case "boardViewStates": {
      const r = record as DatabaseRecord<"boardViewStates">;
      const values = {
        boardId: r.boardId,
        updatedAt: r.updatedAt,
        payload,
      };
      if (mode === "insert") db.insert(tables.boardViewStates).values(values).run();
      else
        db.insert(tables.boardViewStates)
          .values(values)
          .onConflictDoUpdate({
            target: tables.boardViewStates.boardId,
            set: { updatedAt: r.updatedAt, payload },
          })
          .run();
      break;
    }
    case "discussions": {
      const r = record as DatabaseRecord<"discussions">;
      const values = {
        id: r.id,
        workspaceId: r.workspaceId,
        boardId: r.boardId,
        updatedAt: r.updatedAt,
        payload,
      };
      if (mode === "insert") db.insert(tables.discussions).values(values).run();
      else
        db.insert(tables.discussions)
          .values(values)
          .onConflictDoUpdate({
            target: tables.discussions.id,
            set: {
              workspaceId: r.workspaceId,
              boardId: r.boardId,
              updatedAt: r.updatedAt,
              payload,
            },
          })
          .run();
      break;
    }
    case "discussionOutcomes": {
      const r = record as DatabaseRecord<"discussionOutcomes">;
      const values = {
        id: r.id,
        workspaceId: r.workspaceId,
        discussionId: r.discussionId,
        captureKey: r.captureKey,
        kind: r.kind,
        status: r.status,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        payload,
      };
      if (mode === "insert") {
        db.insert(tables.discussionOutcomes).values(values).run();
      } else {
        db.insert(tables.discussionOutcomes)
          .values(values)
          .onConflictDoUpdate({
            target: tables.discussionOutcomes.id,
            set: {
              workspaceId: r.workspaceId,
              discussionId: r.discussionId,
              captureKey: r.captureKey,
              kind: r.kind,
              status: r.status,
              createdAt: r.createdAt,
              updatedAt: r.updatedAt,
              payload,
            },
          })
          .run();
      }
      break;
    }
    case "decisions": {
      const r = record as DatabaseRecord<"decisions">;
      const values = {
        id: r.id,
        workspaceId: r.workspaceId,
        boardId: r.boardId,
        primaryDiscussionId: r.primaryDiscussionId,
        updatedAt: r.updatedAt,
        payload,
      };
      if (mode === "insert") {
        db.insert(tables.decisions).values(values).run();
      } else {
        db.insert(tables.decisions)
          .values(values)
          .onConflictDoUpdate({
            target: tables.decisions.id,
            set: {
              workspaceId: r.workspaceId,
              boardId: r.boardId,
              primaryDiscussionId: r.primaryDiscussionId,
              updatedAt: r.updatedAt,
              payload,
            },
          })
          .run();
      }
      break;
    }
    case "decisionAnalysisRuns": {
      const r = record as DatabaseRecord<"decisionAnalysisRuns">;
      const values = {
        id: r.id,
        decisionId: r.decisionId,
        createdAt: r.createdAt,
        payload,
      };
      if (mode === "insert") {
        db.insert(tables.decisionAnalysisRuns).values(values).run();
      } else {
        db.insert(tables.decisionAnalysisRuns)
          .values(values)
          .onConflictDoUpdate({
            target: tables.decisionAnalysisRuns.id,
            set: {
              decisionId: r.decisionId,
              createdAt: r.createdAt,
              payload,
            },
          })
          .run();
      }
      break;
    }
    case "messages": {
      const r = record as DatabaseRecord<"messages">;
      const values = {
        id: r.id,
        workspaceId: r.workspaceId,
        discussionId: r.discussionId,
        requestId: r.role === "assistant" ? r.requestId : null,
        createdAt: r.createdAt,
        payload,
      };
      if (mode === "insert") db.insert(tables.messages).values(values).run();
      else
        db.insert(tables.messages)
          .values(values)
          .onConflictDoUpdate({
            target: tables.messages.id,
            set: {
              workspaceId: r.workspaceId,
              discussionId: r.discussionId,
              requestId: r.role === "assistant" ? r.requestId : null,
              createdAt: r.createdAt,
              payload,
            },
          })
          .run();
      break;
    }
    case "proposals": {
      const r = record as DatabaseRecord<"proposals">;
      const values = {
        id: r.id,
        workspaceId: r.workspaceId,
        boardId: r.boardId,
        discussionId: r.discussionId,
        status: r.status,
        createdAt: r.createdAt,
        payload,
      };
      if (mode === "insert") db.insert(tables.proposals).values(values).run();
      else
        db.insert(tables.proposals)
          .values(values)
          .onConflictDoUpdate({
            target: tables.proposals.id,
            set: {
              workspaceId: r.workspaceId,
              boardId: r.boardId,
              discussionId: r.discussionId,
              status: r.status,
              createdAt: r.createdAt,
              payload,
            },
          })
          .run();
      break;
    }
    case "auditEvents": {
      const r = record as DatabaseRecord<"auditEvents">;
      const values = {
        id: r.id,
        workspaceId: r.workspaceId,
        boardId: r.boardId,
        kind: r.kind,
        commandType: r.commandType,
        createdAt: r.createdAt,
        payload,
      };
      if (mode === "insert") {
        db.insert(tables.auditEvents).values(values).run();
      } else {
        db.insert(tables.auditEvents)
          .values(values)
          .onConflictDoUpdate({
            target: tables.auditEvents.id,
            set: {
              workspaceId: r.workspaceId,
              boardId: r.boardId,
              kind: r.kind,
              commandType: r.commandType,
              createdAt: r.createdAt,
              payload,
            },
          })
          .run();
      }
      break;
    }
    case "entityChanges": {
      const r = record as DatabaseRecord<"entityChanges">;
      const values = {
        id: r.id,
        workspaceId: r.workspaceId,
        boardId: r.boardId,
        entityTable: r.entityTable,
        entityId: r.entityId,
        commandId: r.commandId,
        commandType: r.commandType,
        createdAt: r.createdAt,
        payload,
      };
      if (mode === "insert") {
        db.insert(tables.entityChanges).values(values).run();
      } else {
        db.insert(tables.entityChanges)
          .values(values)
          .onConflictDoUpdate({
            target: tables.entityChanges.id,
            set: {
              workspaceId: r.workspaceId,
              boardId: r.boardId,
              entityTable: r.entityTable,
              entityId: r.entityId,
              commandId: r.commandId,
              commandType: r.commandType,
              createdAt: r.createdAt,
              payload,
            },
          })
          .run();
      }
      break;
    }
    case "history": {
      const r = record as DatabaseRecord<"history">;
      const values = {
        id: r.id,
        workspaceId: r.workspaceId,
        boardId: r.boardId,
        createdAt: r.createdAt,
        sequence: r.sequence,
        status: r.status,
        groupId: r.groupId,
        payload,
      };
      if (mode === "insert") db.insert(tables.history).values(values).run();
      else
        db.insert(tables.history)
          .values(values)
          .onConflictDoUpdate({
            target: tables.history.id,
            set: {
              workspaceId: r.workspaceId,
              boardId: r.boardId,
              createdAt: r.createdAt,
              sequence: r.sequence,
              status: r.status,
              groupId: r.groupId,
              payload,
            },
          })
          .run();
      break;
    }
    case "attachments": {
      const r = record as DatabaseRecord<"attachments">;
      const meta = {
        id: r.id,
        workspaceId: r.workspaceId,
        filename: r.filename,
        mimeType: r.mimeType,
        size: r.size,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        revision: r.revision,
        ...(r.checksum !== undefined ? { checksum: r.checksum } : {}),
      };
      // Attachments are normally written via AttachmentStore (outside CommandBus).
      // History/import paths only persist metadata; bytes stay null unless provided.
      const rawBytes = null as Buffer | null;
      const values = {
        id: r.id,
        workspaceId: r.workspaceId,
        mimeType: r.mimeType,
        createdAt: r.createdAt,
        payload: JSON.stringify(meta),
        bytes: rawBytes,
      };
      if (mode === "insert") db.insert(tables.attachments).values(values).run();
      else
        db.insert(tables.attachments)
          .values(values)
          .onConflictDoUpdate({
            target: tables.attachments.id,
            set: {
              workspaceId: r.workspaceId,
              mimeType: r.mimeType,
              createdAt: r.createdAt,
              payload: values.payload,
              bytes: values.bytes,
            },
          })
          .run();
      break;
    }
  }
}
