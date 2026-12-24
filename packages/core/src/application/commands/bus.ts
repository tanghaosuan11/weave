import type { Result, JsonValue } from "../../domain/common/types.js";
import { err, ok } from "../../domain/common/types.js";
import type {
  EntitySnapshotChange,
  HistoryEntry,
  HistoryMetaEntry,
} from "../../domain/history/types.js";
import type {
  AuditEvent,
  EntityChangeAudit,
  EntityChangeType,
} from "../../domain/audit/types.js";
import type { WorkspaceId, HistoryId } from "../../domain/common/types.js";
import type {
  TransactionRunner,
  TableName,
  TransactionContext,
} from "../ports/transaction.js";
import type {
  AppCommand,
  CommandEnvelope,
  CommandError,
  CommandResult,
} from "./types.js";
import type { CommandHandler } from "./handler.js";
import { CommandFailure, fail } from "./errors.js";
import { MutationRecorder } from "./mutation-recorder.js";
import {
  assertObjectDetailsMatchType,
  normalizeObjectDetails,
} from "../../domain/knowledge/types.js";
import {
  planHistoryTransition,
  type HistoryConflict,
  type HistoryTransitionAction,
} from "./history-transition.js";

const HISTORY_LIMIT = 500;

const AUDITED_COMMANDS = new Set<AppCommand["type"]>([
  "apply_proposal",
  "reject_proposal_operations",
  "create_discussion_proposal",
  "start_assistant_turn",
  "complete_assistant_turn",
  "append_assistant_answer",
  "fail_assistant_turn",
  "create_decision",
  "update_decision_frame",
  "archive_decision",
  "save_decision_analysis_run",
  "commit_decision",
  "keep_discussion_outcome",
  "update_discussion_outcome",
  "dismiss_discussion_outcome",
  "restore_discussion_outcome",
  "record_answer_audit",
  "correct_answer_claim",
  "restore_answer_claim",
  "record_revisit_review",
]);

export interface CommandBus {
  execute(
    envelope: CommandEnvelope,
  ): Promise<Result<CommandResult, CommandError>>;
  undo(
    workspaceId: WorkspaceId,
    historyId?: HistoryId,
  ): Promise<Result<CommandResult, CommandError>>;
  redo(
    workspaceId: WorkspaceId,
    historyId?: HistoryId,
  ): Promise<Result<CommandResult, CommandError>>;
}

type Direction = "undo" | "redo";

