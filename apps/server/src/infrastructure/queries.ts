import { and, asc, desc, eq, sql } from "drizzle-orm";
import type {
  AnnotationTrace,
  Attachment,
  Board,
  BoardSnapshot,
  BoardViewState,
  Discussion,
  DiscussionOutcome,
  Decision,
  DecisionAnalysisRun,
  HistoryEntry,
  HistoryListPage,
  HistoryState,
  HistorySummary,
  KnowledgeObject,
  KnowledgeSource,
  Message,
  ObjectTrace,
  ProposalGeneration,
  Relation,
  RelationTrace,
  Section,
  BoardPlacement,
  AIProposalRecord,
  AuditEvent,
  EntityChangeAudit,
  HistoryTableName,
  TraceItem,
  Workspace,
} from "@thinking/core";
import {
  normalizeDiscussionSummary,
  resolveObjectAnnotations,
} from "@thinking/core";
import { redactAgentRunForExport } from "../agent/agent-run-redaction.js";
import type { AgentRunRecord } from "../agent/contracts.js";
import type { AppDb } from "./db/client.js";
import * as tables from "./db/schema.js";

function parse<T>(payload: string): T {
  return JSON.parse(payload) as T;
}

function parseDiscussion(payload: string): Discussion {
  const discussion = parse<Discussion>(payload);
  const summary = normalizeDiscussionSummary(discussion.summary);
  return summary ? { ...discussion, summary } : { ...discussion, summary: undefined };
}

function traceExcerpt(text: string, limit = 280): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  return normalized.length > limit
    ? `${normalized.slice(0, limit)}…`
    : normalized;
}

function resolveTraceContentOrigins(
  db: AppDb,
  sources: KnowledgeSource[] | undefined,
): { items: TraceItem[]; missing: number } {
  const items: TraceItem[] = [];
  let missing = 0;
  for (const source of sources ?? []) {
    const discussionRow = db
      .select()
      .from(tables.discussions)
      .where(eq(tables.discussions.id, source.discussionId))
      .get();
    const messageRow = db
      .select()
      .from(tables.messages)
      .where(eq(tables.messages.id, source.messageId))
      .get();
    if (!discussionRow || !messageRow) {
      missing += 1;
      continue;
    }
    const discussion = parseDiscussion(discussionRow.payload);
    const message = parse<Message>(messageRow.payload);
    if (message.discussionId !== source.discussionId) {
      missing += 1;
      continue;
    }
    items.push({
      id: `content:${source.discussionId}:${source.messageId}`,
      kind: "content_origin",
      attribution: "system_recorded",
      source: {
        kind: "message",
        id: message.id,
        discussionId: discussion.id,
        discussionTitle: discussion.title,
        discussionBoardId: discussion.boardId,
        messageId: message.id,
        messageRole: message.role,
        excerpt: traceExcerpt(message.content),
        timestamp: message.createdAt,
        revision: message.revision,
      },
    });
  }
  return { items, missing };
}

function resolveTraceGeneration(
  db: AppDb,
  generatedBy: ProposalGeneration | undefined,
): { items: TraceItem[]; missing: boolean } {
  if (!generatedBy) return { items: [], missing: false };
  const proposalRow = db
    .select()
    .from(tables.proposals)
    .where(eq(tables.proposals.id, generatedBy.proposalId))
    .get();
  if (!proposalRow) return { items: [], missing: true };
  const proposal = parse<AIProposalRecord>(proposalRow.payload);
  const discussionRow = db
    .select()
    .from(tables.discussions)
    .where(eq(tables.discussions.id, proposal.discussionId))
    .get();
  const discussion = discussionRow
    ? parseDiscussion(discussionRow.payload)
    : null;
  return {
    missing: false,
    items: [
      {
        id: `generation:${proposal.id}:${generatedBy.operationId}`,
        kind: "generation",
        attribution: "system_generated",
        source: {
          kind: "proposal",
          id: proposal.id,
          proposalId: proposal.id,
          operationId: generatedBy.operationId,
          discussionId: proposal.discussionId,
          discussionTitle: discussion?.title,
          discussionBoardId: discussion?.boardId,
          messageId: proposal.assistantMessageId,
          messageRole: proposal.assistantMessageId
            ? "assistant"
            : undefined,
          title: discussion?.title,
          excerpt: traceExcerpt(proposal.draft.summary),
          ...(proposal.inputDependencies &&
          proposal.inputDependencies.length > 0
            ? { inputDependencies: proposal.inputDependencies }
            : {}),
          timestamp: proposal.createdAt,
        },
      },
    ],
  };
}

