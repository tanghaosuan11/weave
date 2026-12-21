import { AsyncLocalStorage } from "node:async_hooks";
import type { SqliteDb } from "./client.js";

export interface WriteCoordinator {
  runExclusive<T>(task: () => Promise<T> | T): Promise<T>;
  runTransaction<T>(task: () => Promise<T>): Promise<T>;
}

/**
 * Serialize every write that shares a SQLite connection. SQLite transactions
 * are connection state, so two async tasks must never interleave BEGIN/COMMIT
 * on the same connection.
 */
export function createWriteCoordinator(
  sqlite: SqliteDb,
): WriteCoordinator {
  let tail: Promise<void> = Promise.resolve();
  const active = new AsyncLocalStorage<true>();

  function schedule<T>(task: () => Promise<T> | T): Promise<T> {
    if (active.getStore()) {
      return Promise.reject(
        new Error("Nested database write is not allowed inside a transaction"),
      );
    }
    const run = tail.then(() =>
      active.run(true, async () => await task()),
    );
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  return {
    runExclusive<T>(task: () => Promise<T> | T): Promise<T> {
      return schedule(task);
    },

    runTransaction<T>(task: () => Promise<T>): Promise<T> {
      return schedule(async () => {
        sqlite.exec("BEGIN IMMEDIATE");
        try {
          const value = await task();
          sqlite.exec("COMMIT");
          return value;
        } catch (error) {
          try {
            sqlite.exec("ROLLBACK");
          } catch {
            // Preserve the original failure; the connection will be discarded
            // or retried by the caller if rollback itself is impossible.
          }
          throw error;
        }
      });
    },
  };
}
