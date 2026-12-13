import type { CommandHandler } from "../handler.js";
import type {
  CreateDiscussionCommand,
  UpdateDiscussionCommand,
  AppendUserMessageCommand,
  StartAssistantTurnCommand,
  CompleteAssistantTurnCommand,
  FailAssistantTurnCommand,
} from "../types.js";
import { assertRevision, fail, requireEntity } from "../errors.js";
import type { AssistantMessage } from "../../../domain/discussion/types.js";
import {
  computeProposalStatus,
  type AIProposalRecord,
  type ProposalOperationState,
} from "../../../domain/proposal/types.js";

export const createDiscussionHandler: CommandHandler<CreateDiscussionCommand> =
  {
    type: "create_discussion",
    tables: ["boards", "discussions"],
    undoable: false,
    async handle(command, tx) {
      const board = requireEntity(
        await tx.get("boards", command.boardId),
        "Board not found",
      );
      const now = tx.now();
      const id = tx.newId();
      await tx.add("discussions", {
        id,
        workspaceId: board.workspaceId,
        boardId: board.id,
        title: command.title.trim() || "Discussion",
        titleSource: "auto",
        createdAt: now,
        updatedAt: now,
        revision: tx.newRevision(),
      });
      return {
        boardId: board.id,
        result: { discussionId: id, workspaceId: board.workspaceId },
      };
    },
  };

export const updateDiscussionHandler: CommandHandler<UpdateDiscussionCommand> = {
  type: "update_discussion",
  tables: ["discussions"],
  undoable: true,
  async handle(command, tx) {
    const discussion = requireEntity(
      await tx.get("discussions", command.discussionId),
      "Discussion not found",
    );
    assertRevision(command.expectedRevision, discussion.revision, "discussion");
    const { title, titleSource } = command.patch;
    if (title === undefined && titleSource === undefined) {
      fail("VALIDATION_FAILED", "patch cannot be empty");
    }
    const nextTitle = title?.trim() ?? discussion.title;
    if (!nextTitle) {
      fail("VALIDATION_FAILED", "Discussion title required");
    }
    await tx.put("discussions", {
      ...discussion,
      title: nextTitle,
      titleSource:
        titleSource ?? (title !== undefined ? "user" : discussion.titleSource),
      updatedAt: tx.now(),
      revision: tx.newRevision(),
    });
    return {
      boardId: discussion.boardId,
      result: {
        discussionId: discussion.id,
        workspaceId: discussion.workspaceId,
      },
    };
  },
};

export const appendUserMessageHandler: CommandHandler<AppendUserMessageCommand> =
  {
    type: "append_user_message",
    tables: ["discussions", "messages"],
    undoable: false,
    async handle(command, tx) {
      const discussion = requireEntity(
        await tx.get("discussions", command.discussionId),
        "Discussion not found",
      );
      if (!command.content.trim()) {
        fail("VALIDATION_FAILED", "Message content required");
      }
      const now = tx.now();
      const id = tx.newId();
      await tx.add("messages", {
        id,
        workspaceId: discussion.workspaceId,
        discussionId: discussion.id,
        role: "user",
        content: command.content,
        contextSnapshot: command.contextSnapshot,
        status: "complete",
        createdAt: now,
        updatedAt: now,
        revision: tx.newRevision(),
      });
      await tx.put("discussions", {
        ...discussion,
        updatedAt: now,
        revision: tx.newRevision(),
      });
      return {
        boardId: discussion.boardId,
        result: { messageId: id, workspaceId: discussion.workspaceId },
      };
    },
  };

export const startAssistantTurnHandler: CommandHandler<StartAssistantTurnCommand> =
  {
    type: "start_assistant_turn",
    tables: ["discussions", "messages"],
    undoable: false,
    async handle(command, tx) {
      const discussion = requireEntity(
        await tx.get("discussions", command.discussionId),
        "Discussion not found",
      );
      const existing = await tx.findMessageByRequestId(
        discussion.id,
        command.requestId,
      );
      if (existing && existing.role === "assistant") {
        return {
          boardId: discussion.boardId,
          result: {
            messageId: existing.id,
            workspaceId: discussion.workspaceId,
            reused: true,
          },
        };
      }
      const now = tx.now();
      const id = tx.newId();
      const message: AssistantMessage = {
        id,
        workspaceId: discussion.workspaceId,
        discussionId: discussion.id,
        requestId: command.requestId,
        role: "assistant",
        content: "",
        status: "streaming",
        proposalId: null,
        createdAt: now,
        updatedAt: now,
        revision: tx.newRevision(),
      };
      await tx.add("messages", message);
      return {
        boardId: discussion.boardId,
        result: {
          messageId: id,
          workspaceId: discussion.workspaceId,
          reused: false,
        },
      };
    },
  };

export const completeAssistantTurnHandler: CommandHandler<CompleteAssistantTurnCommand> =
  {
    type: "complete_assistant_turn",
    tables: ["messages", "proposals", "discussions"],
    undoable: false,
    async handle(command, tx) {
      const message = requireEntity(
        await tx.get("messages", command.messageId),
        "Message not found",
      );
      if (message.role !== "assistant") {
        fail("VALIDATION_FAILED", "Not an assistant message");
      }
      let proposalId: string | null = null;
      if (command.proposal) {
        proposalId = tx.newId();
        const now = tx.now();
        const operationStates: ProposalOperationState[] =
          command.proposal.draft.operations.map((op) => ({
            opId: op.opId,
            status: "pending" as const,
          }));
        const record: AIProposalRecord = {
          id: proposalId,
          workspaceId: message.workspaceId,
          boardId: command.proposal.boardId,
          discussionId: message.discussionId,
          assistantMessageId: message.id,
          draft: command.proposal.draft,
          status: computeProposalStatus(operationStates),
          operationStates,
          baseBoardRevision: command.proposal.baseBoardRevision,
          baseObjectRevisions: command.proposal.baseObjectRevisions,
          ...(command.proposal.baseRelationRevisions !== undefined
            ? { baseRelationRevisions: command.proposal.baseRelationRevisions }
            : {}),
          createdAt: now,
          updatedAt: now,
          revision: tx.newRevision(),
        };
        await tx.add("proposals", record);
      }
      const updated: AssistantMessage = {
        ...message,
        content: command.content,
        status: "complete",
        proposalId,
        ...(command.provider !== undefined ? { provider: command.provider } : {}),
        ...(command.model !== undefined ? { model: command.model } : {}),
        updatedAt: tx.now(),
        revision: tx.newRevision(),
      };
      await tx.put("messages", updated);
      return {
        boardId: command.proposal?.boardId ?? null,
        result: {
          messageId: message.id,
          proposalId,
          workspaceId: message.workspaceId,
        },
      };
    },
  };

export const failAssistantTurnHandler: CommandHandler<FailAssistantTurnCommand> =
  {
    type: "fail_assistant_turn",
    tables: ["messages"],
    undoable: false,
    async handle(command, tx) {
      const message = requireEntity(
        await tx.get("messages", command.messageId),
        "Message not found",
      );
      if (message.role !== "assistant") {
        fail("VALIDATION_FAILED", "Not an assistant message");
      }
      await tx.put("messages", {
        ...message,
        content: command.finalContent ?? message.content,
        status: command.status,
        ...(command.errorCode !== undefined
          ? { errorCode: command.errorCode }
          : {}),
        updatedAt: tx.now(),
        revision: tx.newRevision(),
      });
      return {
        boardId: null,
        result: { workspaceId: message.workspaceId },
      };
    },
  };