function resolveEntityChangeTraceItems(
  db: AppDb,
  entityTable: HistoryTableName,
  entityId: string,
  options?: { excludeFields?: ReadonlySet<string> },
): TraceItem[] {
  const changes = db
    .select()
    .from(tables.entityChanges)
    .where(
      and(
        eq(tables.entityChanges.entityTable, entityTable),
        eq(tables.entityChanges.entityId, entityId),
      ),
    )
    .orderBy(
      asc(tables.entityChanges.createdAt),
      sql`entity_changes.rowid`,
    )
    .all()
    .map((row) => parse<EntityChangeAudit>(row.payload));
  const items: TraceItem[] = [];
  for (const change of changes) {
    if (change.changeType !== "updated") continue;
    const fields = change.changedFields.filter(
      (field) => !options?.excludeFields?.has(field),
    );
    if (fields.length === 0) continue;
    items.push({
      id: `modification:change:${change.id}`,
      kind: "modification",
      attribution: "system_recorded",
      source: {
        kind: "entity_change",
        id: change.id,
        entityChangeId: change.id,
        action: change.changeType,
        changedFields: fields,
        commandId: change.commandId,
        commandType: change.commandType,
        actor: change.actor,
        timestamp: change.createdAt,
        ...(change.proposalId ? { proposalId: change.proposalId } : {}),
        ...(change.operationIds && change.operationIds.length > 0
          ? { operationIds: change.operationIds }
          : {}),
      },
    });
  }
  return items;
}