export function createCommandBus(
  runner: TransactionRunner,
  handlers: CommandHandler[],
): CommandBus {
  const registry = new Map<AppCommand["type"], CommandHandler>();
  for (const handler of handlers) {
    registry.set(handler.type, handler);
  }

  async function execute(
    envelope: CommandEnvelope,
  ): Promise<Result<CommandResult, CommandError>> {
    const handler = registry.get(envelope.command.type);
    if (!handler) {
      return err({
        code: "INTERNAL_ERROR",
        message: `No handler for ${envelope.command.type}`,
      });
    }

    const tables: TableName[] = [
      ...new Set([
        ...handler.tables,
        "history" as const,
        "auditEvents" as const,
        "entityChanges" as const,
      ]),
    ];

    try {
      const outcome = await runner.run(tables, async (rawTx) => {
        const recorder = new MutationRecorder();
        const tx = wrapTx(rawTx, recorder);

        const handleResult = await handler.handle(
          envelope.command as never,
          tx,
        );

        const changes = recorder.getChanges();
        const workspaceId = inferWorkspaceId(envelope.command, handleResult);
        let historyId: string | null = null;
        if (handler.undoable && changes.length > 0) {
          const priorHistory = (await tx.listHistoryMeta(workspaceId)).sort(
            (a, b) => a.sequence - b.sequence,
          );
          const groupId = envelope.meta.historyGroupId ?? null;
          const lastMeta = priorHistory[priorHistory.length - 1];
          let coalesced = false;
          if (groupId && lastMeta && lastMeta.status === "applied") {
            const tip = await tx.get("history", lastMeta.id);
            if (
              tip &&
              tip.status === "applied" &&
              tip.groupId === groupId &&
              tip.commandType === envelope.command.type
            ) {
              await tx.put("history", {
                ...tip,
                changes: mergeHistoryChanges(tip.changes, changes),
                updatedAt: tx.now(),
                revision: tx.newRevision(),
              });
              historyId = tip.id;
              coalesced = true;
            }
          }

          if (!coalesced) {
            const nextSequence =
              priorHistory.reduce(
                (latest, entry) => Math.max(latest, entry.sequence),
                0,
              ) + 1;
            const latestHistoryAt = priorHistory.reduce(
              (latest, entry) => Math.max(latest, entry.createdAt),
              0,
            );

            // Truncate the redo branch only when a new undoable entry is created.
            for (const entry of priorHistory) {
              if (entry.status === "undone") {
                await tx.delete("history", entry.id);
              }
            }

            historyId = tx.newId();
            const now = Math.max(tx.now(), latestHistoryAt + 1);
            const entry: HistoryEntry = {
              id: historyId,
              workspaceId,
              sequence: nextSequence,
              createdAt: now,
              updatedAt: now,
              revision: tx.newRevision(),
              boardId:
                handleResult?.boardId ?? inferBoardId(envelope.command),
              commandType: envelope.command.type,
              groupId,
              status: "applied",
              changes,
              undoneAt: null,
            };
            await tx.add("history", entry);
            await trimHistory(tx, workspaceId);
          }
        }

        const commandResult: CommandResult = {
          commandId: envelope.meta.commandId,
          changedEntityIds: recorder.getChangedIds(),
          createdEntityIds: recorder.getCreatedIds(),
          historyId,
        };
        if (handleResult?.result !== undefined) {
          commandResult.result = handleResult.result;
        }
        const boardId =
          handleResult?.boardId ?? inferBoardId(envelope.command);
        if (AUDITED_COMMANDS.has(envelope.command.type)) {
          const auditEvent: AuditEvent = {
            id: tx.newId(),
            workspaceId,
            boardId,
            kind: "command",
            commandType: envelope.command.type,
            actor: envelope.meta.actor,
            details: {
              commandId: envelope.meta.commandId,
              historyId: commandResult.historyId,
              ...(envelope.meta.correlationId
                ? { correlationId: envelope.meta.correlationId }
                : {}),
              changedEntityIds: commandResult.changedEntityIds,
              createdEntityIds: commandResult.createdEntityIds,
              ...(handleResult?.result !== undefined
                ? { result: handleResult.result }
                : {}),
            },
            createdAt: tx.now(),
          };
          await tx.add("auditEvents", auditEvent);
        }
        await recordEntityChanges(tx, {
          workspaceId,
          boardId,
          commandId: envelope.meta.commandId,
          historyId,
          command: envelope.command,
          actor: envelope.meta.actor,
          changes,
          handleResult,
        });
        return commandResult;
      });

      return ok(outcome);
    } catch (error) {
      if (error instanceof CommandFailure) {
        return err(error.error);
      }
      const message =
        error instanceof Error ? error.message : "Unknown command failure";
      return err({ code: "INTERNAL_ERROR", message });
    }
  }

  async function undo(
    workspaceId: WorkspaceId,
    historyId?: HistoryId,
  ): Promise<Result<CommandResult, CommandError>> {
    try {
      const result = await runner.run(HISTORY_UNDO_TABLES, async (rawTx) => {
        const recorder = new MutationRecorder();
        const tx = wrapTx(rawTx, recorder);
        return applyHistoryTransition(tx, workspaceId, "undo", historyId);
      });
      return ok(result);
    } catch (error) {
      return historyError(error, "Undo failed");
    }
  }

  async function redo(
    workspaceId: WorkspaceId,
    historyId?: HistoryId,
  ): Promise<Result<CommandResult, CommandError>> {
    try {
      const result = await runner.run(HISTORY_UNDO_TABLES, async (rawTx) => {
        const recorder = new MutationRecorder();
        const tx = wrapTx(rawTx, recorder);
        return applyHistoryTransition(tx, workspaceId, "redo", historyId);
      });
      return ok(result);
    } catch (error) {
      return historyError(error, "Redo failed");
    }
  }

  return { execute, undo, redo };
}

const HISTORY_UNDO_TABLES: TableName[] = [
  "history",
  "boards",
  "objects",
  "relations",
  "placements",
  "sections",
  "proposals",
  "discussions",
  "discussionOutcomes",
  "decisions",
  "decisionAnalysisRuns",
  "auditEvents",
];

