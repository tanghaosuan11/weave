import { create } from "zustand";
import type { SetStateAction } from "react";
import type { BoardId, BoardSnapshot } from "@thinking/core";
import { api } from "../../../infrastructure/http/api";
import { useCanvasUI } from "../../../state/canvas-ui";

interface BoardSnapshotEntry {
  snapshot: BoardSnapshot | null | undefined;
  /** Highest dataVersion whose snapshot is in this entry. */
  loadedVersion: number;
}

interface BoardSnapshotStore {
  entries: Record<string, BoardSnapshotEntry>;
  /** Optimistic/local snapshot patch shared by every consumer of the board. */
  setSnapshot(
    boardId: BoardId,
    update: SetStateAction<BoardSnapshot | null | undefined>,
  ): void;
  applyLoaded(
    boardId: BoardId,
    snapshot: BoardSnapshot,
    version: number,
  ): void;
  applyError(boardId: BoardId): void;
}

/**
 * Shared board read model. Multiple panels/chrome read the same snapshot and
 * optimistic position updates without holding divergent copies.
 */
export const useBoardSnapshotStore = create<BoardSnapshotStore>((set) => ({
  entries: {},
  setSnapshot: (boardId, update) =>
    set((state) => {
      const entry = state.entries[boardId];
      const current = entry ? entry.snapshot : undefined;
      const next =
        typeof update === "function" ? update(current) : update;
      if (next === current) return state;
      return {
        entries: {
          ...state.entries,
          [boardId]: {
            snapshot: next,
            loadedVersion: entry?.loadedVersion ?? -1,
          },
        },
      };
    }),
  applyLoaded: (boardId, snapshot, version) =>
    set((state) => {
      const entry = state.entries[boardId];
      if (entry && version < entry.loadedVersion) return state;
      return {
        entries: {
          ...state.entries,
          [boardId]: {
            snapshot,
            loadedVersion: Math.max(version, entry?.loadedVersion ?? -1),
          },
        },
      };
    }),
  applyError: (boardId) =>
    set((state) => {
      const entry = state.entries[boardId];
      if (entry && entry.snapshot !== undefined) return state;
      return {
        entries: {
          ...state.entries,
          [boardId]: {
            snapshot: null,
            // Leave the version unloaded so a later mount/retry can refetch.
            loadedVersion: entry?.loadedVersion ?? -1,
          },
        },
      };
    }),
}));

const inFlightSnapshots = new Map<string, Promise<BoardSnapshot>>();
const latestTokenByBoard = new Map<string, number>();
let nextToken = 1;

/**
 * Fetch a snapshot unless the shared store already holds this dataVersion.
 * A newer request (newer dataVersion or an explicit refresh) invalidates older
 * in-flight responses so stale data can never overwrite the current snapshot.
 */
export function ensureBoardSnapshot(
  boardId: BoardId,
  dataVersion: number,
): Promise<void> {
  const entry = useBoardSnapshotStore.getState().entries[boardId];
  if (
    entry &&
    entry.loadedVersion >= dataVersion &&
    entry.snapshot !== undefined
  ) {
    return Promise.resolve();
  }

  const key = `${boardId}:${dataVersion}`;
  const existing = inFlightSnapshots.get(key);
  if (existing) return existing.then(() => undefined, () => undefined);

  const token = nextToken;
  nextToken += 1;
  latestTokenByBoard.set(boardId, token);

  let tracked!: Promise<BoardSnapshot>;
  tracked = api
    .getBoardSnapshot(boardId)
    .then((data) => {
      if (latestTokenByBoard.get(boardId) === token) {
        useBoardSnapshotStore
          .getState()
          .applyLoaded(boardId, data, dataVersion);
      }
      return data;
    })
    .catch((error: unknown) => {
      if (latestTokenByBoard.get(boardId) === token) {
        useBoardSnapshotStore.getState().applyError(boardId);
      }
      throw error;
    })
    .finally(() => {
      if (inFlightSnapshots.get(key) === tracked) {
        inFlightSnapshots.delete(key);
      }
    });
  inFlightSnapshots.set(key, tracked);
  return tracked.then(() => undefined, () => undefined);
}

/** Force a server read (e.g. after a revision conflict) into the shared store. */
export async function refreshBoardSnapshot(boardId: BoardId): Promise<void> {
  const token = nextToken;
  nextToken += 1;
  latestTokenByBoard.set(boardId, token);
  const version = Math.max(
    useCanvasUI.getState().dataVersion,
    useBoardSnapshotStore.getState().entries[boardId]?.loadedVersion ?? 0,
  );
  const data = await api.getBoardSnapshot(boardId);
  if (latestTokenByBoard.get(boardId) === token) {
    useBoardSnapshotStore.getState().applyLoaded(boardId, data, version);
  }
}

export function resetBoardSnapshotCacheForTests(): void {
  inFlightSnapshots.clear();
  latestTokenByBoard.clear();
  nextToken = 1;
  useBoardSnapshotStore.setState({ entries: {} });
}
