import { asc, desc, eq } from "drizzle-orm";
import type {
  AgentRunRecord,
  AgentRunStore,
  AgentToolInvocationRecord,
} from "./contracts.js";
import type { AppDb } from "../infrastructure/db/client.js";
import * as tables from "../infrastructure/db/schema.js";
import type { WriteCoordinator } from "../infrastructure/db/write-coordinator.js";

export interface SqliteAgentRunStoreOptions {
  readDb?: AppDb;
  coordinator?: WriteCoordinator;
}

export interface SqliteAgentRunStore extends AgentRunStore {
  listRunsByWorkspace(workspaceId: string, limit?: number): AgentRunRecord[];
  listInvocationsByWorkspace(
    workspaceId: string,
    limit?: number,
  ): AgentToolInvocationRecord[];
}

function parsePayload<T>(payload: string): T {
  return JSON.parse(payload) as T;
}

export function createSqliteAgentRunStore(
  db: AppDb,
  options: SqliteAgentRunStoreOptions = {},
): SqliteAgentRunStore {
  const readDb = options.readDb ?? db;
  const writeExclusive = <T>(task: () => T | Promise<T>): Promise<T> =>
    options.coordinator
      ? options.coordinator.runExclusive(task)
      : Promise.resolve().then(task);

  return {
    async saveRun(run) {
      const scope = run.taskManifest.initialScope;
      const payload = JSON.stringify(run);
      await writeExclusive(() => {
        db.insert(tables.agentRuns)
          .values({
            id: run.id,
            workspaceId: scope.workspaceId,
            boardId: scope.boardId,
            status: run.status,
            createdAt: run.createdAt,
            updatedAt: run.updatedAt,
            payload,
          })
          .onConflictDoUpdate({
            target: tables.agentRuns.id,
            set: {
              workspaceId: scope.workspaceId,
              boardId: scope.boardId,
              status: run.status,
              updatedAt: run.updatedAt,
              payload,
            },
          })
          .run();
      });
    },

    async getRun(runId) {
      const row = readDb
        .select()
        .from(tables.agentRuns)
        .where(eq(tables.agentRuns.id, runId))
        .get();
      return row
        ? parsePayload<AgentRunRecord>(row.payload)
        : null;
    },

    async listRunningRuns() {
      return readDb
        .select()
        .from(tables.agentRuns)
        .where(eq(tables.agentRuns.status, "running"))
        .orderBy(asc(tables.agentRuns.createdAt))
        .all()
        .map((row) => parsePayload<AgentRunRecord>(row.payload));
    },

    async recordToolInvocation(record) {
      const payload = JSON.stringify(record);
      await writeExclusive(() => {
        db.insert(tables.agentToolInvocations)
          .values({
            id: record.id,
            runId: record.runId,
            workspaceId: record.workspaceId,
            boardId: record.boardId,
            toolId: record.toolId,
            status: record.status,
            startedAt: record.startedAt,
            finishedAt: record.finishedAt ?? null,
            payload,
          })
          .onConflictDoUpdate({
            target: tables.agentToolInvocations.id,
            set: {
              runId: record.runId,
              workspaceId: record.workspaceId,
              boardId: record.boardId,
              toolId: record.toolId,
              status: record.status,
              startedAt: record.startedAt,
              finishedAt: record.finishedAt ?? null,
              payload,
            },
          })
          .run();
      });
    },

    async listToolInvocations(runId) {
      return readDb
        .select()
        .from(tables.agentToolInvocations)
        .where(eq(tables.agentToolInvocations.runId, runId))
        .orderBy(asc(tables.agentToolInvocations.startedAt))
        .all()
        .map((row) =>
          parsePayload<AgentToolInvocationRecord>(row.payload),
        );
    },

    listRunsByWorkspace(workspaceId, limit = 50) {
      return readDb
        .select()
        .from(tables.agentRuns)
        .where(eq(tables.agentRuns.workspaceId, workspaceId))
        .orderBy(desc(tables.agentRuns.createdAt))
        .limit(limit)
        .all()
        .map((row) => parsePayload<AgentRunRecord>(row.payload));
    },

    listInvocationsByWorkspace(workspaceId, limit = 200) {
      return readDb
        .select()
        .from(tables.agentToolInvocations)
        .where(eq(tables.agentToolInvocations.workspaceId, workspaceId))
        .orderBy(desc(tables.agentToolInvocations.startedAt))
        .limit(limit)
        .all()
        .map((row) =>
          parsePayload<AgentToolInvocationRecord>(row.payload),
        );
    },
  };
}
