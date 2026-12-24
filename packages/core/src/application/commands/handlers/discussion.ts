import type { CommandHandler } from "../handler.js";
import type {
  CreateDiscussionCommand,
  UpdateDiscussionCommand,
  UpdateDiscussionBranchCommand,
  UpdateDiscussionSummaryCommand,
  CreateDiscussionProposalCommand,
  AppendUserMessageCommand,
  StartAssistantTurnCommand,
  CompleteAssistantTurnCommand,
  AppendAssistantAnswerCommand,
  FailAssistantTurnCommand,
  RecordAnswerAuditCommand,
  CorrectAnswerClaimCommand,
  RestoreAnswerClaimCommand,
} from "../types.js";
import { assertRevision, fail, requireEntity } from "../errors.js";
import type {
  AssistantMessage,
  AnswerClaimProvenance,
  DiscussionBranch,
  DiscussionScope,
} from "../../../domain/discussion/types.js";
import { resolveBranchPath } from "../../discussion/branch-path.js";
import {
  computeProposalStatus,
  type AIProposalRecord,
  type ProposalOperationState,
} from "../../../domain/proposal/types.js";
import { validateOperationSources } from "../../provenance/source-validation.js";
import { normalizeProposalInputDependencies } from "../../proposal/input-dependencies.js";

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)];
}

function scopeObjectIds(scope: DiscussionScope): string[] {
  return scope.kind === "inquiry"
    ? scope.rootObjectIds
    : scope.kind === "selection"
      ? scope.objectIds
      : [];
}

function normalizeScope(scope: DiscussionScope): DiscussionScope {
  if (scope.kind === "inquiry") {
    return { ...scope, rootObjectIds: uniqueIds(scope.rootObjectIds) };
  }
  if (scope.kind === "selection") {
    return { ...scope, objectIds: uniqueIds(scope.objectIds) };
  }
  return scope;
}

async function assertDiscussionObjects(
  tx: import("../../ports/transaction.js").TransactionContext,
  workspaceId: string,
  ids: string[],
): Promise<void> {
  for (const id of uniqueIds(ids)) {
    const object = await tx.get("objects", id);
    if (!object || object.workspaceId !== workspaceId) {
      fail("INVALID_REFERENCE", `Discussion context object ${id} not found`);
    }
  }
}

