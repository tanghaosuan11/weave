import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardId, BoardSnapshot } from "@thinking/core";

const { getBoardSnapshot } = vi.hoisted(() => ({
  getBoardSnapshot: vi.fn(),
}));

vi.mock("../../../infrastructure/http/api", () => ({
  api: { getBoardSnapshot },
}));

import {
  ensureBoardSnapshot,
  refreshBoardSnapshot,
  resetBoardSnapshotCacheForTests,
  useBoardSnapshotStore,
} from "./board-snapshot-store";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const boardId = "board-1" as BoardId;
const snapshot = { board: { id: boardId } } as BoardSnapshot;
const snapshot2 = { board: { id: boardId, title: "new" } } as BoardSnapshot;

function currentSnapshot(id: BoardId = boardId) {
  return useBoardSnapshotStore.getState().entries[id]?.snapshot;
}

beforeEach(() => {
  getBoardSnapshot.mockReset();
  resetBoardSnapshotCacheForTests();
});

describe("shared board snapshot store", () => {
  it("shares one request across concurrent consumers and reuses the loaded snapshot", async () => {
    const pending = deferred<BoardSnapshot>();
    getBoardSnapshot.mockReturnValue(pending.promise);

    const first = ensureBoardSnapshot(boardId, 4);
    const second = ensureBoardSnapshot(boardId, 4);
    expect(getBoardSnapshot).toHaveBeenCalledTimes(1);
    expect(getBoardSnapshot).toHaveBeenCalledWith(boardId);

    pending.resolve(snapshot);
    await Promise.all([first, second]);
    expect(currentSnapshot()).toBe(snapshot);

    // A later consumer, e.g. a newly opened dialog, reuses the loaded version.
    await ensureBoardSnapshot(boardId, 4);
    expect(getBoardSnapshot).toHaveBeenCalledTimes(1);
  });

  it("ignores an older response that resolves after a newer data version", async () => {
    const older = deferred<BoardSnapshot>();
    const newer = deferred<BoardSnapshot>();
    getBoardSnapshot
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);

    const first = ensureBoardSnapshot(boardId, 1);
    const second = ensureBoardSnapshot(boardId, 2);
    expect(getBoardSnapshot).toHaveBeenCalledTimes(2);

    newer.resolve(snapshot2);
    await second;
    expect(currentSnapshot()).toBe(snapshot2);

    older.resolve(snapshot);
    await first;
    expect(currentSnapshot()).toBe(snapshot2);
  });

  it("does not share across boards", () => {
    getBoardSnapshot.mockResolvedValue(snapshot);
    void ensureBoardSnapshot(boardId, 1);
    void ensureBoardSnapshot("board-2" as BoardId, 1);
    expect(getBoardSnapshot).toHaveBeenCalledTimes(2);
  });

  it("exposes an error as null without latching the version, so a retry works", async () => {
    getBoardSnapshot.mockRejectedValueOnce(new Error("network"));
    await ensureBoardSnapshot(boardId, 1);
    expect(currentSnapshot()).toBeNull();
    expect(useBoardSnapshotStore.getState().entries[boardId]?.loadedVersion).toBe(
      -1,
    );

    getBoardSnapshot.mockResolvedValueOnce(snapshot);
    await ensureBoardSnapshot(boardId, 1);
    expect(currentSnapshot()).toBe(snapshot);
    expect(getBoardSnapshot).toHaveBeenCalledTimes(2);
  });

  it("applies explicit refreshes and optimistic updates to the shared entry", async () => {
    getBoardSnapshot.mockResolvedValueOnce(snapshot);
    await ensureBoardSnapshot(boardId, 1);
    expect(currentSnapshot()).toBe(snapshot);

    getBoardSnapshot.mockResolvedValueOnce(snapshot2);
    await refreshBoardSnapshot(boardId);
    expect(currentSnapshot()).toBe(snapshot2);

    const patched = { ...snapshot2, viewState: null } as BoardSnapshot;
    useBoardSnapshotStore.getState().setSnapshot(boardId, patched);
    expect(currentSnapshot()).toBe(patched);
    expect(useBoardSnapshotStore.getState().entries[boardId]?.loadedVersion).toBe(
      1,
    );
  });

  it("does not let a slow refresh overwrite a newer data-version load", async () => {
    getBoardSnapshot.mockResolvedValueOnce(snapshot);
    await ensureBoardSnapshot(boardId, 1);

    const freshRefresh = deferred<BoardSnapshot>();
    const newerLoad = deferred<BoardSnapshot>();
    getBoardSnapshot
      .mockReturnValueOnce(freshRefresh.promise)
      .mockReturnValueOnce(newerLoad.promise);
    const refresh = refreshBoardSnapshot(boardId);
    const load = ensureBoardSnapshot(boardId, 2);

    newerLoad.resolve(snapshot2);
    await load;
    freshRefresh.resolve({ ...snapshot, viewState: null } as BoardSnapshot);
    await refresh;
    expect(currentSnapshot()).toBe(snapshot2);
  });
});
