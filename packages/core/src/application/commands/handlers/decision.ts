import type { CommandHandler } from "../handler.js";
import type {
  ArchiveDecisionCommand,
  CommitDecisionCommand,
  CreateDecisionCommand,
  SaveDecisionAnalysisRunCommand,
  UpdateDecisionFrameCommand,
} from "../types.js";
import { assertRevision, fail, requireEntity } from "../errors.js";
import {
  DECISION_FRAME_LIMITS,
  type Decision,
  type DecisionAnalysisInputSnapshot,
  type DecisionAnalysisRun,
  type DecisionFrame,
  type DecisionFrameRole,
} from "../../../domain/decision/types.js";
import type {
  KnowledgeObject,
  KnowledgeObjectType,
} from "../../../domain/knowledge/types.js";
import type { DiscussionOutcome } from "../../../domain/discussion/outcome.js";
import { buildDecisionAnalysisOutcomeCaptureKey } from "../../../domain/discussion/outcome.js";
import type { DecisionFrameInput } from "../../../contracts/schemas/decision.js";
import type { TransactionContext } from "../../ports/transaction.js";
import { computeDecisionAnalysisInputHash } from "../../decision/input-hash.js";
import { validateDecisionAnalysisForFrame } from "../../decision/validate-analysis.js";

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

function idsForRole(
  snapshot: DecisionAnalysisInputSnapshot,
  role: DecisionFrameRole,
): string[] {
  return snapshot.members
    .filter((member) => member.role === role)
    .map((member) => member.objectId);
}

function sameIdSet(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  const rightSet = new Set(right);
  return left.every((id) => rightSet.has(id));
}

function assertSnapshotMatchesFrame(
  frame: DecisionFrame,
  snapshot: DecisionAnalysisInputSnapshot,
): void {
  if (snapshot.frameRevision !== frame.revision) {
    fail(
      "VALIDATION_FAILED",
      "Decision analysis input is from another frame revision",
    );
  }
  const ids = snapshot.members.map((member) => member.objectId);
  if (new Set(ids).size !== ids.length) {
    fail(
      "VALIDATION_FAILED",
      "Decision analysis input contains duplicate cards",
    );
  }
  const questionIds = idsForRole(snapshot, "question");
  if (
    questionIds.length !== 1 ||
    questionIds[0] !== frame.questionObjectId
  ) {
    fail(
      "VALIDATION_FAILED",
      "Decision analysis input question does not match the frame",
    );
  }
  if (!sameIdSet(idsForRole(snapshot, "option"), frame.optionObjectIds)) {
    fail("VALIDATION_FAILED", "Decision analysis options changed");
  }
  if (
    !sameIdSet(idsForRole(snapshot, "criterion"), frame.criterionObjectIds)
  ) {
    fail("VALIDATION_FAILED", "Decision analysis criteria changed");
  }
  if (
    !sameIdSet(idsForRole(snapshot, "scenario"), frame.scenarioObjectIds)
  ) {
    fail("VALIDATION_FAILED", "Decision analysis scenarios changed");
  }
  if (!sameIdSet(idsForRole(snapshot, "evidence"), frame.evidenceObjectIds)) {
    fail("VALIDATION_FAILED", "Decision analysis evidence changed");
  }
}

function assertAnalysisSources(
  analysis: SaveDecisionAnalysisRunCommand["acceptedAnalysis"],
  snapshot: DecisionAnalysisInputSnapshot,
): void {
  const revisions = new Map(
    snapshot.members
      .filter((member) => member.role === "evidence")
      .map((member) => [member.objectId, member.revision]),
  );
  for (const evaluation of analysis.evaluations) {
    for (const ref of evaluation.sourceRefs) {
      if (revisions.get(ref.objectId) !== ref.revision) {
        fail(
          "VALIDATION_FAILED",
          "Decision analysis cites evidence outside its input snapshot",
        );
      }
    }
  }
  for (const ranking of analysis.scenarioRankings) {
    for (const ref of ranking.sourceRefs) {
      if (revisions.get(ref.objectId) !== ref.revision) {
        fail(
          "VALIDATION_FAILED",
          "Decision analysis cites evidence outside its input snapshot",
        );
      }
    }
  }
  for (const rule of analysis.rules) {
    for (const ref of rule.sourceRefs) {
      if (revisions.get(ref.objectId) !== ref.revision) {
        fail(
          "VALIDATION_FAILED",
          "Decision analysis cites evidence outside its input snapshot",
        );
      }
    }
  }
}