export const createDiscussionHandler: CommandHandler<CreateDiscussionCommand> =
  {
    type: "create_discussion",
    tables: ["boards", "discussions", "objects", "placements", "relations"],
    undoable: false,
    async handle(command, tx) {
      const board = requireEntity(
        await tx.get("boards", command.boardId),
        "Board not found",
      );
      let scope = normalizeScope(command.scope ?? { kind: "open" });
      const pinnedObjectIds = uniqueIds(command.pinnedObjectIds ?? []);
      let branch: DiscussionBranch | undefined;
      if (command.anchorObjectId) {
        const anchorId = command.anchorObjectId;
        const placements = await tx.listPlacementsByBoard(board.id);
        const boardObjectIds = new Set(
          placements.map((placement) => placement.objectId),
        );
        if (!boardObjectIds.has(anchorId)) {
          fail(
            "INVALID_REFERENCE",
            `Branch anchor object ${anchorId} is not on this board`,
          );
        }
        let parentDiscussionId: string | undefined;
        if (command.parentDiscussionId) {
          const parentDiscussion = await tx.get(
            "discussions",
            command.parentDiscussionId,
          );
          if (!parentDiscussion || parentDiscussion.boardId !== board.id) {
            fail(
              "INVALID_REFERENCE",
              "Parent discussion not found on this board",
            );
          }
          parentDiscussionId = parentDiscussion.id;
        }
        const relations = await tx.listRelationsByWorkspace(board.workspaceId);
        const path = resolveBranchPath({
          anchorObjectId: anchorId,
          availableObjectIds: boardObjectIds,
          relations,
        });
        if (path.pathObjectIds.length > 30) {
          fail(
            "VALIDATION_FAILED",
            "Branch path exceeds the 30-object scope limit",
          );
        }
        if (command.scope && command.scope.kind !== "selection") {
          fail(
            "VALIDATION_FAILED",
            "Branch discussion scope must be a selection path",
          );
        }
        if (command.scope && command.scope.kind === "selection") {
          scope = {
            kind: "selection",
            objectIds: uniqueIds([
              ...path.pathObjectIds,
              ...command.scope.objectIds,
            ]).slice(0, 30),
          };
        } else {
          scope = { kind: "selection", objectIds: path.pathObjectIds };
        }
        branch = {
          anchorObjectId: anchorId,
          ...(parentDiscussionId ? { parentDiscussionId } : {}),
          status: "active",
        };
      }
      await assertDiscussionObjects(tx, board.workspaceId, [
        ...scopeObjectIds(scope),
        ...pinnedObjectIds,
      ]);
      const now = tx.now();
      const id = tx.newId();
      await tx.add("discussions", {
        id,
        workspaceId: board.workspaceId,
        boardId: board.id,
        title: command.title.trim() || "Discussion",
        titleSource: "auto",
        scope,
        pinnedObjectIds,
        ...(branch ? { branch } : {}),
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
  tables: ["discussions", "objects"],
  undoable: true,
  async handle(command, tx) {
    const discussion = requireEntity(
      await tx.get("discussions", command.discussionId),
      "Discussion not found",
    );
    assertRevision(command.expectedRevision, discussion.revision, "discussion");
    const { title, titleSource, scope, pinnedObjectIds } = command.patch;
    if (
      title === undefined &&
      titleSource === undefined &&
      scope === undefined &&
      pinnedObjectIds === undefined
    ) {
      fail("VALIDATION_FAILED", "patch cannot be empty");
    }
    if (discussion.branch && scope !== undefined) {
      fail(
        "VALIDATION_FAILED",
        "Branch discussion scope is derived from its card path",
      );
    }
    const nextTitle = title?.trim() ?? discussion.title;
    if (!nextTitle) {
      fail("VALIDATION_FAILED", "Discussion title required");
    }
    const nextScope = scope
      ? normalizeScope(scope)
      : (discussion.scope ?? { kind: "open" });
    const nextPinned = pinnedObjectIds
      ? uniqueIds(pinnedObjectIds)
      : (discussion.pinnedObjectIds ?? []);
    if (scope !== undefined) {
      await assertDiscussionObjects(
        tx,
        discussion.workspaceId,
        scopeObjectIds(nextScope),
      );
    }
    if (pinnedObjectIds !== undefined) {
      await assertDiscussionObjects(tx, discussion.workspaceId, nextPinned);
    }
    await tx.put("discussions", {
      ...discussion,
      title: nextTitle,
      titleSource:
        titleSource ?? (title !== undefined ? "user" : discussion.titleSource),
      scope: nextScope,
      pinnedObjectIds: nextPinned,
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

export const updateDiscussionBranchHandler: CommandHandler<UpdateDiscussionBranchCommand> =
  {
    type: "update_discussion_branch",
    tables: ["discussions", "messages", "objects"],
    undoable: true,
    async handle(command, tx) {
      const discussion = requireEntity(
        await tx.get("discussions", command.discussionId),
        "Discussion not found",
      );
      assertRevision(command.expectedRevision, discussion.revision, "discussion");
      const branch = discussion.branch;
      if (!branch) {
        fail("VALIDATION_FAILED", "Discussion is not a branch");
      }
      const status = command.patch.status;
      const now = tx.now();
      const base = {
        anchorObjectId: branch.anchorObjectId,
        ...(branch.parentDiscussionId
          ? { parentDiscussionId: branch.parentDiscussionId }
          : {}),
      };
      const providedConclusion =
        command.patch.conclusionSummary === undefined
          ? undefined
          : command.patch.conclusionSummary === null
            ? null
            : command.patch.conclusionSummary.trim() || null;
      const providedSourceMessages =
        command.patch.conclusionSourceMessageIds;
      const providedSourceObjects = command.patch.conclusionSourceObjectIds;
      if (
        providedSourceMessages !== undefined &&
        providedSourceMessages !== null
      ) {
        for (const messageId of uniqueIds(providedSourceMessages)) {
          const message = await tx.get("messages", messageId);
          if (!message || message.discussionId !== discussion.id) {
            fail(
              "INVALID_REFERENCE",
              `Conclusion source message ${messageId} is not in this discussion`,
            );
          }
        }
      }
      if (providedSourceObjects !== undefined && providedSourceObjects !== null) {
        for (const objectId of uniqueIds(providedSourceObjects)) {
          const object = await tx.get("objects", objectId);
          if (!object || object.workspaceId !== discussion.workspaceId) {
            fail(
              "INVALID_REFERENCE",
              `Conclusion source object ${objectId} is not in this workspace`,
            );
          }
        }
      }
      let nextBranch: DiscussionBranch;
      if (status === "backtracked") {
        const reason =
          command.patch.backtrackReason?.trim() || branch.backtrackReason?.trim();
        if (!reason) {
          fail(
            "VALIDATION_FAILED",
            "Backtrack reason is required to mark a branch backtracked",
          );
        }
        nextBranch = {
          ...base,
          status,
          backtrackReason: reason,
          backtrackedAt: now,
        };
      } else if (status === "concluded") {
        const conclusionSummary =
          providedConclusion === undefined
            ? branch.conclusionSummary
            : providedConclusion ?? undefined;
        const sourceMessageIds =
          providedSourceMessages === undefined
            ? branch.conclusionSourceMessageIds
            : providedSourceMessages === null
              ? undefined
              : uniqueIds(providedSourceMessages).slice(0, 20);
        const sourceObjectIds =
          providedSourceObjects === undefined
            ? branch.conclusionSourceObjectIds
            : providedSourceObjects === null
              ? undefined
              : uniqueIds(providedSourceObjects).slice(0, 20);
        nextBranch = {
          ...base,
          status,
          concludedAt: now,
          ...(conclusionSummary ? { conclusionSummary } : {}),
          ...(sourceMessageIds && sourceMessageIds.length > 0
            ? { conclusionSourceMessageIds: sourceMessageIds }
            : {}),
          ...(sourceObjectIds && sourceObjectIds.length > 0
            ? { conclusionSourceObjectIds: sourceObjectIds }
            : {}),
        };
      } else {
        nextBranch = { ...base, status: "active" };
      }
      await tx.put("discussions", {
        ...discussion,
        branch: nextBranch,
        updatedAt: now,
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

export const updateDiscussionSummaryHandler: CommandHandler<UpdateDiscussionSummaryCommand> =
  {
    type: "update_discussion_summary",
    tables: ["discussions", "messages"],
    // Summary memory is derived from messages and can be regenerated. Keeping
    // it out of the global undo stack prevents canvas undo from silently
    // removing discussion context.
    undoable: false,
    async handle(command, tx) {
      const discussion = requireEntity(
        await tx.get("discussions", command.discussionId),
        "Discussion not found",
      );
      assertRevision(command.expectedRevision, discussion.revision, "discussion");

      const now = tx.now();
      const next = {
        ...discussion,
        updatedAt: now,
        revision: tx.newRevision(),
      };
      if (command.summary) {
        const message = await tx.get(
          "messages",
          command.summary.coveredThroughMessageId,
        );
        if (!message || message.discussionId !== discussion.id) {
          fail(
            "INVALID_REFERENCE",
            "Summary coverage message is outside this discussion",
          );
        }
        next.summary = {
          ...command.summary,
          summaryVersion: 2,
          updatedAt: now,
        };
      } else {
        delete next.summary;
      }

      await tx.put("discussions", next);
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
      if (command.contextSnapshot.boardId !== discussion.boardId) {
        fail(
          "INVALID_REFERENCE",
          "Context snapshot board does not match discussion board",
        );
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

export const appendAssistantAnswerHandler: CommandHandler<AppendAssistantAnswerCommand> =
  {
    type: "append_assistant_answer",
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
      if (existing) {
        if (existing.role !== "assistant") {
          fail(
            "VALIDATION_FAILED",
            "Request id is already used by another message",
          );
        }
        if (existing.status !== "complete") {
          fail(
            "VALIDATION_FAILED",
            "Request id is already used by an incomplete assistant turn",
          );
        }
        return {
          boardId: discussion.boardId,
          result: {
            messageId: existing.id,
            discussionId: discussion.id,
            workspaceId: discussion.workspaceId,
            reused: true,
          },
        };
      }
      const content = command.content.trim();
      if (!content) {
        fail("VALIDATION_FAILED", "Assistant answer content required");
      }
      const now = tx.now();
      const id = tx.newId();
      const message: AssistantMessage = {
        id,
        workspaceId: discussion.workspaceId,
        discussionId: discussion.id,
        requestId: command.requestId,
        role: "assistant",
        content,
        status: "complete",
        proposalId: command.proposalId ?? null,
        ...(command.provider !== undefined
          ? { provider: command.provider }
          : {}),
        ...(command.model !== undefined ? { model: command.model } : {}),
        createdAt: now,
        updatedAt: now,
        revision: tx.newRevision(),
      };
      await tx.add("messages", message);
      await tx.put("discussions", {
        ...discussion,
        updatedAt: now,
        revision: tx.newRevision(),
      });
      return {
        boardId: discussion.boardId,
        result: {
          messageId: id,
          discussionId: discussion.id,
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
        const operationSources = await validateOperationSources(
          tx,
          command.proposal.operationSources,
          {
            workspaceId: message.workspaceId,
            boardId: command.proposal.boardId,
            discussionId: message.discussionId,
          },
        );
        const operationStates: ProposalOperationState[] =
          command.proposal.draft.operations.map((op) => ({
            opId: op.opId,
            status: "pending" as const,
          }));
        const inputDependencies = normalizeProposalInputDependencies(
          command.proposal.inputDependencies,
        );
        const record: AIProposalRecord = {
          id: proposalId,
          workspaceId: message.workspaceId,
          boardId: command.proposal.boardId,
          discussionId: message.discussionId,
          assistantMessageId: message.id,
          draft: command.proposal.draft,
          status: computeProposalStatus(operationStates),
          operationStates,
          ...(Object.keys(operationSources).length > 0
            ? { operationSources }
            : {}),
          observedBoardRevision: command.proposal.observedBoardRevision,
          baseObjectRevisions: command.proposal.baseObjectRevisions,
          ...(command.proposal.baseRelationRevisions !== undefined
            ? { baseRelationRevisions: command.proposal.baseRelationRevisions }
            : {}),
          ...(inputDependencies.length > 0 ? { inputDependencies } : {}),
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
          messageRevision: updated.revision,
          proposalId,
          workspaceId: message.workspaceId,
        },
      };
    },
  };

export const restoreAnswerClaimHandler: CommandHandler<RestoreAnswerClaimCommand> =
  {
    type: "restore_answer_claim",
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
      if (message.status !== "complete") {
        fail(
          "VALIDATION_FAILED",
          "Only completed assistant answers can be restored",
        );
      }
      assertRevision(command.expectedRevision, message.revision, "message");
      const audit = message.answerAudit;
      if (!audit) {
        fail("VALIDATION_FAILED", "Message has no answer audit");
      }
      const claim = audit.claims[command.claimIndex];
      if (!claim) {
        fail("VALIDATION_FAILED", "Claim not found");
      }
      const review = claim.review;
      if (!review) {
        fail("VALIDATION_FAILED", "Claim has no correction to restore");
      }
      if (review.restoredAt !== undefined) {
        fail("VALIDATION_FAILED", "Claim is already restored");
      }
      const now = tx.now();
      const revision = tx.newRevision();
      const claims = audit.claims.map((item, index) =>
        index === command.claimIndex
          ? {
              ...item,
              provenance: review.originalProvenance,
              review: {
                ...review,
                restoredAt: now,
                restoredBy: { type: "user" as const },
              },
            }
          : item,
      );
      await tx.put("messages", {
        ...message,
        answerAudit: { ...audit, claims },
        updatedAt: now,
        revision,
      });
      return {
        boardId: null,
        result: {
          workspaceId: message.workspaceId,
          messageId: message.id,
          revision,
          claimIndex: command.claimIndex,
        },
      };
    },
  };

export const createDiscussionProposalHandler: CommandHandler<CreateDiscussionProposalCommand> =
  {
    type: "create_discussion_proposal",
    tables: ["discussions", "boards", "messages", "proposals"],
    undoable: false,
    async handle(command, tx) {
      const discussion = requireEntity(
        await tx.get("discussions", command.discussionId),
        "Discussion not found",
      );
      const board = requireEntity(
        await tx.get("boards", discussion.boardId),
        "Board not found",
      );
      const now = tx.now();
      const proposalId = command.proposalId ?? tx.newId();
      if (command.proposalId) {
        const existing = await tx.get("proposals", command.proposalId);
        if (existing) {
          if (
            existing.workspaceId !== discussion.workspaceId ||
            existing.boardId !== board.id ||
            existing.discussionId !== discussion.id
          ) {
            fail(
              "VALIDATION_FAILED",
              "Proposal id is already used by another proposal scope",
            );
          }
          return {
            boardId: board.id,
            result: {
              proposalId: existing.id,
              discussionId: discussion.id,
              workspaceId: discussion.workspaceId,
              idempotentReplay: true,
            },
          };
        }
      }
      const operationSources = await validateOperationSources(
        tx,
        command.operationSources,
        {
          workspaceId: discussion.workspaceId,
          boardId: board.id,
          discussionId: discussion.id,
        },
      );
      const operationStates: ProposalOperationState[] =
        command.draft.operations.map((op) => ({
          opId: op.opId,
          status: "pending" as const,
        }));
      const inputDependencies = normalizeProposalInputDependencies(
        command.inputDependencies,
      );
      const record: AIProposalRecord = {
        id: proposalId,
        workspaceId: discussion.workspaceId,
        boardId: board.id,
        discussionId: discussion.id,
        draft: command.draft,
        status: computeProposalStatus(operationStates),
        operationStates,
        ...(Object.keys(operationSources).length > 0
          ? { operationSources }
          : {}),
        observedBoardRevision: command.observedBoardRevision,
        baseObjectRevisions: command.baseObjectRevisions,
        ...(command.baseRelationRevisions !== undefined
          ? { baseRelationRevisions: command.baseRelationRevisions }
          : {}),
        ...(inputDependencies.length > 0 ? { inputDependencies } : {}),
        ...(command.promotionSource !== undefined
          ? { promotionSource: command.promotionSource }
          : {}),
        createdAt: now,
        updatedAt: now,
        revision: tx.newRevision(),
      };
      await tx.add("proposals", record);
      await tx.put("discussions", {
        ...discussion,
        updatedAt: now,
        revision: tx.newRevision(),
      });
      return {
        boardId: board.id,
        result: {
          proposalId,
          discussionId: discussion.id,
          workspaceId: discussion.workspaceId,
          idempotentReplay: false,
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
        result: {
          workspaceId: message.workspaceId,
          messageId: message.id,
          status: command.status,
          ...(command.errorCode !== undefined
            ? { errorCode: command.errorCode }
            : {}),
        },
      };
    },
  };

export const recordAnswerAuditHandler: CommandHandler<RecordAnswerAuditCommand> =
  {
    type: "record_answer_audit",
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
      if (message.status !== "complete") {
        fail(
          "VALIDATION_FAILED",
          "Only completed assistant answers can be audited",
        );
      }
      assertRevision(command.expectedRevision, message.revision, "message");
      const normalize = (text: string) =>
        text.replace(/\s+/g, " ").trim();
      const previousByText = new Map(
        (message.answerAudit?.claims ?? []).map((claim) => [
          normalize(claim.text),
          claim,
        ]),
      );
      const audit = {
        ...command.audit,
        claims: command.audit.claims.map((claim) => {
          const previous = previousByText.get(normalize(claim.text));
          return previous?.review
            ? {
                ...claim,
                provenance: previous.provenance,
                review: previous.review,
              }
            : claim;
        }),
      };
      await tx.put("messages", {
        ...message,
        answerAudit: audit,
        updatedAt: tx.now(),
        revision: tx.newRevision(),
      });
      return {
        boardId: null,
        result: {
          workspaceId: message.workspaceId,
          messageId: message.id,
          claimCount: audit.claims.length,
        },
      };
    },
  };

export const correctAnswerClaimHandler: CommandHandler<CorrectAnswerClaimCommand> =
  {
    type: "correct_answer_claim",
    tables: ["messages", "discussions", "objects", "placements"],
    undoable: false,
    async handle(command, tx) {
      const message = requireEntity(
        await tx.get("messages", command.messageId),
        "Message not found",
      );
      if (message.role !== "assistant") {
        fail("VALIDATION_FAILED", "Not an assistant message");
      }
      if (message.status !== "complete") {
        fail(
          "VALIDATION_FAILED",
          "Only completed assistant answers can be corrected",
        );
      }
      assertRevision(command.expectedRevision, message.revision, "message");
      const audit = message.answerAudit;
      if (!audit) {
        fail("VALIDATION_FAILED", "Message has no answer audit");
      }
      const claim = audit.claims[command.claimIndex];
      if (!claim) {
        fail("VALIDATION_FAILED", "Claim not found");
      }
      const discussion = requireEntity(
        await tx.get("discussions", message.discussionId),
        "Discussion not found",
      );
      const placements = await tx.listPlacementsByBoard(discussion.boardId);
      const placedObjectIds = new Set(
        placements.map((placement) => placement.objectId),
      );
      const resolveSources = async (objectIds: string[]) => {
        const sources = [];
        for (const objectId of uniqueIds(objectIds)) {
          if (!placedObjectIds.has(objectId)) {
            fail(
              "INVALID_REFERENCE",
              "Claim source is not on this board",
            );
          }
          const object = requireEntity(
            await tx.get("objects", objectId),
            "Claim source not found",
          );
          sources.push({
            objectId: object.id,
            revision: object.revision,
            title: object.title,
          });
        }
        return sources;
      };

      let provenance: AnswerClaimProvenance;
      if (command.provenance.kind === "board") {
        provenance = {
          kind: "board",
          objects: await resolveSources(command.provenance.objectIds),
        };
      } else if (command.provenance.kind === "inference") {
        provenance = {
          kind: "inference",
          basedOn: await resolveSources(
            command.provenance.basedOnObjectIds,
          ),
        };
      } else {
        provenance = { kind: command.provenance.kind };
      }

      const now = tx.now();
      const revision = tx.newRevision();
      const claims = audit.claims.map((item, index) =>
        index === command.claimIndex
          ? {
              ...item,
              provenance,
              review: {
                editedAt: now,
                editedBy: { type: "user" as const },
                originalProvenance:
                  item.review?.originalProvenance ?? item.provenance,
              },
            }
          : item,
      );
      await tx.put("messages", {
        ...message,
        answerAudit: { ...audit, claims },
        updatedAt: now,
        revision,
      });
      return {
        boardId: null,
        result: {
          workspaceId: message.workspaceId,
          messageId: message.id,
          revision,
          claimIndex: command.claimIndex,
        },
      };
    },
  };