function historyError(
  error: unknown,
  fallback: string,
): Result<CommandResult, CommandError> {
  if (error instanceof CommandFailure) return err(error.error);
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string" &&
    (error as { code: string }).code.startsWith("SQLITE_CONSTRAINT")
  ) {
    return err({
      code: "REVISION_CONFLICT",
      message:
        "Restoring history would violate a current uniqueness or reference constraint",
      details: { reason: "constraint" },
    });
  }
  return err({
    code: "INTERNAL_ERROR",
    message: error instanceof Error ? error.message : fallback,
  });
}

async function applyHistoryTransition(
  tx: TransactionContext,
  workspaceId: string,
  direction: Direction,
  expectedHistoryId?: string,
): Promise<CommandResult> {
  const meta = (await tx.listHistoryMeta(workspaceId)).sort(
    (a, b) => a.sequence - b.sequence,
  );
  const target = selectHistoryTarget(meta, direction);
  if (!target) {
    fail(
      "NOT_FOUND",
      direction === "undo" ? "Nothing to undo" : "Nothing to redo",
    );
  }
  if (expectedHistoryId && target.id !== expectedHistoryId) {
    fail(
      "HISTORY_STATE_CHANGED",
      direction === "undo"
        ? "History state changed before undo"
        : "History state changed before redo",
      {
        expectedHistoryId,
        actualHistoryId: target.id,
        direction,
      },
    );
  }

  const entry = await tx.get("history", target.id);
  if (!entry) {
    fail("NOT_FOUND", "History entry not found");
  }

  const orderedChanges =
    direction === "undo" ? [...entry.changes].reverse() : entry.changes;
  const plans: Array<{
    change: HistoryEntry["changes"][number];
    action: HistoryTransitionAction;
  }> = [];
  const conflicts: HistoryConflict[] = [];

  for (const change of orderedChanges) {
    const current = await tx.get(change.table, change.entityId);
    const plan = planHistoryTransition({
      change,
      direction,
      current: current == null ? null : (current as unknown as JsonValue),
    });
    if (!plan.ok) {
      conflicts.push(...plan.conflicts);
      continue;
    }
    plans.push({ change, action: plan.action });
  }

  if (conflicts.length > 0) {
    fail(
      "REVISION_CONFLICT",
      "Cannot apply history change because entities were modified after the operation",
      { direction, conflicts } as unknown as JsonValue,
    );
  }

  for (const { action } of plans) {
    if (action.kind === "noop") continue;
    if (action.kind === "delete") {
      await tx.delete(action.table, action.entityId);
    } else {
      const record = {
        ...(action.record as Record<string, JsonValue>),
        revision: tx.newRevision(),
        updatedAt: tx.now(),
      };
      await tx.put(action.table, record as never);
    }
  }

  await validateHistoryIntegrity(tx, orderedChanges, direction);

  await tx.put("history", {
    ...entry,
    status: direction === "undo" ? "undone" : "applied",
    undoneAt: direction === "undo" ? tx.now() : null,
    updatedAt: tx.now(),
    revision: tx.newRevision(),
  });

  const auditEvent: AuditEvent = {
    id: tx.newId(),
    workspaceId,
    boardId: entry.boardId,
    kind: direction,
    commandType: entry.commandType,
    actor: { type: "user" },
    details: {
      historyId: entry.id,
      sequence: entry.sequence,
      commandType: entry.commandType,
      changedEntityIds: entry.changes.map((change) => change.entityId),
    },
    createdAt: tx.now(),
  };
  await tx.add("auditEvents", auditEvent);

  return {
    commandId: entry.id,
    changedEntityIds: entry.changes.map((c) => c.entityId),
    createdEntityIds: [],
    historyId: entry.id,
  } satisfies CommandResult;
}

const IGNORED_CHANGE_FIELDS = new Set([
  "id",
  "workspaceId",
  "createdAt",
  "updatedAt",
  "revision",
]);

function isPlainRecord(value: unknown): value is Record<string, JsonValue> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function fieldKeys(value: JsonValue | null): string[] {
  if (!isPlainRecord(value)) return [];
  return Object.keys(value)
    .filter((key) => !IGNORED_CHANGE_FIELDS.has(key))
    .sort();
}

