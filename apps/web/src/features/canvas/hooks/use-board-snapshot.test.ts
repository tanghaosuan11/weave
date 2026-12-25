import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardId, BoardSnapshot } from "@thinking/core";

const { getBoardSnapshot } = vi.hoisted(() => ({
  getBoardSnapshot: vi.fn(),
}));

vi.mock("../../../infrastructure/http/api", () => ({
  api: { getBoardSnapshot },
}));

import { fetchBoardSnapshot } from "./use-board-snapshot";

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

beforeEach(() => {
  getBoardSnapshot.mockReset();
});

describe("fetchBoardSnapshot", () => {
  it("shares one request across concurrent consumers of the same board/data version", async () => {
    const pending = deferred<BoardSnapshot>();
    getBoardSnapshot.mockReturnValue(pending.promise);

    const first = fetchBoardSnapshot(boardId, 4);
    const second = fetchBoardSnapshot(boardId, 4);
    expect(second).toBe(first);
    expect(getBoardSnapshot).toHaveBeenCalledTimes(1);
    expect(getBoardSnapshot).toHaveBeenCalledWith(boardId);

    pending.resolve(snapshot);
    await expect(first).resolves.toBe(snapshot);

    // A later consumer (e.g. a newly opened dialog) gets a fresh read.
    getBoardSnapshot.mockResolvedValue(snapshot);
    await expect(fetchBoardSnapshot(boardId, 4)).resolves.toBe(snapshot);
    expect(getBoardSnapshot).toHaveBeenCalledTimes(2);
  });

  it("does not share across data versions or boards", () => {
    getBoardSnapshot.mockResolvedValue(snapshot);
    void fetchBoardSnapshot(boardId, 1);
    void fetchBoardSnapshot(boardId, 2);
    void fetchBoardSnapshot("board-2" as BoardId, 1);
    expect(getBoardSnapshot).toHaveBeenCalledTimes(3);
  });

  it("clears the in-flight entry after a rejection so later reads can retry", async () => {
    const pending = deferred<BoardSnapshot>();
    getBoardSnapshot.mockReturnValueOnce(pending.promise);
    const first = fetchBoardSnapshot(boardId, 1);
    pending.reject(new Error("network"));
    await expect(first).rejects.toThrow("network");

    getBoardSnapshot.mockResolvedValueOnce(snapshot);
    await expect(fetchBoardSnapshot(boardId, 1)).resolves.toBe(snapshot);
    expect(getBoardSnapshot).toHaveBeenCalledTimes(2);
  });
});
