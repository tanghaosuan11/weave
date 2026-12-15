import { describe, expect, it } from "vitest";
import {
  loadRelationViewPreference,
  saveRelationViewPreference,
} from "./relation-view-persistence";

class MemoryStorage {
  values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

describe("relation view persistence", () => {
  it("stores preferences per board", () => {
    const storage = new MemoryStorage();
    saveRelationViewPreference(
      "board-a",
      {
        mode: "network",
        focusPlacementId: null,
        focusDepth: 1,
        enabledRelationTypes: ["supports", "contradicts", "related_to"],
      },
      storage,
    );
    saveRelationViewPreference(
      "board-b",
      {
        mode: "focus",
        focusPlacementId: "p2",
        focusDepth: 2,
        enabledRelationTypes: ["supports"],
        branchLayout: {
          boardId: "board-b",
          rootPlacementId: "p2",
          positions: {
            p2: { x: 10, y: 20 },
            p3: { x: 200, y: 20 },
          },
          branches: { p3: "support" },
          bounds: { x: 10, y: 20, width: 300, height: 100 },
        },
        collapsedBranchCategories: ["support"],
        focusedSectionId: "sec-b",
      },
      storage,
    );

    expect(
      loadRelationViewPreference("board-a", storage),
    ).toMatchObject({
      mode: "network",
      enabledRelationTypes: ["supports", "contradicts", "related_to"],
    });
    expect(
      loadRelationViewPreference("board-b", storage),
    ).toMatchObject({
      mode: "focus",
      focusPlacementId: "p2",
      focusDepth: 2,
      branchLayout: {
        rootPlacementId: "p2",
        branches: { p3: "support" },
      },
      collapsedBranchCategories: ["support"],
      focusedSectionId: "sec-b",
    });
  });

  it("ignores malformed focused section metadata but keeps the view mode", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      "weave.canvas.relation-view.v1",
      JSON.stringify({
        boards: {
          "board-a": {
            mode: "overview",
            focusPlacementId: null,
            focusDepth: 1,
            enabledRelationTypes: ["supports"],
            focusedSectionId: 42,
          },
        },
      }),
    );
    expect(loadRelationViewPreference("board-a", storage)).toEqual({
      mode: "overview",
      focusPlacementId: null,
      focusDepth: 1,
      enabledRelationTypes: ["supports"],
    });
  });

  it("drops malformed applied branch metadata but keeps the view mode", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      "weave.canvas.relation-view.v1",
      JSON.stringify({
        boards: {
          "board-a": {
            mode: "focus",
            focusPlacementId: "p1",
            focusDepth: 1,
            enabledRelationTypes: ["supports"],
            branchLayout: {
              boardId: "board-a",
              rootPlacementId: "p1",
              positions: { p1: { x: "bad", y: 0 } },
              branches: { p1: "unknown" },
              bounds: { x: 0, y: 0, width: 10, height: 10 },
            },
            collapsedBranchCategories: ["not-a-branch"],
          },
        },
      }),
    );
    expect(loadRelationViewPreference("board-a", storage)).toEqual({
      mode: "focus",
      focusPlacementId: "p1",
      focusDepth: 1,
      enabledRelationTypes: ["supports"],
    });
  });

  it("falls back to the last global mode for a board without its own entry", () => {
    const storage = new MemoryStorage();
    saveRelationViewPreference(
      "board-a",
      {
        mode: "network",
        focusPlacementId: "p1",
        focusDepth: 2,
        enabledRelationTypes: ["supports", "depends_on"],
      },
      storage,
    );
    expect(
      loadRelationViewPreference("board-b", storage),
    ).toEqual({
      mode: "network",
      focusPlacementId: null,
      focusDepth: 2,
      enabledRelationTypes: ["supports", "depends_on"],
    });
  });

  it("falls back to null for malformed or missing entries", () => {
    const storage = new MemoryStorage();
    storage.setItem("weave.canvas.relation-view.v1", "{invalid json");
    expect(loadRelationViewPreference("board-a", storage)).toBeNull();

    storage.setItem(
      "weave.canvas.relation-view.v1",
      JSON.stringify({ boards: { "board-a": { mode: "unknown" } } }),
    );
    expect(loadRelationViewPreference("board-a", storage)).toBeNull();
    expect(loadRelationViewPreference("missing", storage)).toBeNull();
  });

  it("normalizes relation type order and unknown types", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      "weave.canvas.relation-view.v1",
      JSON.stringify({
        boards: {
          "board-a": {
            mode: "network",
            focusPlacementId: null,
            focusDepth: 3,
            enabledRelationTypes: [
              "related_to",
              "unknown",
              "supports",
              "related_to",
            ],
          },
        },
      }),
    );
    expect(
      loadRelationViewPreference("board-a", storage),
    ).toEqual({
      mode: "network",
      focusPlacementId: null,
      focusDepth: 1,
      enabledRelationTypes: ["supports", "related_to"],
    });
  });

  it("still reads the initial flat board-map format", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      "weave.canvas.relation-view.v1",
      JSON.stringify({
        "board-a": {
          mode: "focus",
          focusPlacementId: "p1",
          focusDepth: 1,
          enabledRelationTypes: ["supports"],
        },
      }),
    );
    expect(loadRelationViewPreference("board-a", storage)).toEqual({
      mode: "focus",
      focusPlacementId: "p1",
      focusDepth: 1,
      enabledRelationTypes: ["supports"],
    });
  });

  it("does not throw when storage is unavailable or quota-limited", () => {
    expect(loadRelationViewPreference("board-a", null)).toBeNull();
    expect(() =>
      saveRelationViewPreference(
        "board-a",
        {
          mode: "overview",
          focusPlacementId: null,
          focusDepth: 1,
          enabledRelationTypes: [],
        },
        {
          getItem: () => null,
          setItem: () => {
            throw new Error("quota");
          },
        },
      ),
    ).not.toThrow();
  });
});