function changedFieldKeys(
  before: JsonValue | null,
  after: JsonValue | null,
): string[] {
  if (!isPlainRecord(before) || !isPlainRecord(after)) return [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys]
    .filter((key) => !IGNORED_CHANGE_FIELDS.has(key))
    .filter(
      (key) => JSON.stringify(before[key] ?? null) !==
        JSON.stringify(after[key] ?? null),
    )
    .sort();
}

function changeTypeOf(
  before: JsonValue | null,
  after: JsonValue | null,
): EntityChangeType | null {
  if (before == null && after != null) return "created";
  if (before != null && after == null) return "deleted";
  if (before != null && after != null) return "updated";
  return null;
}

async function resolveProposalOperationKeys(
  tx: TransactionContext,
  command: AppCommand,
  handleResult: { boardId?: string | null; result?: JsonValue } | void,
): Promise<{
  proposalId?: string;
  byEntity: Map<string, string[]>;
}> {
  const byEntity = new Map<string, string[]>();
  if (command.type !== "apply_proposal") return { byEntity };
  const proposal = await tx.get("proposals", command.proposalId);
  if (!proposal) return { proposalId: command.proposalId, byEntity };
  const result =
    handleResult && "result" in handleResult
      ? (handleResult.result as { operationIds?: unknown } | undefined)
      : undefined;
  const closure = Array.isArray(result?.operationIds)
    ? new Set(
        result.operationIds.filter(
          (id): id is string => typeof id === "string",
        ),
      )
    : new Set(command.operationIds);
  const add = (key: string | null | undefined, opId: string) => {
    if (!key) return;
    const list = byEntity.get(key) ?? [];
    if (!list.includes(opId)) list.push(opId);
    byEntity.set(key, list);
  };
  for (const op of proposal.draft.operations) {
    if (!closure.has(op.opId)) continue;
    const state = proposal.operationStates.find((s) => s.opId === op.opId);
    if (!state || state.status !== "applied") continue;
    switch (op.type) {
      case "create_object": {
        const id = state.resolvedObjectId ?? state.resolvedEntityId;
        if (id) add(`objects:${id}`, op.opId);
        break;
      }
      case "update_object":
      case "reclassify_object": {
        add(`objects:${state.resolvedObjectId ?? op.target.objectId}`, op.opId);
        break;
      }
      case "append_object_annotation": {
        add(`objects:${op.target.objectId}`, op.opId);
        break;
      }
      case "create_relation":
      case "update_relation": {
        const id =
          state.resolvedRelationId ??
          (op.type === "update_relation"
            ? op.target.relationId
            : state.resolvedEntityId);
        if (id) add(`relations:${id}`, op.opId);
        break;
      }
      case "create_section": {
        const id = state.resolvedSectionId ?? state.resolvedEntityId;
        if (id) add(`sections:${id}`, op.opId);
        break;
      }
      case "place_object": {
        const id = state.resolvedPlacementId ?? state.resolvedEntityId;
        if (id) add(`placements:${id}`, op.opId);
        break;
      }
    }
  }
  return { proposalId: command.proposalId, byEntity };
}

async function recordEntityChanges(
  tx: TransactionContext,
  input: {
    workspaceId: string;
    boardId: string | null;
    commandId: string;
    historyId: string | null;
    command: AppCommand;
    actor: CommandEnvelope["meta"]["actor"];
    changes: EntitySnapshotChange[];
    handleResult?: { boardId?: string | null; result?: JsonValue } | void;
  },
): Promise<void> {
  if (input.workspaceId === "unknown-workspace") return;
  if (input.changes.length === 0) return;
  const proposal = await resolveProposalOperationKeys(
    tx,
    input.command,
    input.handleResult,
  );
  for (const change of input.changes) {
    const changeType = changeTypeOf(change.before, change.after);
    if (!changeType) continue;
    const changedFields =
      changeType === "updated"
        ? changedFieldKeys(change.before, change.after)
        : fieldKeys(change.after ?? change.before);
    if (changeType === "updated" && changedFields.length === 0) continue;
    const key = `${change.table}:${change.entityId}`;
    const operationIds = proposal.byEntity.get(key);
    const record: EntityChangeAudit = {
      id: tx.newId(),
      workspaceId: input.workspaceId,
      boardId: input.boardId,
      entityTable: change.table,
      entityId: change.entityId,
      changeType,
      changedFields,
      commandId: input.commandId,
      historyId: input.historyId,
      commandType: input.command.type,
      actor: input.actor,
      ...(proposal.proposalId
        ? { proposalId: proposal.proposalId }
        : {}),
      ...(operationIds && operationIds.length > 0 ? { operationIds } : {}),
      createdAt: tx.now(),
    };
    await tx.add("entityChanges", record);
  }
}

