import { and, asc, eq } from "drizzle-orm";
import type {
  AgentSessionOperationRecord,
  AgentSessionOperationStore,
} from "./agent-session-contracts.js";
import type { AppDb } from "../infrastructure/db/client.js";
import * as tables from "../infrastructure/db/schema.js";
import type { WriteCoordinator } from "../infrastructure/db/write-coordinator.js";

export interface SqliteAgentSessionOperationStoreOptions {
  readDb?: AppDb;
  coordinator?: WriteCoordinator;
}

export function createSqliteAgentSessionOperationStore(
  db: AppDb,
  options: SqliteAgentSessionOperationStoreOptions = {},
): AgentSessionOperationStore {
  const readDb = options.readDb ?? db;
  const writeExclusive = <T>(task: () => T | Promise<T>): Promise<T> =>
    options.coordinator
      ? options.coordinator.runExclusive(task)
      : Promise.resolve().then(task);

  return {
    async recordOperation(record) {
      const payload = JSON.stringify(record);
      await writeExclusive(() => {
        db.insert(tables.agentSessionOperations)
          .values({
            id: record.id,
            sessionRef: record.sessionRef,
            operation: record.operation,
            status: record.status,
            createdAt: record.createdAt,
            payload,
          })
          .onConflictDoUpdate({
            target: tables.agentSessionOperations.id,
            set: {
              status: record.status,
              payload,
            },
          })
          .run();
      });
    },

    async listOperations(sessionRef) {
      const query = readDb
        .select()
        .from(tables.agentSessionOperations);
      const rows = sessionRef
        ? query
            .where(eq(tables.agentSessionOperations.sessionRef, sessionRef))
            .orderBy(asc(tables.agentSessionOperations.createdAt))
            .all()
        : query
            .orderBy(asc(tables.agentSessionOperations.createdAt))
            .all();
      return rows.map(
        (row) =>
          JSON.parse(row.payload) as AgentSessionOperationRecord,
      );
    },

    async isInvalidated(sessionRef) {
      const row = readDb
        .select({ id: tables.agentSessionOperations.id })
        .from(tables.agentSessionOperations)
        .where(
          and(
            eq(tables.agentSessionOperations.sessionRef, sessionRef),
            eq(tables.agentSessionOperations.operation, "invalidate"),
            eq(tables.agentSessionOperations.status, "succeeded"),
          ),
        )
        .limit(1)
        .get();
      return Boolean(row);
    },
  };
}