export const createDecisionHandler: CommandHandler<CreateDecisionCommand> = {
  type: "create_decision",
  tables: ["boards", "discussions", "objects", "placements", "decisions"],
  undoable: true,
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
    undoable: true,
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
  undoable: true,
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

export const saveDecisionAnalysisRunHandler: CommandHandler<SaveDecisionAnalysisRunCommand> =
  {
    type: "save_decision_analysis_run",
    tables: [
      "decisions",
      "decisionAnalysisRuns",
      "objects",
      "placements",
      "messages",
    ],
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
        fail("VALIDATION_FAILED", "Archived decisions cannot be analyzed");
      }
      if (decision.frame.revision !== command.expectedFrameRevision) {
        fail(
          "VALIDATION_FAILED",
          "Decision frame changed; refresh before saving",
        );
      }
      assertSnapshotMatchesFrame(decision.frame, command.inputSnapshot);

      const sourceUserMessageIds = uniqueIds(
        command.inputSnapshot.sourceUserMessageIds,
      );
      if (sourceUserMessageIds.length === 0) {
        fail(
          "VALIDATION_FAILED",
          "Decision analysis needs at least one source message",
        );
      }
      for (const messageId of sourceUserMessageIds) {
        const message = requireEntity(
          await tx.get("messages", messageId),
          "Decision analysis source message not found",
        );
        if (message.discussionId !== decision.primaryDiscussionId) {
          fail(
            "INVALID_REFERENCE",
            "Decision analysis source message is outside the primary discussion",
          );
        }
        if (message.role !== "user") {
          fail(
            "INVALID_REFERENCE",
            "Decision analysis sources must be user messages",
          );
        }
      }

      for (const member of command.inputSnapshot.members) {
        const object = requireEntity(
          await tx.get("objects", member.objectId),
          "Decision analysis input card not found",
        );
        if (object.workspaceId !== decision.workspaceId) {
          fail(
            "INVALID_REFERENCE",
            "Decision analysis input card belongs to another workspace",
          );
        }
        if (object.revision !== member.revision) {
          fail(
            "VALIDATION_FAILED",
            "Decision analysis input changed since the draft",
          );
        }
        const placements = await tx.listPlacementsByObject(member.objectId);
        if (
          !placements.some(
            (placement) => placement.boardId === decision.boardId,
          )
        ) {
          fail(
            "INVALID_REFERENCE",
            "Decision analysis input card is not on this board",
          );
        }
      }

      const expectedHash = await computeDecisionAnalysisInputHash({
        decisionId: decision.id,
        frameRevision: decision.frame.revision,
        composition: decision.frame.composition,
        ...(decision.frame.compositionNotes
          ? { compositionNotes: decision.frame.compositionNotes }
          : {}),
        members: command.inputSnapshot.members,
        sourceMessageIds: sourceUserMessageIds,
      });
      if (expectedHash !== command.inputHash) {
        fail(
          "VALIDATION_FAILED",
          "Decision analysis input changed since the draft",
        );
      }

      for (const analysis of [
        command.generatedAnalysis,
        command.acceptedAnalysis,
      ]) {
        const errors = validateDecisionAnalysisForFrame(decision, analysis);
        if (errors.length > 0) {
          fail("VALIDATION_FAILED", errors[0]!);
        }
        assertAnalysisSources(analysis, command.inputSnapshot);
      }

      const now = tx.now();
      const run: DecisionAnalysisRun = {
        id: tx.newId(),
        decisionId: decision.id,
        frameRevision: decision.frame.revision,
        inputHash: command.inputHash,
        inputSnapshot: command.inputSnapshot,
        generatedAnalysis: command.generatedAnalysis,
        acceptedAnalysis: command.acceptedAnalysis,
        model: command.model ?? {
          providerId: "unknown",
          modelId: "unknown",
        },
        sourceUserMessageIds,
        createdAt: now,
        savedAt: now,
        savedBy: USER_ACTOR,
      };
      await tx.add("decisionAnalysisRuns", run);
      const next: Decision = {
        ...decision,
        updatedAt: now,
        revision: tx.newRevision(),
      };
      await tx.put("decisions", next);
      return {
        boardId: decision.boardId,
        result: {
          workspaceId: decision.workspaceId,
          decisionId: decision.id,
          runId: run.id,
          revision: next.revision,
        },
      };
    },
  };

