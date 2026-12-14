import type { CommandHandler } from "../handler.js";
import type {
  DismissDiscussionOutcomeCommand,
  KeepDiscussionOutcomeCommand,
  RestoreDiscussionOutcomeCommand,
  UpdateDiscussionOutcomeCommand,
} from "../types.js";
import { assertRevision, fail, requireEntity } from "../errors.js";
import {
  buildDiscussionOutcomeCaptureKey,
  type DiscussionOutcome,
  type DiscussionOutcomeKind,
} from "../../../domain/discussion/outcome.js";
import type { Actor } from "../../../domain/common/types.js";

const USER_ACTOR: Actor = { type: "user" };

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)];
}

function defaultKind(
  command: KeepDiscussionOutcomeCommand,
): DiscussionOutcomeKind {
  if (command.kind) return command.kind;
  return command.capturedFrom.category === "unresolved"
    ? "open_question"
    : "finding";
}

async function assertSourceMessages(
  tx: import("../../ports/transaction.js").TransactionContext,
  discussionId: string,
  sourceMessageIds: string[],
  coveredThroughMessageId: string,
): Promise<void> {
  for (const messageId of sourceMessageIds) {
    const message = requireEntity(
      await tx.get("messages", messageId),
      `Source message ${messageId} not found`,
    );
    if (message.discussionId !== discussionId) {
      fail(
        "INVALID_REFERENCE",
        `Source message ${messageId} is outside this discussion`,
      );
    }
  }
  const coverage = requireEntity(
    await tx.get("messages", coveredThroughMessageId),
    "Summary coverage message not found",
  );
  if (coverage.discussionId !== discussionId) {
    fail(
      "INVALID_REFERENCE",
      "Summary coverage message is outside this discussion",
    );
  }
}

export const keepDiscussionOutcomeHandler: CommandHandler<KeepDiscussionOutcomeCommand> =
  {
    type: "keep_discussion_outcome",
    tables: ["discussions", "messages", "discussionOutcomes"],
    undoable: false,
    async handle(command, tx) {
      const discussion = requireEntity(
        await tx.get("discussions", command.discussionId),
        "Discussion not found",
      );
      const text = command.text.trim();
      if (!text) {
        fail("VALIDATION_FAILED", "Outcome text required");
      }
      const sourceMessageIds = uniqueIds(command.sourceMessageIds);
      if (sourceMessageIds.length === 0) {
        fail("VALIDATION_FAILED", "At least one source message is required");
      }
      if (sourceMessageIds.length > 4) {
        fail("VALIDATION_FAILED", "Too many source messages");
      }
      await assertSourceMessages(
        tx,
        discussion.id,
        sourceMessageIds,
        command.capturedFrom.coveredThroughMessageId,
      );

      const captureKey = buildDiscussionOutcomeCaptureKey({
        discussionId: discussion.id,
        category: command.capturedFrom.category,
        text,
        sourceMessageIds,
      });
      const existing = await tx.findOutcomeByCaptureKey(
        discussion.id,
        captureKey,
      );
      const now = tx.now();

      if (existing) {
        if (existing.status === "dismissed") {
          const restored: DiscussionOutcome = {
            ...existing,
            status: "kept",
            keptAt: now,
            updatedAt: now,
            revision: tx.newRevision(),
          };
          delete restored.dismissedAt;
          await tx.put("discussionOutcomes", restored);
          return {
            boardId: discussion.boardId,
            result: {
              workspaceId: discussion.workspaceId,
              outcomeId: restored.id,
              revision: restored.revision,
              reused: true,
              restored: true,
            },
          };
        }
        return {
          boardId: discussion.boardId,
          result: {
            workspaceId: discussion.workspaceId,
            outcomeId: existing.id,
            revision: existing.revision,
            reused: true,
            restored: false,
          },
        };
      }

      const outcome: DiscussionOutcome = {
        id: tx.newId(),
        workspaceId: discussion.workspaceId,
        discussionId: discussion.id,
        kind: defaultKind(command),
        text,
        status: "kept",
        // V1 only captures summary claims; the text was authored by the AI.
        origin: { type: "ai" },
        keptBy: USER_ACTOR,
        sourceMessageIds,
        capturedFrom: command.capturedFrom,
        captureKey,
        keptAt: now,
        createdAt: now,
        updatedAt: now,
        revision: tx.newRevision(),
      };
      await tx.add("discussionOutcomes", outcome);
      return {
        boardId: discussion.boardId,
        result: {
          workspaceId: discussion.workspaceId,
          outcomeId: outcome.id,
          revision: outcome.revision,
          reused: false,
          restored: false,
        },
      };
    },
  };

