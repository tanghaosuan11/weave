import { describe, expect, it } from "vitest";
import {
  loadActiveBoardPreference,
  resolveActiveBoardId,
  saveActiveBoardPreference,
} from "./active-board-preference";

class MemoryStorage {
  values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

describe("active board preference", () => {
  it("round-trips the last board for the same workspace", () => {
    const storage = new MemoryStorage();
    saveActiveBoardPreference(
      { workspaceId: "w1", boardId: "b2" },
      storage,
    );
    expect(loadActiveBoardPreference(storage)).toEqual({
      workspaceId: "w1",
      boardId: "b2",
    });
  });

  it("ignores malformed or unreadable preferences", () => {
    const storage = new MemoryStorage();
    expect(loadActiveBoardPreference(storage)).toBeNull();
    storage.setItem("weave.active-board.v1", "{invalid");
    expect(loadActiveBoardPreference(storage)).toBeNull();
    storage.setItem(
      "weave.active-board.v1",
      JSON.stringify({ workspaceId: 1, boardId: null }),
    );
    expect(loadActiveBoardPreference(storage)).toBeNull();
    expect(loadActiveBoardPreference(null)).toBeNull();
  });

  it("falls back when the workspace, board id or board list does not match", () => {
    const boards = [{ id: "b1" }, { id: "b2" }];
    expect(
      resolveActiveBoardId({
        preference: { workspaceId: "w1", boardId: "b2" },
        workspaceId: "w1",
        boards,
        fallbackBoardId: "b1",
      }),
    ).toBe("b2");
    expect(
      resolveActiveBoardId({
        preference: { workspaceId: "other", boardId: "b2" },
        workspaceId: "w1",
        boards,
        fallbackBoardId: "b1",
      }),
    ).toBe("b1");
    expect(
      resolveActiveBoardId({
        preference: { workspaceId: "w1", boardId: "deleted" },
        workspaceId: "w1",
        boards,
        fallbackBoardId: "b1",
      }),
    ).toBe("b1");
    expect(
      resolveActiveBoardId({
        preference: null,
        workspaceId: "w1",
        boards,
        fallbackBoardId: "b1",
      }),
    ).toBe("b1");
  });
});