export const commitDecisionHandler: CommandHandler<CommitDecisionCommand> = {
  type: "commit_decision",
  tables: ["decisions", "discussionOutcomes", "decisionAnalysisRuns"],
  undoable: true,
  async handle(command, tx) {
    const decision = requireEntity(
      await tx.get("decisions", command.decisionId),
      "Decision not found",
    );
    assertRevision(command.expectedRevision, decision.revision, "decision");
    if (decision.archivedAt) {
      fail("VALIDATION_FAILED", "Archived decisions cannot be committed");
    }
    const run = await tx.get("decisionAnalysisRuns", command.analysisRunId);
    if (!run || run.decisionId !== decision.id) {
      fail("NOT_FOUND", "Decision analysis run not found");
    }
    if (
      command.ruleId &&
      !run.acceptedAnalysis.rules.some((rule) => rule.id === command.ruleId)
    ) {
      fail("INVALID_REFERENCE", "Decision rule not found in this run");
    }
    const text = command.text.trim();
    if (!text) fail("VALIDATION_FAILED", "Decision text required");
    const sourceMessageIds = uniqueIds(run.sourceUserMessageIds).slice(0, 4);
    if (sourceMessageIds.length === 0) {
      fail(
        "VALIDATION_FAILED",
        "Decision outcome needs at least one source message",
      );
    }

    const captureKey = buildDecisionAnalysisOutcomeCaptureKey({
      discussionId: decision.primaryDiscussionId,
      decisionId: decision.id,
      analysisRunId: run.id,
      ...(command.ruleId ? { ruleId: command.ruleId } : {}),
      text,
      sourceMessageIds,
    });
    const existing = await tx.findOutcomeByCaptureKey(
      decision.primaryDiscussionId,
      captureKey,
    );
    const now = tx.now();
    let outcomeId: string;
    let reused = false;
    if (existing) {
      reused = true;
      outcomeId = existing.id;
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
      }
    } else {
      outcomeId = tx.newId();
      const outcome: DiscussionOutcome = {
        id: outcomeId,
        workspaceId: decision.workspaceId,
        discussionId: decision.primaryDiscussionId,
        kind: "decision",
        text,
        status: "kept",
        origin: { type: "ai" },
        keptBy: USER_ACTOR,
        sourceMessageIds,
        capturedFrom: {
          kind: "decision_analysis",
          decisionId: decision.id,
          analysisRunId: run.id,
          ...(command.ruleId ? { ruleId: command.ruleId } : {}),
        },
        captureKey,
        keptAt: now,
        createdAt: now,
        updatedAt: now,
        revision: tx.newRevision(),
      };
      await tx.add("discussionOutcomes", outcome);
    }

    const next: Decision = {
      ...decision,
      currentDecision: {
        discussionId: decision.primaryDiscussionId,
        outcomeId,
        analysisRunId: run.id,
        ...(command.ruleId ? { ruleId: command.ruleId } : {}),
        decidedAt: now,
        decidedBy: USER_ACTOR,
      },
      updatedAt: now,
      revision: tx.newRevision(),
    };
    await tx.put("decisions", next);
    return {
      boardId: decision.boardId,
      result: {
        workspaceId: decision.workspaceId,
        decisionId: decision.id,
        runId: run.id,
        outcomeId,
        revision: next.revision,
        reused,
      },
    };
  },
};
