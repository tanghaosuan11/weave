import type { CommandHandler } from "../handler.js";
import type {
  RemoveObjectAnnotationCommand,
  UpdateObjectAnnotationCommand,
} from "../types.js";
import { assertRevision, fail, requireEntity } from "../errors.js";
import {
  resolveObjectAnnotations,
  type KnowledgeObject,
  type ObjectAnnotation,
} from "../../../domain/knowledge/types.js";

/**
 * User edits to AI additions keep the original AI text and mark the current
 * annotation as user-edited. The body is never touched.
 */
export const updateObjectAnnotationHandler: CommandHandler<UpdateObjectAnnotationCommand> =
  {
    type: "update_object_annotation",
    tables: ["objects"],
    undoable: true,
    async handle(command, tx) {
      const object = requireEntity(
        await tx.get("objects", command.objectId),
        "Object not found",
      );
      assertRevision(command.expectedRevision, object.revision, "object");
      const annotations = resolveObjectAnnotations(object);
      const index = annotations.findIndex(
        (annotation) => annotation.id === command.annotationId,
      );
      if (index < 0) fail("NOT_FOUND", "Annotation not found");
      const annotation = annotations[index]!;
      if (annotation.removedAt !== undefined) {
        fail("VALIDATION_FAILED", "Annotation was removed");
      }
      const text = command.text.trim();
      if (text === annotation.text) {
        return {
          boardId: null,
          result: { objectId: object.id, workspaceId: object.workspaceId },
        };
      }

      const now = tx.now();
      const updated: ObjectAnnotation = {
        ...annotation,
        text,
        originalText: annotation.originalText ?? annotation.text,
        editedAt: now,
        editedBy: { type: "user" },
      };
      const next = [...annotations];
      next[index] = updated;
      await tx.put("objects", {
        ...object,
        annotations: next,
        updatedAt: now,
        revision: tx.newRevision(),
      } as KnowledgeObject);
      return {
        boardId: null,
        result: { objectId: object.id, workspaceId: object.workspaceId },
      };
    },
  };

/**
 * Removal is a tombstone, not a destructive delete, so the AI-origin text and
 * proposal link remain available for audit and undo.
 */
export const removeObjectAnnotationHandler: CommandHandler<RemoveObjectAnnotationCommand> =
  {
    type: "remove_object_annotation",
    tables: ["objects"],
    undoable: true,
    async handle(command, tx) {
      const object = requireEntity(
        await tx.get("objects", command.objectId),
        "Object not found",
      );
      assertRevision(command.expectedRevision, object.revision, "object");
      const annotations = resolveObjectAnnotations(object);
      const index = annotations.findIndex(
        (annotation) => annotation.id === command.annotationId,
      );
      if (index < 0) fail("NOT_FOUND", "Annotation not found");
      const annotation = annotations[index]!;
      if (annotation.removedAt !== undefined) {
        fail("VALIDATION_FAILED", "Annotation was already removed");
      }

      const now = tx.now();
      const next = [...annotations];
      next[index] = {
        ...annotation,
        removedAt: now,
        removedBy: { type: "user" },
      };
      await tx.put("objects", {
        ...object,
        annotations: next,
        updatedAt: now,
        revision: tx.newRevision(),
      } as KnowledgeObject);
      return {
        boardId: null,
        result: { objectId: object.id, workspaceId: object.workspaceId },
      };
    },
  };
