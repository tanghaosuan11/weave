import type { JsonValue } from "../../domain/common/types.js";
import type {
  EntitySnapshotChange,
  HistoryTableName,
} from "../../domain/history/types.js";
import { HISTORY_TABLES } from "../../domain/history/types.js";
import type { DatabaseRecord, TableName } from "../ports/transaction.js";

interface MutationState {
  table: HistoryTableName;
  entityId: string;
  before: JsonValue | null;
  after: JsonValue | null;
}

function cloneJson<T>(value: T): T {
  return structuredClone(value);
}

export class MutationRecorder {
  private readonly mutations = new Map<string, MutationState>();

  private key(table: string, id: string): string {
    return `${table}:${id}`;
  }

  private trackable(table: TableName): table is HistoryTableName {
    return HISTORY_TABLES.has(table as HistoryTableName);
  }

  recordBefore<K extends TableName>(
    table: K,
    id: string,
    before: DatabaseRecord<K> | undefined,
  ): void {
    if (!this.trackable(table)) return;
    const key = this.key(table, id);
    const existing = this.mutations.get(key);
    if (existing) return;
    this.mutations.set(key, {
      table,
      entityId: id,
      before: before == null ? null : (cloneJson(before) as unknown as JsonValue),
      after: null,
    });
  }

  recordAfter<K extends TableName>(
    table: K,
    id: string,
    after: DatabaseRecord<K> | null,
  ): void {
    if (!this.trackable(table)) return;
    const key = this.key(table, id);
    const existing = this.mutations.get(key);
    if (!existing) {
      this.mutations.set(key, {
        table,
        entityId: id,
        before: null,
        after: after == null ? null : (cloneJson(after) as unknown as JsonValue),
      });
      return;
    }
    existing.after = after == null ? null : (cloneJson(after) as unknown as JsonValue);
  }

  getChanges(): EntitySnapshotChange[] {
    return [...this.mutations.values()].filter(
      (m) => JSON.stringify(m.before) !== JSON.stringify(m.after),
    );
  }

  getChangedIds(): string[] {
    return this.getChanges()
      .filter((c) => c.after != null)
      .map((c) => c.entityId);
  }

  getCreatedIds(): string[] {
    return this.getChanges()
      .filter((c) => c.before == null && c.after != null)
      .map((c) => c.entityId);
  }
}