export const updateDiscussionOutcomeHandler: CommandHandler<UpdateDiscussionOutcomeCommand> =
  {
    type: "update_discussion_outcome",
    tables: ["discussionOutcomes"],
    undoable: false,
    async handle(command, tx) {
      const outcome = requireEntity(
        await tx.get("discussionOutcomes", command.outcomeId),
        "Discussion outcome not found",
      );
      assertRevision(
        command.expectedRevision,
        outcome.revision,
        "discussion outcome",
      );
      if (outcome.status === "promoted") {
        fail(
          "VALIDATION_FAILED",
          "Promoted discussion outcomes are read-only",
        );
      }
      if (outcome.status !== "kept") {
        fail(
          "VALIDATION_FAILED",
          "Restore the discussion outcome before editing",
        );
      }
      if (
        command.patch.text === undefined &&
        command.patch.kind === undefined
      ) {
        fail("VALIDATION_FAILED", "patch cannot be empty");
      }

      const nextText = command.patch.text?.trim();
      if (command.patch.text !== undefined && !nextText) {
        fail("VALIDATION_FAILED", "Outcome text required");
      }
      const textChanged =
        nextText !== undefined && nextText !== outcome.text;
      const kindChanged =
        command.patch.kind !== undefined &&
        command.patch.kind !== outcome.kind;
      if (!textChanged && !kindChanged) {
        return {
          boardId: null,
          result: {
            workspaceId: outcome.workspaceId,
            outcomeId: outcome.id,
            revision: outcome.revision,
            changed: false,
          },
        };
      }

      const now = tx.now();
      const next: DiscussionOutcome = {
        ...outcome,
        ...(textChanged && nextText !== undefined
          ? {
              text: nextText,
              originalText: outcome.originalText ?? outcome.text,
            }
          : {}),
        ...(kindChanged && command.patch.kind !== undefined
          ? { kind: command.patch.kind }
          : {}),
        editedAt: now,
        editedBy: USER_ACTOR,
        updatedAt: now,
        revision: tx.newRevision(),
      };
      await tx.put("discussionOutcomes", next);
      return {
        boardId: null,
        result: {
          workspaceId: next.workspaceId,
          outcomeId: next.id,
          revision: next.revision,
          changed: true,
        },
      };
    },
  };

export const dismissDiscussionOutcomeHandler: CommandHandler<DismissDiscussionOutcomeCommand> =
  {
    type: "dismiss_discussion_outcome",
    tables: ["discussionOutcomes"],
    undoable: false,
    async handle(command, tx) {
      const outcome = requireEntity(
        await tx.get("discussionOutcomes", command.outcomeId),
        "Discussion outcome not found",
      );
      assertRevision(
        command.expectedRevision,
        outcome.revision,
        "discussion outcome",
      );
      if (outcome.status === "promoted") {
        fail(
          "VALIDATION_FAILED",
          "Promoted discussion outcomes are read-only",
        );
      }
      if (outcome.status === "dismissed") {
        return {
          boardId: null,
          result: {
            workspaceId: outcome.workspaceId,
            outcomeId: outcome.id,
            revision: outcome.revision,
            changed: false,
          },
        };
      }

      const now = tx.now();
      const next: DiscussionOutcome = {
        ...outcome,
        status: "dismissed",
        dismissedAt: now,
        updatedAt: now,
        revision: tx.newRevision(),
      };
      await tx.put("discussionOutcomes", next);
      return {
        boardId: null,
        result: {
          workspaceId: next.workspaceId,
          outcomeId: next.id,
          revision: next.revision,
          changed: true,
        },
      };
    },
  };

export const restoreDiscussionOutcomeHandler: CommandHandler<RestoreDiscussionOutcomeCommand> =
  {
    type: "restore_discussion_outcome",
    tables: ["discussionOutcomes"],
    undoable: false,
    async handle(command, tx) {
      const outcome = requireEntity(
        await tx.get("discussionOutcomes", command.outcomeId),
        "Discussion outcome not found",
      );
      assertRevision(
        command.expectedRevision,
        outcome.revision,
        "discussion outcome",
      );
      if (outcome.status === "promoted") {
        fail(
          "VALIDATION_FAILED",
          "Promoted discussion outcomes are read-only",
        );
      }
      if (outcome.status === "kept") {
        return {
          boardId: null,
          result: {
            workspaceId: outcome.workspaceId,
            outcomeId: outcome.id,
            revision: outcome.revision,
            changed: false,
          },
        };
      }

      const now = tx.now();
      const next: DiscussionOutcome = {
        ...outcome,
        status: "kept",
        keptAt: now,
        updatedAt: now,
        revision: tx.newRevision(),
      };
      delete next.dismissedAt;
      await tx.put("discussionOutcomes", next);
      return {
        boardId: null,
        result: {
          workspaceId: next.workspaceId,
          outcomeId: next.id,
          revision: next.revision,
          changed: true,
        },
      };
    },
  };
