import type { CommandHandler } from "../handler.js";
import type { RecordRevisitReviewCommand } from "../types.js";
import { assertRevision, fail, requireEntity } from "../errors.js";
import type {
  KnowledgeObject,
  RevisitReview,
} from "../../../domain/knowledge/types.js";

const MAX_REVIEWS = 20;

export const recordRevisitReviewHandler: CommandHandler<RecordRevisitReviewCommand> =
  {
    type: "record_revisit_review",
    tables: ["objects", "placements"],
    undoable: false,
    async handle(command, tx) {
      const object = requireEntity(
        await tx.get("objects", command.objectId),
        "Object not found",
      );
      assertRevision(command.objectRevision, object.revision, "object");
      if (
        command.nextReviewAt !== undefined &&
        command.outcome !== "still_valid"
      ) {
        fail(
          "VALIDATION_FAILED",
          "nextReviewAt only applies to still_valid reviews",
        );
      }
      const placements = await tx.listPlacementsByBoard(command.boardId);
      if (!placements.some((placement) => placement.objectId === object.id)) {
        fail("INVALID_REFERENCE", "Object is not on this board");
      }
      const now = tx.now();
      const review: RevisitReview = {
        id: tx.newId(),
        candidateKey: command.candidateKey,
        objectRevision: command.objectRevision,
        outcome: command.outcome,
        ...(command.note ? { note: command.note } : {}),
        ...(command.nextReviewAt !== undefined
          ? { nextReviewAt: command.nextReviewAt }
          : {}),
        reviewedAt: now,
        reviewedBy: { type: "user" },
      };
      const next: KnowledgeObject = {
        ...object,
        revisitReviews: [...(object.revisitReviews ?? []), review].slice(
          -MAX_REVIEWS,
        ),
        updatedAt: now,
        revision: tx.newRevision(),
      };
      await tx.put("objects", next);
      return {
        boardId: command.boardId,
        result: {
          objectId: object.id,
          workspaceId: object.workspaceId,
          reviewId: review.id,
          revision: next.revision,
        },
      };
    },
  };
