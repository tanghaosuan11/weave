import { RELATION_TYPES, type RelationType } from "@thinking/core";
import type { RelationViewMode } from "./relation-visibility";

export interface PersistedRelationView {
  mode: RelationViewMode;
  focusPlacementId: string | null;
  focusDepth: 1 | 2;
  enabledRelationTypes: RelationType[];
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

interface PersistedGlobalView {
  mode: RelationViewMode;
  focusDepth: 1 | 2;
  enabledRelationTypes: RelationType[];
}

interface PersistedStore {
  boards: Record<string, PersistedRelationView>;
  global?: PersistedGlobalView;
}

const STORAGE_KEY = "weave.canvas.relation-view.v1";

function safeStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isMode(value: unknown): value is RelationViewMode {
  return value === "overview" || value === "focus" || value === "network";
}

function parseEntry(value: unknown): PersistedRelationView | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (!isMode(record.mode)) return null;
  const focusPlacementId =
    record.focusPlacementId === null
      ? null
      : typeof record.focusPlacementId === "string"
        ? record.focusPlacementId
        : undefined;
  if (focusPlacementId === undefined) return null;
  const focusDepth = record.focusDepth === 2 ? 2 : 1;
  const rawTypes = record.enabledRelationTypes;
  const enabledRelationTypes = Array.isArray(rawTypes)
    ? RELATION_TYPES.filter((type) => rawTypes.includes(type))
    : [...RELATION_TYPES];
  return {
    mode: record.mode,
    focusPlacementId,
    focusDepth,
    enabledRelationTypes,
  };
}

function readStore(storage: StorageLike | null): PersistedStore {
  if (!storage) return { boards: {} };
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return { boards: {} };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { boards: {} };
    }
    const record = parsed as Record<string, unknown>;
    // Accept the initial flat board map as well as the current envelope.
    if (
      record.boards &&
      typeof record.boards === "object" &&
      !Array.isArray(record.boards)
    ) {
      return {
        boards: record.boards as Record<string, PersistedRelationView>,
        ...(record.global &&
        typeof record.global === "object" &&
        !Array.isArray(record.global)
          ? { global: record.global as PersistedGlobalView }
          : {}),
      };
    }
    return { boards: record as Record<string, PersistedRelationView> };
  } catch {
    return { boards: {} };
  }
}

function normalizeTypes(types: readonly unknown[]): RelationType[] {
  return RELATION_TYPES.filter((type) => types.includes(type));
}

function parseGlobal(value: unknown): PersistedGlobalView | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (!isMode(record.mode)) return null;
  const rawTypes = record.enabledRelationTypes;
  return {
    mode: record.mode,
    focusDepth: record.focusDepth === 2 ? 2 : 1,
    enabledRelationTypes: Array.isArray(rawTypes)
      ? normalizeTypes(rawTypes)
      : [...RELATION_TYPES],
  };
}

export function loadRelationViewPreference(
  boardId: string,
  storage: StorageLike | null = safeStorage(),
): PersistedRelationView | null {
  const store = readStore(storage);
  const boardPreference = parseEntry(store.boards[boardId]);
  if (boardPreference) return boardPreference;
  const globalPreference = parseGlobal(store.global);
  if (!globalPreference) return null;
  return { ...globalPreference, focusPlacementId: null };
}

export function saveRelationViewPreference(
  boardId: string,
  preference: PersistedRelationView,
  storage: StorageLike | null = safeStorage(),
): void {
  if (!storage) return;
  const store = readStore(storage);
  const enabledRelationTypes = normalizeTypes(
    preference.enabledRelationTypes,
  );
  store.boards[boardId] = {
    ...preference,
    enabledRelationTypes,
  };
  store.global = {
    mode: preference.mode,
    focusDepth: preference.focusDepth,
    enabledRelationTypes,
  };
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // View preferences are best-effort; private mode / quota must not break canvas.
  }
}
