import {
  RELATION_TYPES,
  type Rect,
  type RelationType,
} from "@thinking/core";
import type { BranchCategory } from "../layout/rooted-branch-layout";
import type { RelationViewMode } from "./relation-visibility";

export interface PersistedBranchLayout {
  boardId: string;
  rootPlacementId: string;
  positions: Record<string, { x: number; y: number }>;
  branches: Record<string, BranchCategory>;
  bounds: Rect;
}

export interface PersistedRelationView {
  mode: RelationViewMode;
  focusPlacementId: string | null;
  focusDepth: 1 | 2;
  enabledRelationTypes: RelationType[];
  /** Present after a rooted branch layout was explicitly applied. */
  branchLayout?: PersistedBranchLayout | null;
  collapsedBranchCategories?: BranchCategory[];
  /** Transient section relation focus restored only if the section exists. */
  focusedSectionId?: string | null;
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

const BRANCH_CATEGORIES: BranchCategory[] = [
  "support",
  "supported",
  "challenge",
  "challenged",
  "cause",
  "effect",
  "dependency",
  "dependent",
  "related",
];

function isBranchCategory(value: unknown): value is BranchCategory {
  return (
    typeof value === "string" &&
    (BRANCH_CATEGORIES as string[]).includes(value)
  );
}

function isPoint(value: unknown): value is { x: number; y: number } {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Number.isFinite((value as { x?: unknown }).x) &&
    Number.isFinite((value as { y?: unknown }).y)
  );
}

function parseBranchLayout(
  value: unknown,
): PersistedBranchLayout | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (
    typeof record.boardId !== "string" ||
    typeof record.rootPlacementId !== "string"
  ) {
    return null;
  }
  if (
    !record.positions ||
    typeof record.positions !== "object" ||
    Array.isArray(record.positions) ||
    !record.branches ||
    typeof record.branches !== "object" ||
    Array.isArray(record.branches) ||
    !record.bounds ||
    typeof record.bounds !== "object" ||
    Array.isArray(record.bounds)
  ) {
    return null;
  }
  const bounds = record.bounds as Record<string, unknown>;
  if (
    !Number.isFinite(bounds.x) ||
    !Number.isFinite(bounds.y) ||
    !Number.isFinite(bounds.width) ||
    !Number.isFinite(bounds.height)
  ) {
    return null;
  }
  const positions: Record<string, { x: number; y: number }> = {};
  for (const [id, point] of Object.entries(
    record.positions as Record<string, unknown>,
  )) {
    if (!isPoint(point)) return null;
    positions[id] = { x: point.x, y: point.y };
  }
  const branches: Record<string, BranchCategory> = {};
  for (const [id, category] of Object.entries(
    record.branches as Record<string, unknown>,
  )) {
    if (!isBranchCategory(category)) return null;
    branches[id] = category;
  }
  return {
    boardId: record.boardId,
    rootPlacementId: record.rootPlacementId,
    positions,
    branches,
    bounds: {
      x: bounds.x as number,
      y: bounds.y as number,
      width: bounds.width as number,
      height: bounds.height as number,
    },
  };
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
  const branchLayout = parseBranchLayout(record.branchLayout);
  const rawCollapsed = record.collapsedBranchCategories;
  const collapsedBranchCategories = Array.isArray(rawCollapsed)
    ? BRANCH_CATEGORIES.filter((category) => rawCollapsed.includes(category))
    : [];
  const focusedSectionId =
    typeof record.focusedSectionId === "string" &&
    record.focusedSectionId.length > 0
      ? record.focusedSectionId
      : undefined;
  return {
    mode: record.mode,
    focusPlacementId,
    focusDepth,
    enabledRelationTypes,
    ...(branchLayout ? { branchLayout } : {}),
    ...(collapsedBranchCategories.length > 0
      ? { collapsedBranchCategories }
      : {}),
    ...(focusedSectionId ? { focusedSectionId } : {}),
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
  const normalized: PersistedRelationView = {
    ...preference,
    enabledRelationTypes,
  };
  const branchLayout = parseBranchLayout(preference.branchLayout);
  delete normalized.branchLayout;
  if (branchLayout) normalized.branchLayout = branchLayout;
  const collapsed = Array.isArray(preference.collapsedBranchCategories)
    ? BRANCH_CATEGORIES.filter((category) =>
        preference.collapsedBranchCategories!.includes(category),
      )
    : [];
  delete normalized.collapsedBranchCategories;
  if (collapsed.length > 0) {
    normalized.collapsedBranchCategories = collapsed;
  }
  delete normalized.focusedSectionId;
  if (
    typeof preference.focusedSectionId === "string" &&
    preference.focusedSectionId.length > 0
  ) {
    normalized.focusedSectionId = preference.focusedSectionId;
  }
  store.boards[boardId] = normalized;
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
