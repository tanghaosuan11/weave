import type { JsonValue } from "../../domain/common/types.js";
import type {
  EntitySnapshotChange,
  HistoryTableName,
} from "../../domain/history/types.js";
import {
  repairLegacyObjectDetails,
  type KnowledgeObject,
} from "../../domain/knowledge/types.js";

export const HISTORY_METADATA_FIELDS = new Set([
  "id",
  "workspaceId",
  "createdAt",
  "revision",
  "updatedAt",
]);

const PRESERVE_FIELDS: Partial<Record<HistoryTableName, readonly string[]>> = {
  objects: ["revisitReviews"],
};

export interface HistoryConflict {
  table: HistoryTableName;
  entityId: string;
  reason: "modified" | "missing" | "exists" | "referenced";
  fields?: string[];
  referrer?: { table: string; entityId: string };
}

export type HistoryTransitionAction =
  | { kind: "noop" }
  | {
      kind: "put";
      table: HistoryTableName;
      entityId: string;
      mode: "create" | "update";
      fields: string[];
      record: JsonValue;
    }
  | { kind: "delete"; table: HistoryTableName; entityId: string };

export type HistoryTransitionPlan =
  | { ok: true; action: HistoryTransitionAction }
  | { ok: false; conflicts: HistoryConflict[] };

export function normalizeHistorySnapshot(
  table: HistoryTableName,
  value: JsonValue | null,
): JsonValue | null {
  if (value == null) return null;
  if (table !== "objects") return value;
  if (!isRecord(value)) return value;
  try {
    return repairLegacyObjectDetails(
      value as unknown as KnowledgeObject,
    ).object as unknown as JsonValue;
  } catch {
    return value;
  }
}

export function historyPreserveFields(
  table: HistoryTableName,
): readonly string[] {
  return PRESERVE_FIELDS[table] ?? [];
}

export function changedHistoryFields(
  table: HistoryTableName,
  from: JsonValue,
  to: JsonValue,
): string[] {
  if (!isRecord(from) || !isRecord(to)) return [];
  const preserve = new Set(historyPreserveFields(table));
  const keys = new Set([...Object.keys(from), ...Object.keys(to)]);
  const changed: string[] = [];
  for (const key of keys) {
    if (HISTORY_METADATA_FIELDS.has(key) || preserve.has(key)) continue;
    if (!deepEqual(fieldValue(from, key), fieldValue(to, key))) {
      changed.push(key);
    }
  }
  return changed.sort();
}

export function planHistoryTransition(params: {
  change: EntitySnapshotChange;
  direction: "undo" | "redo";
  current: JsonValue | null | undefined;
}): HistoryTransitionPlan {
  const { change, direction } = params;
  const from = normalizeHistorySnapshot(
    change.table,
    direction === "undo" ? change.after : change.before,
  );
  const to = normalizeHistorySnapshot(
    change.table,
    direction === "undo" ? change.before : change.after,
  );
  const current = params.current ?? null;
  const { table, entityId } = change;

  if (from == null && to == null) {
    return { ok: true, action: { kind: "noop" } };
  }

  if (from == null) {
    if (current != null) {
      return {
        ok: false,
        conflicts: [{ table, entityId, reason: "exists" }],
      };
    }
    if (!isRecord(to)) {
      return {
        ok: false,
        conflicts: [{ table, entityId, reason: "modified", fields: [] }],
      };
    }
    return {
      ok: true,
      action: {
        kind: "put",
        table,
        entityId,
        mode: "create",
        fields: [],
        record: structuredClone(to) as JsonValue,
      },
    };
  }

  if (to == null) {
    if (current == null) {
      return {
        ok: false,
        conflicts: [{ table, entityId, reason: "missing" }],
      };
    }
    const mismatched = fullEntityMismatchFields(current, from);
    if (mismatched.length > 0) {
      return {
        ok: false,
        conflicts: [
          { table, entityId, reason: "modified", fields: mismatched },
        ],
      };
    }
    return { ok: true, action: { kind: "delete", table, entityId } };
  }

  if (current == null) {
    return {
      ok: false,
      conflicts: [{ table, entityId, reason: "missing" }],
    };
  }
  if (!isRecord(current) || !isRecord(from) || !isRecord(to)) {
    return {
      ok: false,
      conflicts: [{ table, entityId, reason: "modified", fields: [] }],
    };
  }

  const fields = changedHistoryFields(table, from, to);
  const mismatched = fields.filter(
    (field) =>
      !deepEqual(fieldValue(current, field), fieldValue(from, field)),
  );
  if (mismatched.length > 0) {
    return {
      ok: false,
      conflicts: [
        { table, entityId, reason: "modified", fields: mismatched },
      ],
    };
  }

  const record = structuredClone(current) as Record<string, JsonValue>;
  for (const field of fields) {
    if (hasValue(to, field)) {
      record[field] = structuredClone(to[field]!) as JsonValue;
    } else {
      delete record[field];
    }
  }
  return {
    ok: true,
    action: {
      kind: "put",
      table,
      entityId,
      mode: "update",
      fields,
      record: record as JsonValue,
    },
  };
}

function fullEntityMismatchFields(
  current: JsonValue,
  expected: JsonValue,
): string[] {
  if (!isRecord(current) || !isRecord(expected)) return ["*"];
  const keys = new Set([...Object.keys(current), ...Object.keys(expected)]);
  const mismatched: string[] = [];
  for (const key of keys) {
    if (key === "revision" || key === "updatedAt") continue;
    if (!deepEqual(fieldValue(current, key), fieldValue(expected, key))) {
      mismatched.push(key);
    }
  }
  return mismatched.sort();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasValue(record: Record<string, unknown>, key: string): boolean {
  return (
    Object.prototype.hasOwnProperty.call(record, key) &&
    record[key] !== undefined
  );
}

function fieldValue(record: Record<string, unknown>, key: string): unknown {
  return hasValue(record, key) ? record[key] : undefined;
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  if (a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  if (typeof a === "object" && typeof b === "object") {
    const aRecord = a as Record<string, unknown>;
    const bRecord = b as Record<string, unknown>;
    const keys = new Set([...Object.keys(aRecord), ...Object.keys(bRecord)]);
    for (const key of keys) {
      if (
        !deepEqual(
          fieldValue(aRecord, key),
          fieldValue(bRecord, key),
        )
      ) {
        return false;
      }
    }
    return true;
  }
  return false;
}
