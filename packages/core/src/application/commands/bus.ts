import type { Result } from "../../domain/common/types.js";
import { err, ok } from "../../domain/common/types.js";
import type { HistoryEntry } from "../../domain/history/types.js";
import type { WorkspaceId, HistoryId } from "../../domain/common/types.js";
import type { TransactionRunner, TableName } from "../ports/transaction.js";
import type {
  AppCommand,
  CommandEnvelope,
  CommandError,
  CommandResult,
} from "./types.js";
import type { CommandHandler } from "./handler.js";
import { CommandFailure } from "./errors.js";
import { MutationRecorder } from "./mutation-recorder.js";
import type { JsonValue } from "../../domain/common/types.js";
import type { KnowledgeObject } from "../../domain/knowledge/types.js";
import { repairLegacyObjectDetails } from "../../domain/knowledge/types.js";

const HISTORY_LIMIT = 500;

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

function withRevisionRefresh<T extends { revision: string }>(
  entity: T,
  newRevision: string,
  now: number,
): T {
  return { ...entity, revision: newRevision, updatedAt: now };
}

/** Do not let undo/redo reintroduce legacy kind=none object details. */
function repairHistorySnapshot(
  table: string,
  value: JsonValue | null,
): JsonValue | null {
  if (table !== "objects" || value === null) return value;
  return repairLegacyObjectDetails(
    value as unknown as KnowledgeObject,
  ).object as unknown as JsonValue;
}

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
      ...new Set([...handler.tables, "history" as const]),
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
        if (handler.undoable) {
          if (changes.length > 0) {
            // Clear redo branch: delete undone entries newer than applied tip
            await clearRedoBranch(tx, workspaceId);

            historyId = tx.newId();
            const priorHistory = await tx.listHistory(workspaceId);
            const latestHistoryAt = priorHistory.reduce(
              (latest, entry) => Math.max(latest, entry.createdAt),
              0,
            );
            const now = Math.max(tx.now(), latestHistoryAt + 1);
            const entry: HistoryEntry = {
              id: historyId,
              workspaceId,
              createdAt: now,
              updatedAt: now,
              revision: tx.newRevision(),
              boardId: handleResult?.boardId ?? inferBoardId(envelope.command),
              commandType: envelope.command.type,
              groupId: envelope.meta.historyGroupId ?? null,
              status: "applied",
              changes,
              undoneAt: null,
            };
            await tx.add("history", entry);
            await trimHistory(tx, workspaceId);
          }
        } else if (changes.length > 0) {
          // A non-undoable write still invalidates a linear redo branch.
          await clearRedoBranch(tx, workspaceId);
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
      const result = await runner.run(
        [
          "history",
          "boards",
          "objects",
          "relations",
          "placements",
          "sections",
          "proposals",
          "discussions",
          "discussionOutcomes",
        ],
        async (rawTx) => {
          const recorder = new MutationRecorder();
          const tx = wrapTx(rawTx, recorder);
          const entries = (await tx.listHistory(workspaceId)).sort(
            (a, b) => b.createdAt - a.createdAt,
          );
          const tip = entries.find((e) => e.status === "applied");
          if (!tip) {
            throw new CommandFailure({
              code: "NOT_FOUND",
              message: "Nothing to undo",
            });
          }
          if (historyId && tip.id !== historyId) {
            throw new CommandFailure({
              code: "VALIDATION_FAILED",
              message: "Can only undo the latest applied history entry",
            });
          }

          for (const change of [...tip.changes].reverse()) {
            if (change.before == null) {
              await tx.delete(change.table, change.entityId);
            } else {
              const restored = withRevisionRefresh(
                repairHistorySnapshot(
                  change.table,
                  change.before,
                ) as { revision: string; updatedAt: number },
                tx.newRevision(),
                tx.now(),
              );
              await tx.put(change.table, restored as never);
            }
          }

          await tx.put("history", {
            ...tip,
            status: "undone",
            undoneAt: tx.now(),
            updatedAt: tx.now(),
            revision: tx.newRevision(),
          });

          return {
            commandId: tip.id,
            changedEntityIds: tip.changes.map((c) => c.entityId),
            createdEntityIds: [],
            historyId: tip.id,
          } satisfies CommandResult;
        },
      );
      return ok(result);
    } catch (error) {
      if (error instanceof CommandFailure) return err(error.error);
      return err({
        code: "INTERNAL_ERROR",
        message: error instanceof Error ? error.message : "Undo failed",
      });
    }
  }

  async function redo(
    workspaceId: WorkspaceId,
    historyId?: HistoryId,
  ): Promise<Result<CommandResult, CommandError>> {
    try {
      const result = await runner.run(
        [
          "history",
          "boards",
          "objects",
          "relations",
          "placements",
          "sections",
          "proposals",
          "discussions",
          "discussionOutcomes",
        ],
        async (rawTx) => {
          const recorder = new MutationRecorder();
          const tx = wrapTx(rawTx, recorder);
          const entries = (await tx.listHistory(workspaceId)).sort(
            (a, b) => a.createdAt - b.createdAt,
          );
          const latestUndone = [...entries]
            .reverse()
            .find((e) => e.status === "undone");
          if (!latestUndone) {
            throw new CommandFailure({
              code: "NOT_FOUND",
              message: "Nothing to redo",
            });
          }
          // Ensure no applied entry is newer
          const newerApplied = entries.some(
            (e) =>
              e.status === "applied" && e.createdAt > latestUndone.createdAt,
          );
          if (newerApplied) {
            throw new CommandFailure({
              code: "VALIDATION_FAILED",
              message: "Redo branch was invalidated by a newer command",
            });
          }
          if (historyId && latestUndone.id !== historyId) {
            throw new CommandFailure({
              code: "VALIDATION_FAILED",
              message: "Can only redo the latest undone history entry",
            });
          }

          for (const change of latestUndone.changes) {
            if (change.after == null) {
              await tx.delete(change.table, change.entityId);
            } else {
              const restored = withRevisionRefresh(
                repairHistorySnapshot(
                  change.table,
                  change.after,
                ) as { revision: string; updatedAt: number },
                tx.newRevision(),
                tx.now(),
              );
              await tx.put(change.table, restored as never);
            }
          }

          await tx.put("history", {
            ...latestUndone,
            status: "applied",
            undoneAt: null,
            updatedAt: tx.now(),
            revision: tx.newRevision(),
          });

          return {
            commandId: latestUndone.id,
            changedEntityIds: latestUndone.changes.map((c) => c.entityId),
            createdEntityIds: [],
            historyId: latestUndone.id,
          } satisfies CommandResult;
        },
      );
      return ok(result);
    } catch (error) {
      if (error instanceof CommandFailure) return err(error.error);
      return err({
        code: "INTERNAL_ERROR",
        message: error instanceof Error ? error.message : "Redo failed",
      });
    }
  }

  return { execute, undo, redo };
}

function wrapTx(
  raw: import("../ports/transaction.js").TransactionContext,
  recorder: MutationRecorder,
): import("../ports/transaction.js").TransactionContext {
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

async function clearRedoBranch(
  tx: import("../ports/transaction.js").TransactionContext,
  workspaceId: string,
): Promise<void> {
  if (workspaceId === "unknown-workspace") return;
  const entries = await tx.listHistory(workspaceId);
  for (const entry of entries) {
    if (entry.status === "undone") {
      await tx.delete("history", entry.id);
    }
  }
}

async function trimHistory(
  tx: import("../ports/transaction.js").TransactionContext,
  workspaceId: string,
): Promise<void> {
  if (workspaceId === "unknown-workspace") return;
  const entries = (await tx.listHistory(workspaceId)).sort(
    (a, b) => a.createdAt - b.createdAt,
  );
  const excess = entries.length - HISTORY_LIMIT;
  if (excess <= 0) return;
  // Only delete oldest completed (applied or undone) entries from the bottom
  for (let i = 0; i < excess; i += 1) {
    const entry = entries[i];
    if (!entry) break;
    await tx.delete("history", entry.id);
  }
}
