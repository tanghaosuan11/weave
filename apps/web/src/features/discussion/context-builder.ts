import {
  activeObjectAnnotations,
  resolveObjectDetails,
  type AIContext,
  type BuildContextInput,
  type ContextBuilder,
  type DiscussionContextSnapshot,
  type KnowledgeObject,
  type Relation,
} from "@thinking/core";
import { api } from "../../infrastructure/http/api";

const MAX_BODY = 1200;
const MAX_CONTEXT_CHARS = 12_000;
const MAX_RELATED = 12;
const MAX_MESSAGES = 8;
const MAX_ANNOTATION_CHARS = 500;
const MAX_ANNOTATIONS = 3;

function excerpt(text: string, max = MAX_BODY): string {
  const t = text.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max)}…[truncated]`;
}

export const contextBuilder: ContextBuilder = {
  async build(input: BuildContextInput) {
    const snapshot = await api.getBoardSnapshot(input.boardId);
    const selectedIds =
      input.selectedObjectIds.length > 0
        ? input.selectedObjectIds
        : (input.visibleObjectIds ?? []).slice(0, 6);

    const selectedObjects: KnowledgeObject[] = [];
    for (const id of selectedIds) {
      const fromBoard = snapshot.placements.find((p) => p.object.id === id);
      const object = fromBoard?.object ?? (await api.getObject(id).catch(() => null));
      if (object) selectedObjects.push(object);
    }

    const focusIds = new Set(selectedObjects.map((o) => o.id));
    const relatedIds = new Set<string>();
    const relations: Relation[] = [];

    for (const rel of snapshot.relations) {
      if (focusIds.has(rel.sourceObjectId) || focusIds.has(rel.targetObjectId)) {
        relations.push(rel);
        if (!focusIds.has(rel.sourceObjectId)) relatedIds.add(rel.sourceObjectId);
        if (!focusIds.has(rel.targetObjectId)) relatedIds.add(rel.targetObjectId);
      }
    }

    const relatedObjects: KnowledgeObject[] = [];
    for (const id of [...relatedIds].slice(0, MAX_RELATED)) {
      const fromBoard = snapshot.placements.find((p) => p.object.id === id);
      const object = fromBoard?.object ?? (await api.getObject(id).catch(() => null));
      if (object) relatedObjects.push(object);
    }

    const messages = (await api.listMessages(input.discussionId))
      .filter((m) => m.role === "user" || m.status === "complete")
      .slice(-(input.historyMessageLimit ?? MAX_MESSAGES));

    let budget = MAX_CONTEXT_CHARS;
    let annotationBudget = 3000;
    const contextAnnotations = (object: KnowledgeObject) => {
      const annotations = [];
      for (const annotation of activeObjectAnnotations(object).slice(
        -MAX_ANNOTATIONS,
      )) {
        if (annotationBudget <= 0) break;
        const text = excerpt(
          annotation.text,
          Math.min(MAX_ANNOTATION_CHARS, annotationBudget),
        );
        if (!text) continue;
        annotationBudget -= text.length;
        annotations.push({
          text,
          origin: annotation.origin,
          createdAt: annotation.createdAt,
          ...(annotation.editedAt !== undefined
            ? { editedAt: annotation.editedAt }
            : {}),
        });
      }
      return annotations;
    };
    const selected = selectedObjects.map((o) => {
      const bodyExcerpt = excerpt(o.body.text, Math.min(MAX_BODY, budget));
      budget -= bodyExcerpt.length;
      return {
        id: o.id,
        revision: o.revision,
        type: o.type,
        title: o.title,
        bodyExcerpt,
        details: resolveObjectDetails(o.type, o.details),
        origin: o.origin,
        annotations: contextAnnotations(o),
      };
    });

    const related = relatedObjects.map((o) => {
      const bodyExcerpt = excerpt(
        o.body.text,
        Math.min(400, Math.max(80, budget)),
      );
      budget -= bodyExcerpt.length;
      return {
        id: o.id,
        revision: o.revision,
        type: o.type,
        title: o.title,
        bodyExcerpt,
        details: resolveObjectDetails(o.type, o.details),
        origin: o.origin,
        annotations: contextAnnotations(o),
      };
    });

    const context: AIContext = {
      board: {
        id: snapshot.board.id,
        title: snapshot.board.title,
        revision: snapshot.board.revision,
      },
      selectedObjects: selected,
      relatedObjects: related,
      relations: relations.map((r) => ({
        id: r.id,
        revision: r.revision,
        sourceObjectId: r.sourceObjectId,
        targetObjectId: r.targetObjectId,
        type: r.type,
        ...(r.statement !== undefined ? { statement: r.statement } : {}),
        reviewStatus: r.reviewStatus,
        origin: r.origin,
      })),
      recentMessages: messages.map((m) => ({
        role: m.role,
        content: m.content.slice(0, 2000),
      })),
    };

    const discussionSnapshot: DiscussionContextSnapshot = {
      boardId: snapshot.board.id,
      selectedObjectIds: selectedIds,
      objects: [...selected, ...related].map((o) => ({
        objectId: o.id,
        revision: o.revision,
        type: o.type,
        title: o.title,
        excerpt: o.bodyExcerpt,
        origin: o.origin,
      })),
      relations: context.relations.map((r) => ({
        relationId: r.id,
        revision: r.revision,
        sourceObjectId: r.sourceObjectId,
        targetObjectId: r.targetObjectId,
        type: r.type,
        ...(r.statement !== undefined ? { statement: r.statement } : {}),
        reviewStatus: r.reviewStatus,
        origin: r.origin,
      })),
      recentMessages: messages.map((m) => ({
        messageId: m.id,
        role: m.role,
        content: m.content.slice(0, 2000),
      })),
      boardRevision: snapshot.board.updatedAt,
      createdAt: Date.now(),
    };

    return { context, snapshot: discussionSnapshot };
  },
};
