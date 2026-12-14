import type { CommandHandler } from "../handler.js";
import type {
  ArchiveDecisionCommand,
  CreateDecisionCommand,
  UpdateDecisionFrameCommand,
} from "../types.js";
import { assertRevision, fail, requireEntity } from "../errors.js";
import {
  DECISION_FRAME_LIMITS,
  type Decision,
  type DecisionFrame,
  type DecisionFrameRole,
} from "../../../domain/decision/types.js";
import type {
  KnowledgeObject,
  KnowledgeObjectType,
} from "../../../domain/knowledge/types.js";
import type { DecisionFrameInput } from "../../../contracts/schemas/decision.js";
import type { TransactionContext } from "../../ports/transaction.js";

const USER_ACTOR = { type: "user" } as const;

const OPTION_TYPES: KnowledgeObjectType[] = [
  "note",
  "claim",
  "hypothesis",
  "conclusion",
];
const CRITERION_TYPES: KnowledgeObjectType[] = ["note", "claim"];
const SCENARIO_TYPES: KnowledgeObjectType[] = ["note", "question"];

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)];
}

function frameEntries(frame: DecisionFrameInput): Array<{
  role: DecisionFrameRole;
  objectId: string;
}> {
  return [
    { role: "question", objectId: frame.questionObjectId },
    ...frame.optionObjectIds.map((objectId) => ({
      role: "option" as const,
      objectId,
    })),
    ...frame.criterionObjectIds.map((objectId) => ({
      role: "criterion" as const,
      objectId,
    })),
    ...frame.scenarioObjectIds.map((objectId) => ({
      role: "scenario" as const,
      objectId,
    })),
    ...frame.evidenceObjectIds.map((objectId) => ({
      role: "evidence" as const,
      objectId,
    })),
  ];
}

function assertTypeForRole(
  object: KnowledgeObject,
  role: DecisionFrameRole,
): void {
  if (role === "question" && object.type !== "question") {
    fail("VALIDATION_FAILED", "Decision question must be a question card");
  }
  if (role === "option" && !OPTION_TYPES.includes(object.type)) {
    fail(
      "VALIDATION_FAILED",
      "Decision options must be notes, claims, hypotheses, or conclusions",
    );
  }
  if (role === "criterion" && !CRITERION_TYPES.includes(object.type)) {
    fail(
      "VALIDATION_FAILED",
      "Decision criteria must be notes or claims",
    );
  }
  if (role === "scenario" && !SCENARIO_TYPES.includes(object.type)) {
    fail(
      "VALIDATION_FAILED",
      "Decision scenarios must be notes or questions",
    );
  }
  if (role === "evidence" && object.type !== "evidence") {
    fail("VALIDATION_FAILED", "Decision evidence must be evidence cards");
  }
}

async function validateFrame(
  tx: TransactionContext,
  workspaceId: string,
  boardId: string,
  input: DecisionFrameInput,
): Promise<Map<string, KnowledgeObject>> {
  const optionIds = uniqueIds(input.optionObjectIds);
  const criterionIds = uniqueIds(input.criterionObjectIds);
  const scenarioIds = uniqueIds(input.scenarioObjectIds);
  const evidenceIds = uniqueIds(input.evidenceObjectIds);

  if (
    optionIds.length < DECISION_FRAME_LIMITS.minOptions ||
    optionIds.length > DECISION_FRAME_LIMITS.maxOptions
  ) {
    fail(
      "VALIDATION_FAILED",
      `Decision frame needs ${DECISION_FRAME_LIMITS.minOptions}–${DECISION_FRAME_LIMITS.maxOptions} options`,
    );
  }
  if (
    criterionIds.length < DECISION_FRAME_LIMITS.minCriteria ||
    criterionIds.length > DECISION_FRAME_LIMITS.maxCriteria
  ) {
    fail(
      "VALIDATION_FAILED",
      `Decision frame needs ${DECISION_FRAME_LIMITS.minCriteria}–${DECISION_FRAME_LIMITS.maxCriteria} criteria`,
    );
  }
  if (scenarioIds.length > DECISION_FRAME_LIMITS.maxScenarios) {
    fail(
      "VALIDATION_FAILED",
      `Decision frame supports at most ${DECISION_FRAME_LIMITS.maxScenarios} scenarios`,
    );
  }
  if (evidenceIds.length > DECISION_FRAME_LIMITS.maxEvidence) {
    fail(
      "VALIDATION_FAILED",
      `Decision frame supports at most ${DECISION_FRAME_LIMITS.maxEvidence} evidence cards`,
    );
  }

  const entries = frameEntries({
    ...input,
    optionObjectIds: optionIds,
    criterionObjectIds: criterionIds,
    scenarioObjectIds: scenarioIds,
    evidenceObjectIds: evidenceIds,
  });
  const allIds = entries.map((entry) => entry.objectId);
  if (new Set(allIds).size !== allIds.length) {
    fail(
      "VALIDATION_FAILED",
      "A card cannot hold more than one decision role",
    );
  }
  if (allIds.length > DECISION_FRAME_LIMITS.maxTotalFocus) {
    fail(
      "VALIDATION_FAILED",
      `Decision frame supports at most ${DECISION_FRAME_LIMITS.maxTotalFocus} cards`,
    );
  }
  if (
    input.composition === "mixed" &&
    !input.compositionNotes?.trim()
  ) {
    fail(
      "VALIDATION_FAILED",
      "Mixed option composition requires composition notes",
    );
  }

  const objects = new Map<string, KnowledgeObject>();
  for (const { role, objectId } of entries) {
    const object = requireEntity(
      await tx.get("objects", objectId),
      `Decision ${role} card not found`,
    );
    if (object.workspaceId !== workspaceId) {
      fail(
        "INVALID_REFERENCE",
        `Decision ${role} card belongs to another workspace`,
      );
    }
    const placements = await tx.listPlacementsByObject(objectId);
    if (!placements.some((placement) => placement.boardId === boardId)) {
      fail(
        "INVALID_REFERENCE",
        `Decision ${role} card is not placed on this board`,
      );
    }
    assertTypeForRole(object, role);
    objects.set(objectId, object);
  }
  return objects;
}

