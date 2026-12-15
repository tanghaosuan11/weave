export interface ActiveBoardPreference {
  workspaceId: string;
  boardId: string;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

const STORAGE_KEY = "weave.active-board.v1";

function safeStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadActiveBoardPreference(
  storage: StorageLike | null = safeStorage(),
): ActiveBoardPreference | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    return typeof record.workspaceId === "string" &&
      typeof record.boardId === "string"
      ? { workspaceId: record.workspaceId, boardId: record.boardId }
      : null;
  } catch {
    return null;
  }
}

export function saveActiveBoardPreference(
  preference: ActiveBoardPreference,
  storage: StorageLike | null = safeStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(preference));
  } catch {
    // Best-effort preference; private mode / quota must not break boot.
  }
}

export function resolveActiveBoardId(input: {
  preference: ActiveBoardPreference | null;
  workspaceId: string;
  boards: Array<{ id: string }>;
  fallbackBoardId: string;
}): string {
  const { preference, workspaceId, boards, fallbackBoardId } = input;
  if (!preference || preference.workspaceId !== workspaceId) {
    return fallbackBoardId;
  }
  return boards.some((board) => board.id === preference.boardId)
    ? preference.boardId
    : fallbackBoardId;
}