function mergeHistoryChanges(
  existing: EntitySnapshotChange[],
  incoming: EntitySnapshotChange[],
): EntitySnapshotChange[] {
  const merged = new Map<string, EntitySnapshotChange>();
  for (const change of existing) {
    merged.set(`${change.table}:${change.entityId}`, change);
  }
  for (const change of incoming) {
    const key = `${change.table}:${change.entityId}`;
    const prior = merged.get(key);
    if (prior) {
      merged.set(key, { ...prior, after: change.after });
    } else {
      merged.set(key, change);
    }
  }
  return [...merged.values()];
}

function selectHistoryTarget(
  meta: HistoryMetaEntry[],
  direction: Direction,
): HistoryMetaEntry | null {
  if (meta.length === 0) return null;
  let seenUndone = false;
  for (const entry of meta) {
    if (entry.status === "undone") {
      seenUndone = true;
    } else if (seenUndone) {
      fail(
        "INTERNAL_ERROR",
        "History state is inconsistent: applied entries must precede undone entries",
      );
    }
  }

  if (direction === "undo") {
    return [...meta].reverse().find((entry) => entry.status === "applied") ?? null;
  }
  return meta.find((entry) => entry.status === "undone") ?? null;
}

async function validateHistoryIntegrity(
  tx: TransactionContext,
  changes: HistoryEntry["changes"],
  direction: Direction,
): Promise<void> {
  const conflicts: HistoryConflict[] = [];
  const seen = new Set<string>();
  for (const change of changes) {
    const key = `${change.table}:${change.entityId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const { table, entityId } = change;

    if (table === "objects") {
      const object = await tx.get("objects", entityId);
      if (!object) {
        const placements = await tx.listPlacementsByObject(entityId);
        for (const placement of placements) {
          conflicts.push({
            table,
            entityId,
            reason: "referenced",
            referrer: { table: "placements", entityId: placement.id },
          });
        }
        const relations = await tx.listRelationsByObject(entityId);
        for (const relation of relations) {
          conflicts.push({
            table,
            entityId,
            reason: "referenced",
            referrer: { table: "relations", entityId: relation.id },
          });
        }
      } else {
        try {
          const details = normalizeObjectDetails(
            object.type,
            object.details,
          );
          assertObjectDetailsMatchType(object.type, details);
        } catch {
          conflicts.push({
            table,
            entityId,
            reason: "modified",
            fields: ["type", "details"],
          });
        }
      }
    }

    if (table === "relations") {
      const relation = await tx.get("relations", entityId);
      if (relation) {
        const source = await tx.get("objects", relation.sourceObjectId);
        const target = await tx.get("objects", relation.targetObjectId);
        if (!source || !target) {
          conflicts.push({
            table,
            entityId,
            reason: "referenced",
            fields: [
              ...(source ? [] : ["sourceObjectId"]),
              ...(target ? [] : ["targetObjectId"]),
            ],
          });
        }
        const duplicate = await tx.findRelation(
          relation.workspaceId,
          relation.sourceObjectId,
          relation.targetObjectId,
          relation.type,
        );
        if (duplicate && duplicate.id !== relation.id) {
          conflicts.push({
            table,
            entityId,
            reason: "referenced",
            fields: ["type"],
            referrer: { table: "relations", entityId: duplicate.id },
          });
        }
      }
    }

    if (table === "placements") {
      const placement = await tx.get("placements", entityId);
      if (placement) {
        const board = await tx.get("boards", placement.boardId);
        const object = await tx.get("objects", placement.objectId);
        if (!board || !object) {
          conflicts.push({
            table,
            entityId,
            reason: "referenced",
            fields: [
              ...(board ? [] : ["boardId"]),
              ...(object ? [] : ["objectId"]),
            ],
          });
        }
        if (placement.sectionId) {
          const section = await tx.get("sections", placement.sectionId);
          if (!section || section.boardId !== placement.boardId) {
            conflicts.push({
              table,
              entityId,
              reason: "referenced",
              fields: ["sectionId"],
            });
          }
        }
        const siblings = await tx.listPlacementsByBoard(placement.boardId);
        const duplicate = siblings.find(
          (item) =>
            item.id !== placement.id &&
            item.objectId === placement.objectId,
        );
        if (duplicate) {
          conflicts.push({
            table,
            entityId,
            reason: "referenced",
            fields: ["objectId"],
            referrer: { table: "placements", entityId: duplicate.id },
          });
        }
      }
    }

    if (table === "sections") {
      const section = await tx.get("sections", entityId);
      if (section) {
        const board = await tx.get("boards", section.boardId);
        if (!board) {
          conflicts.push({
            table,
            entityId,
            reason: "referenced",
            fields: ["boardId"],
          });
        }
      }
      const children = await tx.listPlacementsBySection(entityId);
      if (!section && children.length > 0) {
        for (const placement of children) {
          conflicts.push({
            table,
            entityId,
            reason: "referenced",
            referrer: { table: "placements", entityId: placement.id },
          });
        }
      }
    }

    if (table === "discussions") {
      const discussion = await tx.get("discussions", entityId);
      if (discussion) {
        const ids = new Set<string>();
        if (discussion.scope?.kind === "inquiry") {
          for (const id of discussion.scope.rootObjectIds) ids.add(id);
        } else if (discussion.scope?.kind === "selection") {
          for (const id of discussion.scope.objectIds) ids.add(id);
        }
        for (const id of discussion.pinnedObjectIds ?? []) ids.add(id);
        if (discussion.branch?.anchorObjectId) {
          ids.add(discussion.branch.anchorObjectId);
        }
        for (const objectId of ids) {
          if (!(await tx.get("objects", objectId))) {
            conflicts.push({
              table,
              entityId,
              reason: "referenced",
              referrer: { table: "objects", entityId: objectId },
            });
          }
        }
      }
    }

    if (table === "discussionOutcomes") {
      const outcome = await tx.get("discussionOutcomes", entityId);
      if (
        outcome?.promotedObjectId &&
        !(await tx.get("objects", outcome.promotedObjectId))
      ) {
        conflicts.push({
          table,
          entityId,
          reason: "referenced",
          referrer: { table: "objects", entityId: outcome.promotedObjectId },
        });
      }
    }

    if (table === "decisions") {
      const decision = await tx.get("decisions", entityId);
      if (!decision) {
        const runs = await tx.listDecisionAnalysisRuns(entityId);
        for (const run of runs) {
          conflicts.push({
            table,
            entityId,
            reason: "referenced",
            referrer: { table: "decisionAnalysisRuns", entityId: run.id },
          });
        }
      } else {
        const frame = decision.frame;
        const frameObjectIds = [
          frame.questionObjectId,
          ...frame.optionObjectIds,
          ...frame.criterionObjectIds,
          ...frame.scenarioObjectIds,
          ...frame.evidenceObjectIds,
        ];
        for (const objectId of new Set(frameObjectIds)) {
          if (!(await tx.get("objects", objectId))) {
            conflicts.push({
              table,
              entityId,
              reason: "referenced",
              referrer: { table: "objects", entityId: objectId },
            });
          }
        }
        if (decision.currentDecision) {
          const outcome = await tx.get(
            "discussionOutcomes",
            decision.currentDecision.outcomeId,
          );
          if (!outcome) {
            conflicts.push({
              table,
              entityId,
              reason: "referenced",
              referrer: {
                table: "discussionOutcomes",
                entityId: decision.currentDecision.outcomeId,
              },
            });
          }
          const run = await tx.get(
            "decisionAnalysisRuns",
            decision.currentDecision.analysisRunId,
          );
          if (!run || run.decisionId !== decision.id) {
            conflicts.push({
              table,
              entityId,
              reason: "referenced",
              referrer: {
                table: "decisionAnalysisRuns",
                entityId: decision.currentDecision.analysisRunId,
              },
            });
          }
        }
      }
    }

    if (table === "proposals") {
      const proposal = await tx.get("proposals", entityId);
      if (proposal?.promotionSource) {
        const outcome = await tx.get(
          "discussionOutcomes",
          proposal.promotionSource.outcomeId,
        );
        if (!outcome) {
          conflicts.push({
            table,
            entityId,
            reason: "referenced",
            referrer: {
              table: "discussionOutcomes",
              entityId: proposal.promotionSource.outcomeId,
            },
          });
        }
      }
    }
  }

  if (conflicts.length > 0) {
    fail(
      "REVISION_CONFLICT",
      "Cannot apply history change because the resulting workspace would violate references or constraints",
      { direction, conflicts } as unknown as JsonValue,
    );
  }
}

function wrapTx(
  raw: TransactionContext,
  recorder: MutationRecorder,
): TransactionContext {
  return {
    now: () => raw.now(),
    newId: () => raw.newId(),
    newRevision: () => raw.newRevision(),
    get: async (table, id) => raw.get(table, id),
    add: async (table, record) => {
      const id =
        "id" in record
          ? (record as { id: string }).id
          : (record as { boardId: string }).boardId;
      recorder.recordBefore(table, id, undefined);
      await raw.add(table, record);
      recorder.recordAfter(table, id, record);
    },
    put: async (table, record) => {
      const id =
        "id" in record
          ? (record as { id: string }).id
          : (record as { boardId: string }).boardId;
      const before = await raw.get(table, id);
      recorder.recordBefore(table, id, before);
      await raw.put(table, record);
      recorder.recordAfter(table, id, record);
    },
    delete: async (table, id) => {
      const before = await raw.get(table, id);
      recorder.recordBefore(table, id, before);
      await raw.delete(table, id);
      recorder.recordAfter(table, id, null);
    },
    listPlacementsByBoard: (boardId) => raw.listPlacementsByBoard(boardId),
    listPlacementsByObject: (objectId) => raw.listPlacementsByObject(objectId),
    listPlacementsBySection: (sectionId) =>
      raw.listPlacementsBySection(sectionId),
    listRelationsByObject: (objectId) => raw.listRelationsByObject(objectId),
    listRelationsByWorkspace: (workspaceId) =>
      raw.listRelationsByWorkspace(workspaceId),
    findRelation: (workspaceId, source, target, type) =>
      raw.findRelation(workspaceId, source, target, type),
    findMessageByRequestId: (discussionId, requestId) =>
      raw.findMessageByRequestId(discussionId, requestId),
    listOutcomesByDiscussion: (discussionId) =>
      raw.listOutcomesByDiscussion(discussionId),
    findOutcomeByCaptureKey: (discussionId, captureKey) =>
      raw.findOutcomeByCaptureKey(discussionId, captureKey),
    listHistory: (workspaceId) => raw.listHistory(workspaceId),
    listHistoryMeta: (workspaceId) => raw.listHistoryMeta(workspaceId),
    listDecisionAnalysisRuns: (decisionId) =>
      raw.listDecisionAnalysisRuns(decisionId),
    listObjectsByIds: (ids) => raw.listObjectsByIds(ids),
  };
}

function inferBoardId(command: AppCommand): string | null {
  if ("boardId" in command && typeof command.boardId === "string") {
    return command.boardId;
  }
  return null;
}

function inferWorkspaceId(
  command: AppCommand,
  handleResult?: { boardId?: string | null; result?: JsonValue } | void,
): string {
  if ("workspaceId" in command && typeof command.workspaceId === "string") {
    return command.workspaceId;
  }
  if (
    handleResult &&
    handleResult.result &&
    typeof handleResult.result === "object" &&
    handleResult.result !== null &&
    "workspaceId" in handleResult.result &&
    typeof (handleResult.result as { workspaceId?: unknown }).workspaceId ===
      "string"
  ) {
    return (handleResult.result as { workspaceId: string }).workspaceId;
  }
  // Fallback — handlers should return workspaceId in result when needed
  return "unknown-workspace";
}

async function trimHistory(
  tx: TransactionContext,
  workspaceId: string,
): Promise<void> {
  if (workspaceId === "unknown-workspace") return;
  const entries = (await tx.listHistoryMeta(workspaceId)).sort(
    (a, b) => a.sequence - b.sequence,
  );
  const excess = entries.length - HISTORY_LIMIT;
  if (excess <= 0) return;
  for (let index = 0; index < excess; index += 1) {
    const entry = entries[index];
    if (!entry) break;
    await tx.delete("history", entry.id);
  }
}