function frameFromInput(
  input: DecisionFrameInput,
  revision: string,
): DecisionFrame {
  const compositionNotes = input.compositionNotes?.trim();
  return {
    questionObjectId: input.questionObjectId,
    optionObjectIds: uniqueIds(input.optionObjectIds),
    criterionObjectIds: uniqueIds(input.criterionObjectIds),
    scenarioObjectIds: uniqueIds(input.scenarioObjectIds),
    evidenceObjectIds: uniqueIds(input.evidenceObjectIds),
    composition: input.composition,
    ...(compositionNotes ? { compositionNotes } : {}),
    revision,
  };
}

export const createDecisionHandler: CommandHandler<CreateDecisionCommand> = {
  type: "create_decision",
  tables: ["boards", "discussions", "objects", "placements", "decisions"],
  undoable: false,
  async handle(command, tx) {
    const board = requireEntity(
      await tx.get("boards", command.boardId),
      "Board not found",
    );
    const discussion = requireEntity(
      await tx.get("discussions", command.primaryDiscussionId),
      "Primary discussion not found",
    );
    if (
      discussion.boardId !== board.id ||
      discussion.workspaceId !== board.workspaceId
    ) {
      fail(
        "INVALID_REFERENCE",
        "Primary discussion does not belong to this board",
      );
    }
    if (discussion.decisionId) {
      const existing = await tx.get("decisions", discussion.decisionId);
      if (existing && !existing.archivedAt) {
        fail(
          "VALIDATION_FAILED",
          "Discussion already has an active decision",
        );
      }
    }

    const objects = await validateFrame(
      tx,
      board.workspaceId,
      board.id,
      command.frame,
    );
    const question = objects.get(command.frame.questionObjectId);
    const title =
      command.title?.trim() || question?.title.trim() || "";
    if (!title) {
      fail("VALIDATION_FAILED", "Decision title required");
    }

    const now = tx.now();
    const id = tx.newId();
    const decision: Decision = {
      id,
      workspaceId: board.workspaceId,
      boardId: board.id,
      primaryDiscussionId: discussion.id,
      title,
      frame: frameFromInput(command.frame, tx.newRevision()),
      createdAt: now,
      updatedAt: now,
      revision: tx.newRevision(),
    };
    const discussionRevision = tx.newRevision();
    await tx.add("decisions", decision);
    await tx.put("discussions", {
      ...discussion,
      decisionId: id,
      updatedAt: now,
      revision: discussionRevision,
    });

    return {
      boardId: board.id,
      result: {
        workspaceId: board.workspaceId,
        decisionId: id,
        revision: decision.revision,
        discussionRevision,
      },
    };
  },
};

export const updateDecisionFrameHandler: CommandHandler<UpdateDecisionFrameCommand> =
  {
    type: "update_decision_frame",
    tables: ["decisions", "objects", "placements"],
    undoable: false,
    async handle(command, tx) {
      const decision = requireEntity(
        await tx.get("decisions", command.decisionId),
        "Decision not found",
      );
      assertRevision(
        command.expectedRevision,
        decision.revision,
        "decision",
      );
      if (decision.archivedAt) {
        fail("VALIDATION_FAILED", "Archived decisions cannot be edited");
      }
      await validateFrame(
        tx,
        decision.workspaceId,
        decision.boardId,
        command.frame,
      );

      const nextTitle = command.title?.trim();
      if (command.title !== undefined && !nextTitle) {
        fail("VALIDATION_FAILED", "Decision title required");
      }
      const now = tx.now();
      const next: Decision = {
        ...decision,
        title: nextTitle ?? decision.title,
        frame: frameFromInput(command.frame, tx.newRevision()),
        updatedAt: now,
        revision: tx.newRevision(),
      };
      await tx.put("decisions", next);
      return {
        boardId: decision.boardId,
        result: {
          workspaceId: decision.workspaceId,
          decisionId: decision.id,
          revision: next.revision,
        },
      };
    },
  };

export const archiveDecisionHandler: CommandHandler<ArchiveDecisionCommand> = {
  type: "archive_decision",
  tables: ["decisions"],
  undoable: false,
  async handle(command, tx) {
    const decision = requireEntity(
      await tx.get("decisions", command.decisionId),
      "Decision not found",
    );
    assertRevision(command.expectedRevision, decision.revision, "decision");
    if (decision.archivedAt) {
      return {
        boardId: decision.boardId,
        result: {
          workspaceId: decision.workspaceId,
          decisionId: decision.id,
          revision: decision.revision,
          archived: true,
        },
      };
    }

    const now = tx.now();
    const next: Decision = {
      ...decision,
      archivedAt: now,
      archivedBy: USER_ACTOR,
      updatedAt: now,
      revision: tx.newRevision(),
    };
    await tx.put("decisions", next);
    return {
      boardId: decision.boardId,
      result: {
        workspaceId: decision.workspaceId,
        decisionId: decision.id,
        revision: next.revision,
        archived: true,
      },
    };
  },
};
