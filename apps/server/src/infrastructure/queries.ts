import { asc, desc, eq } from "drizzle-orm";
import type {
  Attachment,
  Board,
  BoardSnapshot,
  BoardViewState,
  Discussion,
  DiscussionOutcome,
  Decision,
  KnowledgeObject,
  Message,
  ObjectTrace,
  Relation,
  Section,
  BoardPlacement,
  AIProposalRecord,
  Workspace,
} from "@thinking/core";
import {
  normalizeDiscussionSummary,
  resolveObjectAnnotations,
} from "@thinking/core";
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

export function createQueries(db: AppDb) {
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

      const objectIds = placements.map((p) => p.objectId);
      const objectMap = new Map<string, KnowledgeObject>();
      for (const id of objectIds) {
        const row = db
          .select()
          .from(tables.objects)
          .where(eq(tables.objects.id, id))
          .get();
        if (row) objectMap.set(id, parse(row.payload));
      }

      const objectIdSet = new Set(objectIds);
      const relations = db
        .select()
        .from(tables.relations)
        .where(eq(tables.relations.workspaceId, board.workspaceId))
        .all()
        .map((row) => parse<Relation>(row.payload))
        .filter(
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

    getObjectTrace(
      objectId: string,
      boardId?: string | null,
    ): ObjectTrace | null {
      const objectRow = db
        .select()
        .from(tables.objects)
        .where(eq(tables.objects.id, objectId))
        .get();
      if (!objectRow) return null;
      const object = parse<KnowledgeObject>(objectRow.payload);

      const contentOrigins: ObjectTrace["contentOrigins"] = [];
      let missingContentSources = 0;
      for (const source of object.sources ?? []) {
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
          missingContentSources += 1;
          continue;
        }
        const discussion = parseDiscussion(discussionRow.payload);
        const message = parse<Message>(messageRow.payload);
        if (message.discussionId !== source.discussionId) {
          missingContentSources += 1;
          continue;
        }
        contentOrigins.push({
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

      const generation: ObjectTrace["generation"] = [];
      let missingGenerationProposal = false;
      if (object.generatedBy) {
        const proposalRow = db
          .select()
          .from(tables.proposals)
          .where(eq(tables.proposals.id, object.generatedBy.proposalId))
          .get();
        if (!proposalRow) {
          missingGenerationProposal = true;
        } else {
          const proposal = parse<AIProposalRecord>(proposalRow.payload);
          const discussionRow = db
            .select()
            .from(tables.discussions)
            .where(eq(tables.discussions.id, proposal.discussionId))
            .get();
          const discussion = discussionRow
            ? parseDiscussion(discussionRow.payload)
            : null;
          generation.push({
            id: `generation:${proposal.id}:${object.generatedBy.operationId}`,
            kind: "generation",
            attribution: "system_generated",
            source: {
              kind: "proposal",
              id: proposal.id,
              proposalId: proposal.id,
              operationId: object.generatedBy.operationId,
              discussionId: proposal.discussionId,
              discussionTitle: discussion?.title,
              discussionBoardId: discussion?.boardId,
              messageId: proposal.assistantMessageId,
              messageRole: proposal.assistantMessageId
                ? "assistant"
                : undefined,
              title: discussion?.title,
              excerpt: traceExcerpt(proposal.draft.summary),
              timestamp: proposal.createdAt,
            },
          });
        }
      }

      const support: ObjectTrace["support"] = [];
      if (boardId) {
        const snapshot = this.getBoardSnapshot(boardId);
        if (
          snapshot?.placements.some(
            (placement) => placement.object.id === object.id,
          )
        ) {
          for (const relation of snapshot.relations) {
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
            const other = snapshot.placements.find(
              (placement) => placement.object.id === otherObjectId,
            )?.object;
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
        }
      }

      const modifications: ObjectTrace["modifications"] =
        resolveObjectAnnotations(object).map((annotation) => {
          const change = annotation.removedAt
            ? ("removed" as const)
            : annotation.editedAt
              ? ("edited" as const)
              : ("created" as const);
          return {
            id: `modification:${annotation.id}`,
            kind: "modification",
            attribution: "system_recorded",
            source: {
              kind: "annotation",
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
        });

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

    listDiscussions(boardId: string): Discussion[] {
      return db
        .select()
        .from(tables.discussions)
        .where(eq(tables.discussions.boardId, boardId))
        .orderBy(desc(tables.discussions.updatedAt))
        .all()
        .map((row) => parseDiscussion(row.payload));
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
      return row ? parse<Decision>(row.payload) : null;
    },

    listDecisionsByBoard(boardId: string): Decision[] {
      return db
        .select()
        .from(tables.decisions)
        .where(eq(tables.decisions.boardId, boardId))
        .orderBy(desc(tables.decisions.updatedAt))
        .all()
        .map((row) => parse<Decision>(row.payload));
    },

    getDecisionByDiscussionId(discussionId: string): Decision | null {
      const rows = db
        .select()
        .from(tables.decisions)
        .where(eq(tables.decisions.primaryDiscussionId, discussionId))
        .orderBy(desc(tables.decisions.updatedAt))
        .all()
        .map((row) => parse<Decision>(row.payload));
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
            .map((r) => parse<Decision>(r.payload)),
          proposals: db
            .select()
            .from(tables.proposals)
            .where(eq(tables.proposals.workspaceId, workspaceId))
            .all()
            .map((r) => parse(r.payload)),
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
        },
      };
    },
  };
}

export type Queries = ReturnType<typeof createQueries>;