export function createQueries(db: AppDb) {
  const attachDecisionRuns = (decision: Decision): Decision => {
    const runs = db
      .select()
      .from(tables.decisionAnalysisRuns)
      .where(eq(tables.decisionAnalysisRuns.decisionId, decision.id))
      .orderBy(asc(tables.decisionAnalysisRuns.createdAt))
      .all()
      .map((row) => parse<DecisionAnalysisRun>(row.payload));
    if (runs.length === 0) return decision;
    return { ...decision, analysisRuns: runs };
  };

  const summarizeHistoryRow = (row: {
    id: string;
    sequence: number | null;
    status: string | null;
    createdAt: number;
    payload: string;
  }): HistorySummary => {
    const payload = parse<HistoryEntry>(row.payload);
    let created = 0;
    let updated = 0;
    let deleted = 0;
    for (const change of payload.changes ?? []) {
      if (change.before == null && change.after != null) created += 1;
      else if (change.before != null && change.after == null) deleted += 1;
      else if (change.before != null && change.after != null) updated += 1;
    }
    const status =
      row.status === "undone" || row.status === "applied"
        ? row.status
        : payload.status;
    return {
      id: row.id,
      sequence: row.sequence ?? payload.sequence ?? 0,
      commandType: payload.commandType,
      groupId: payload.groupId ?? null,
      status,
      createdAt: row.createdAt,
      undoneAt: payload.undoneAt ?? null,
      boardId: payload.boardId ?? null,
      changeCounts: { created, updated, deleted },
    };
  };

  return {
    getWorkspace(): Workspace | null {
      const row = db.select().from(tables.workspaces).all()[0];
      return row ? parse(row.payload) : null;
    },

    listBoards(workspaceId: string): Board[] {
      return db
        .select()
        .from(tables.boards)
        .where(eq(tables.boards.workspaceId, workspaceId))
        .orderBy(desc(tables.boards.updatedAt))
        .all()
        .map((row) => parse<Board>(row.payload));
    },

    getBoard(boardId: string): Board | null {
      const row = db
        .select()
        .from(tables.boards)
        .where(eq(tables.boards.id, boardId))
        .get();
      return row ? parse(row.payload) : null;
    },

    getBoardSnapshot(boardId: string): BoardSnapshot | null {
      const board = this.getBoard(boardId);
      if (!board) return null;

      const placementRows = db
        .select()
        .from(tables.placements)
        .where(eq(tables.placements.boardId, boardId))
        .all();
      const placements = placementRows.map((row) =>
        parse<BoardPlacement>(row.payload),
      );
      const sections = db
        .select()
        .from(tables.sections)
        .where(eq(tables.sections.boardId, boardId))
        .all()
        .map((row) => parse<Section>(row.payload));
      const viewRow = db
        .select()
        .from(tables.boardViewStates)
        .where(eq(tables.boardViewStates.boardId, boardId))
        .get();
      const viewState = viewRow
        ? parse<BoardViewState>(viewRow.payload)
        : null;

      const objectIdSet = new Set(
        placements.map((placement) => placement.objectId),
      );
      const knowledgeObjects = db
        .select()
        .from(tables.objects)
        .where(eq(tables.objects.workspaceId, board.workspaceId))
        .all()
        .map((row) => parse<KnowledgeObject>(row.payload));
      const objectMap = new Map(
        knowledgeObjects.map((object) => [object.id, object]),
      );
      const knowledgeRelations = db
        .select()
        .from(tables.relations)
        .where(eq(tables.relations.workspaceId, board.workspaceId))
        .all()
        .map((row) => parse<Relation>(row.payload));
      const relations = knowledgeRelations.filter(
        (rel) =>
          objectIdSet.has(rel.sourceObjectId) &&
          objectIdSet.has(rel.targetObjectId),
      );

      return {
        board,
        viewState,
        sections,
        placements: placements
          .map((placement) => {
            const object = objectMap.get(placement.objectId);
            if (!object) return null;
            return { placement, object };
          })
          .filter((item): item is NonNullable<typeof item> => item != null),
        relations,
        knowledgeRelations,
        knowledgeObjects,
      };
    },

    getObject(objectId: string): KnowledgeObject | null {
      const row = db
        .select()
        .from(tables.objects)
        .where(eq(tables.objects.id, objectId))
        .get();
      return row ? parse(row.payload) : null;
    },

    getRelation(relationId: string): Relation | null {
      const row = db
        .select()
        .from(tables.relations)
        .where(eq(tables.relations.id, relationId))
        .get();
      return row ? parse<Relation>(row.payload) : null;
    },

    getObjectTrace(
      objectId: string,
      _boardId?: string | null,
    ): ObjectTrace | null {
      const objectRow = db
        .select()
        .from(tables.objects)
        .where(eq(tables.objects.id, objectId))
        .get();
      if (!objectRow) return null;
      const object = parse<KnowledgeObject>(objectRow.payload);

      const content = resolveTraceContentOrigins(db, object.sources);
      const contentOrigins = content.items;
      const missingContentSources = content.missing;
      const generated = resolveTraceGeneration(db, object.generatedBy);
      const generation = generated.items;
      const missingGenerationProposal = generated.missing;

      const support: ObjectTrace["support"] = [];
      const relations = db
        .select()
        .from(tables.relations)
        .where(eq(tables.relations.workspaceId, object.workspaceId))
        .all()
        .map((row) => parse<Relation>(row.payload));
      for (const relation of relations) {
        if (
          relation.type !== "supports" ||
          (relation.sourceObjectId !== object.id &&
            relation.targetObjectId !== object.id)
        ) {
          continue;
        }
        const outgoing = relation.sourceObjectId === object.id;
        const otherObjectId = outgoing
          ? relation.targetObjectId
          : relation.sourceObjectId;
        const other = this.getObject(otherObjectId);
        if (!other) continue;
        support.push({
          id: `support:${relation.id}`,
          kind: "support",
          attribution: "system_recorded",
          source: {
            kind: "relation",
            id: relation.id,
            relationId: relation.id,
            relationType: relation.type,
            direction: outgoing ? "outgoing" : "incoming",
            objectId: other.id,
            objectTitle: other.title,
            excerpt: relation.statement
              ? traceExcerpt(relation.statement)
              : undefined,
            revision: relation.revision,
          },
        });
      }

      const modifications: ObjectTrace["modifications"] = [
        ...resolveObjectAnnotations(object).map((annotation) => {
          const change = annotation.removedAt
            ? ("removed" as const)
            : annotation.editedAt
              ? ("edited" as const)
              : ("created" as const);
          return {
            id: `modification:${annotation.id}`,
            kind: "modification" as const,
            attribution: "system_recorded" as const,
            source: {
              kind: "annotation" as const,
              id: annotation.id,
              annotationId: annotation.id,
              change,
              excerpt: traceExcerpt(annotation.text),
              originalExcerpt: annotation.originalText
                ? traceExcerpt(annotation.originalText)
                : undefined,
              timestamp:
                annotation.removedAt ??
                annotation.editedAt ??
                annotation.createdAt,
              proposalId: annotation.proposalId,
            },
          };
        }),
        ...resolveEntityChangeTraceItems(db, "objects", object.id, {
          // Annotation edits have their own structured trace entries above.
          excludeFields: new Set(["annotations"]),
        }),
      ].sort(
        (left, right) =>
          (left.source.timestamp ?? 0) - (right.source.timestamp ?? 0),
      );

      const notices: ObjectTrace["notices"] = [];
      if (missingContentSources > 0) {
        notices.push({
          code: "missing_content_sources",
          count: missingContentSources,
        });
      }
      if (missingGenerationProposal) {
        notices.push({ code: "missing_generation_proposal" });
      }
      if (object.updatedAt > object.createdAt) {
        notices.push({ code: "object_modified" });
      }

      return {
        subject: {
          kind: "object",
          id: object.id,
          objectType: object.type,
          title: object.title,
          revision: object.revision,
          createdAt: object.createdAt,
          updatedAt: object.updatedAt,
          origin: object.origin,
        },
        contentOrigins,
        generation,
        support,
        context: [],
        modifications,
        notices,
      };
    },

    getRelationTrace(relationId: string): RelationTrace | null {
      const relationRow = db
        .select()
        .from(tables.relations)
        .where(eq(tables.relations.id, relationId))
        .get();
      if (!relationRow) return null;
      const relation = parse<Relation>(relationRow.payload);
      const sourceObject = this.getObject(relation.sourceObjectId);
      const targetObject = this.getObject(relation.targetObjectId);
      if (!sourceObject || !targetObject) return null;

      const content = resolveTraceContentOrigins(db, relation.sources);
      const generated = resolveTraceGeneration(db, relation.generatedBy);
      const notices: RelationTrace["notices"] = [];
      if (content.missing > 0) {
        notices.push({
          code: "missing_content_sources",
          count: content.missing,
        });
      }
      if (generated.missing) {
        notices.push({ code: "missing_generation_proposal" });
      }
      if (relation.updatedAt > relation.createdAt) {
        notices.push({ code: "entity_modified" });
      }

      return {
        subject: {
          kind: "relation",
          id: relation.id,
          relationType: relation.type,
          ...(relation.statement !== undefined
            ? { statement: relation.statement }
            : {}),
          reviewStatus: relation.reviewStatus,
          revision: relation.revision,
          createdAt: relation.createdAt,
          updatedAt: relation.updatedAt,
          sourceObject: {
            id: sourceObject.id,
            title: sourceObject.title,
            objectType: sourceObject.type,
            revision: sourceObject.revision,
          },
          targetObject: {
            id: targetObject.id,
            title: targetObject.title,
            objectType: targetObject.type,
            revision: targetObject.revision,
          },
        },
        contentOrigins: content.items,
        generation: generated.items,
        support: [],
        context: [],
        modifications: resolveEntityChangeTraceItems(
          db,
          "relations",
          relation.id,
        ),
        notices,
      };
    },

    getAnnotationTrace(
      objectId: string,
      annotationId: string,
    ): AnnotationTrace | null {
      const object = this.getObject(objectId);
      if (!object) return null;
      const annotation = resolveObjectAnnotations(object).find(
        (item) => item.id === annotationId,
      );
      if (!annotation) return null;

      const content = resolveTraceContentOrigins(db, annotation.sources);
      const generated = resolveTraceGeneration(db, annotation.generatedBy);
      const modifications: AnnotationTrace["modifications"] = [];
      if (annotation.editedAt !== undefined) {
        modifications.push({
          id: `modification:${annotation.id}:edited`,
          kind: "modification",
          attribution: "system_recorded",
          source: {
            kind: "annotation",
            id: annotation.id,
            annotationId: annotation.id,
            change: "edited",
            excerpt: traceExcerpt(annotation.text),
            originalExcerpt: annotation.originalText
              ? traceExcerpt(annotation.originalText)
              : undefined,
            timestamp: annotation.editedAt,
            proposalId: annotation.proposalId,
          },
        });
      }
      if (annotation.removedAt !== undefined) {
        modifications.push({
          id: `modification:${annotation.id}:removed`,
          kind: "modification",
          attribution: "system_recorded",
          source: {
            kind: "annotation",
            id: annotation.id,
            annotationId: annotation.id,
            change: "removed",
            excerpt: traceExcerpt(annotation.text),
            timestamp: annotation.removedAt,
            proposalId: annotation.proposalId,
          },
        });
      }

      const notices: AnnotationTrace["notices"] = [];
      if (content.missing > 0) {
        notices.push({
          code: "missing_content_sources",
          count: content.missing,
        });
      }
      if (generated.missing) {
        notices.push({ code: "missing_generation_proposal" });
      }

      return {
        subject: {
          kind: "annotation",
          id: annotation.id,
          objectId: object.id,
          objectTitle: object.title,
          objectRevision: object.revision,
          text: annotation.text,
          ...(annotation.originalText !== undefined
            ? { originalText: annotation.originalText }
            : {}),
          createdAt: annotation.createdAt,
          ...(annotation.editedAt !== undefined
            ? { editedAt: annotation.editedAt }
            : {}),
          ...(annotation.removedAt !== undefined
            ? { removedAt: annotation.removedAt }
            : {}),
        },
        contentOrigins: content.items,
        generation: generated.items,
        support: [],
        context: [],
        modifications,
        notices,
      };
    },

    listDiscussions(boardId: string): Discussion[] {
      return db
        .select()
        .from(tables.discussions)
        .where(eq(tables.discussions.boardId, boardId))
        .orderBy(desc(tables.discussions.updatedAt))
        .all()
        .map((row) => parseDiscussion(row.payload));
    },

    getHistoryState(workspaceId: string): HistoryState {
      const rows = db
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
          status: (row.status === "undone" ? "undone" : "applied") as
            | "applied"
            | "undone",
          createdAt: row.createdAt,
        }));

      let seenUndone = false;
      for (const row of rows) {
        if (row.status === "undone") {
          seenUndone = true;
        } else if (seenUndone) {
          return { canUndo: false, canRedo: false };
        }
      }

      const summaryForMeta = (
        meta: (typeof rows)[number],
      ): HistorySummary | undefined => {
        const row = db
          .select()
          .from(tables.history)
          .where(eq(tables.history.id, meta.id))
          .get();
        return row ? summarizeHistoryRow(row) : undefined;
      };

      const undoMeta = [...rows]
        .reverse()
        .find((entry) => entry.status === "applied");
      const redoMeta = rows.find((entry) => entry.status === "undone");
      const undoEntry = undoMeta ? summaryForMeta(undoMeta) : undefined;
      const redoEntry = redoMeta ? summaryForMeta(redoMeta) : undefined;
      return {
        canUndo: Boolean(undoEntry),
        canRedo: Boolean(redoEntry),
        ...(undoEntry ? { undoEntry } : {}),
        ...(redoEntry ? { redoEntry } : {}),
      };
    },

    getHistory(
      workspaceId: string,
      options?: { limit?: number },
    ): HistoryListPage {
      const requested = options?.limit ?? 50;
      const limit = Number.isFinite(requested)
        ? Math.min(200, Math.max(1, Math.floor(requested)))
        : 50;
      const stats = db
        .select({
          totalEntries: sql<number>`COUNT(*)`,
          totalBytes: sql<number>`COALESCE(SUM(LENGTH(payload)), 0)`,
        })
        .from(tables.history)
        .where(eq(tables.history.workspaceId, workspaceId))
        .get();
      const entries = db
        .select()
        .from(tables.history)
        .where(eq(tables.history.workspaceId, workspaceId))
        .orderBy(desc(tables.history.sequence))
        .limit(limit)
        .all()
        .map((row) => summarizeHistoryRow(row));
      return {
        entries,
        totalEntries: Number(stats?.totalEntries ?? 0),
        totalBytes: Number(stats?.totalBytes ?? 0),
        limit,
      };
    },

    listAuditEvents(
      workspaceId: string,
      options?: { limit?: number },
    ): AuditEvent[] {
      const requested = options?.limit ?? 100;
      const limit = Number.isFinite(requested)
        ? Math.min(200, Math.max(1, Math.floor(requested)))
        : 100;
      return db
        .select()
        .from(tables.auditEvents)
        .where(eq(tables.auditEvents.workspaceId, workspaceId))
        .orderBy(desc(tables.auditEvents.createdAt), desc(tables.auditEvents.id))
        .limit(limit)
        .all()
        .map((row) => parse<AuditEvent>(row.payload));
    },

    listEntityChanges(
      workspaceId: string,
      options?: {
        entityTable?: HistoryTableName;
        entityId?: string;
        limit?: number;
      },
    ): EntityChangeAudit[] {
      const requested = options?.limit ?? 100;
      const limit = Number.isFinite(requested)
        ? Math.min(500, Math.max(1, Math.floor(requested)))
        : 100;
      const conditions = [eq(tables.entityChanges.workspaceId, workspaceId)];
      if (options?.entityTable) {
        conditions.push(
          eq(tables.entityChanges.entityTable, options.entityTable),
        );
      }
      if (options?.entityId) {
        conditions.push(eq(tables.entityChanges.entityId, options.entityId));
      }
      return db
        .select()
        .from(tables.entityChanges)
        .where(and(...conditions))
        .orderBy(
          asc(tables.entityChanges.createdAt),
          sql`entity_changes.rowid`,
        )
        .limit(limit)
        .all()
        .map((row) => parse<EntityChangeAudit>(row.payload));
    },

    getDiscussion(discussionId: string): Discussion | null {
      const row = db
        .select()
        .from(tables.discussions)
        .where(eq(tables.discussions.id, discussionId))
        .get();
      return row ? parseDiscussion(row.payload) : null;
    },

    getDecision(decisionId: string): Decision | null {
      const row = db
        .select()
        .from(tables.decisions)
        .where(eq(tables.decisions.id, decisionId))
        .get();
      return row ? attachDecisionRuns(parse<Decision>(row.payload)) : null;
    },

    listDecisionsByBoard(boardId: string): Decision[] {
      return db
        .select()
        .from(tables.decisions)
        .where(eq(tables.decisions.boardId, boardId))
        .orderBy(desc(tables.decisions.updatedAt))
        .all()
        .map((row) => attachDecisionRuns(parse<Decision>(row.payload)));
    },

    getDecisionByDiscussionId(discussionId: string): Decision | null {
      const rows = db
        .select()
        .from(tables.decisions)
        .where(eq(tables.decisions.primaryDiscussionId, discussionId))
        .orderBy(desc(tables.decisions.updatedAt))
        .all()
        .map((row) => attachDecisionRuns(parse<Decision>(row.payload)));
      return rows.find((decision) => !decision.archivedAt) ?? rows[0] ?? null;
    },

    listMessages(discussionId: string): Message[] {
      return db
        .select()
        .from(tables.messages)
        .where(eq(tables.messages.discussionId, discussionId))
        .orderBy(asc(tables.messages.createdAt))
        .all()
        .map((row) => parse(row.payload));
    },

    getMessage(messageId: string): Message | null {
      const row = db
        .select()
        .from(tables.messages)
        .where(eq(tables.messages.id, messageId))
        .get();
      return row ? parse(row.payload) : null;
    },

    listDiscussionOutcomes(discussionId: string): DiscussionOutcome[] {
      return db
        .select()
        .from(tables.discussionOutcomes)
        .where(eq(tables.discussionOutcomes.discussionId, discussionId))
        .orderBy(asc(tables.discussionOutcomes.createdAt))
        .all()
        .map((row) => parse<DiscussionOutcome>(row.payload));
    },

    listProposals(discussionId: string): AIProposalRecord[] {
      return db
        .select()
        .from(tables.proposals)
        .where(eq(tables.proposals.discussionId, discussionId))
        .orderBy(desc(tables.proposals.createdAt))
        .all()
        .map((row) => parse(row.payload));
    },

    getProposal(proposalId: string): AIProposalRecord | null {
      const row = db
        .select()
        .from(tables.proposals)
        .where(eq(tables.proposals.id, proposalId))
        .get();
      return row ? parse(row.payload) : null;
    },

    exportWorkspace(workspaceId: string) {
      const workspaces = db
        .select()
        .from(tables.workspaces)
        .where(eq(tables.workspaces.id, workspaceId))
        .all()
        .map((r) => parse(r.payload));
      const boards = db
        .select()
        .from(tables.boards)
        .where(eq(tables.boards.workspaceId, workspaceId))
        .all()
        .map((r) => parse(r.payload));
      const boardIds = new Set((boards as Board[]).map((b) => b.id));
      return {
        schemaVersion: 3 as const,
        exportedAt: Date.now(),
        workspaceId,
        data: {
          workspaces,
          boards,
          objects: db
            .select()
            .from(tables.objects)
            .where(eq(tables.objects.workspaceId, workspaceId))
            .all()
            .map((r) => parse(r.payload)),
          relations: db
            .select()
            .from(tables.relations)
            .where(eq(tables.relations.workspaceId, workspaceId))
            .all()
            .map((r) => parse(r.payload)),
          placements: db
            .select()
            .from(tables.placements)
            .where(eq(tables.placements.workspaceId, workspaceId))
            .all()
            .map((r) => parse(r.payload)),
          sections: db
            .select()
            .from(tables.sections)
            .where(eq(tables.sections.workspaceId, workspaceId))
            .all()
            .map((r) => parse(r.payload)),
          boardViewStates: db
            .select()
            .from(tables.boardViewStates)
            .all()
            .map((r) => parse<BoardViewState>(r.payload))
            .filter((v) => boardIds.has(v.boardId)),
          discussions: db
            .select()
            .from(tables.discussions)
            .where(eq(tables.discussions.workspaceId, workspaceId))
            .all()
            .map((r) => parseDiscussion(r.payload)),
          messages: db
            .select()
            .from(tables.messages)
            .where(eq(tables.messages.workspaceId, workspaceId))
            .all()
            .map((r) => parse(r.payload)),
          discussionOutcomes: db
            .select()
            .from(tables.discussionOutcomes)
            .where(eq(tables.discussionOutcomes.workspaceId, workspaceId))
            .orderBy(asc(tables.discussionOutcomes.createdAt))
            .all()
            .map((r) => parse<DiscussionOutcome>(r.payload)),
          decisions: db
            .select()
            .from(tables.decisions)
            .where(eq(tables.decisions.workspaceId, workspaceId))
            .orderBy(desc(tables.decisions.updatedAt))
            .all()
            .map((r) => attachDecisionRuns(parse<Decision>(r.payload))),
          proposals: db
            .select()
            .from(tables.proposals)
            .where(eq(tables.proposals.workspaceId, workspaceId))
            .all()
            .map((r) => parse(r.payload)),
          auditEvents: db
            .select()
            .from(tables.auditEvents)
            .where(eq(tables.auditEvents.workspaceId, workspaceId))
            .orderBy(asc(tables.auditEvents.createdAt))
            .all()
            .map((r) => parse<AuditEvent>(r.payload)),
          entityChanges: db
            .select()
            .from(tables.entityChanges)
            .where(eq(tables.entityChanges.workspaceId, workspaceId))
            .orderBy(
              asc(tables.entityChanges.createdAt),
              sql`entity_changes.rowid`,
            )
            .all()
            .map((r) => parse<EntityChangeAudit>(r.payload)),
          attachments: db
            .select()
            .from(tables.attachments)
            .where(eq(tables.attachments.workspaceId, workspaceId))
            .all()
            .map((r) => {
              const meta = parse<Attachment>(r.payload);
              const bytes = r.bytes ? Buffer.from(r.bytes) : null;
              return {
                attachment: meta,
                data: bytes ? bytes.toString("base64") : "",
              };
            }),
          agentRuns: db
            .select()
            .from(tables.agentRuns)
            .where(eq(tables.agentRuns.workspaceId, workspaceId))
            .orderBy(asc(tables.agentRuns.createdAt))
            .all()
            .map((r) =>
              redactAgentRunForExport(parse<AgentRunRecord>(r.payload)),
            ),
          agentToolInvocations: db
            .select()
            .from(tables.agentToolInvocations)
            .where(
              eq(tables.agentToolInvocations.workspaceId, workspaceId),
            )
            .orderBy(asc(tables.agentToolInvocations.startedAt))
            .all()
            .map((r) => parse(r.payload)),
          agentSessionOperations: db
            .select()
            .from(tables.agentSessionOperations)
            .orderBy(asc(tables.agentSessionOperations.createdAt))
            .all()
            .map((r) => parse(r.payload)),
        },
      };
    },
  };
}

export type Queries = ReturnType<typeof createQueries>;
