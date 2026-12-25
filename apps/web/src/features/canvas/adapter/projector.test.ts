import { describe, expect, it } from "vitest";
import type {
  BoardSnapshot,
  KnowledgeObject,
  Relation,
  RelationType,
} from "@thinking/core";
import { projectBoard } from "./projector";
import {
  rememberCardHeight,
  resetCardSizeCacheForTests,
} from "./card-size-cache";

const BASE = {
  workspaceId: "ws-1",
  createdAt: 1,
  updatedAt: 1,
  revision: "rev-1",
};

function object(
  id: string,
  type: "note" | "evidence" = "note",
): KnowledgeObject {
  const base = {
    ...BASE,
    id,
    title: `Object ${id}`,
    body: { format: "markdown" as const, text: `Body ${id}` },
    tags: [],
    origin: { type: "user" as const },
  };
  if (type === "evidence") {
    return {
      ...base,
      type: "evidence",
      details: { kind: "evidence", evidence: { sourceKind: "other" } },
    };
  }
  return {
    ...base,
    type: "note",
    details: { kind: "none" },
  };
}

function placement(
  id: string,
  objectId: string,
  overrides: Partial<BoardSnapshot["placements"][number]["placement"]> = {},
) {
  return {
    ...BASE,
    id,
    boardId: "board-1",
    objectId,
    x: 0,
    y: 0,
    width: 280,
    height: 180,
    heightMode: "auto" as const,
    sectionId: null,
    collapsed: false,
    zIndex: 1,
    ...overrides,
  };
}

function section(
  id: string,
  overrides: Partial<BoardSnapshot["sections"][number]> = {},
) {
  return {
    ...BASE,
    id,
    boardId: "board-1",
    title: `Section ${id}`,
    x: 0,
    y: 0,
    width: 600,
    height: 400,
    collapsed: false,
    color: null,
    ...overrides,
  };
}

function relation(
  id: string,
  sourceObjectId: string,
  targetObjectId: string,
  type: RelationType,
): Relation {
  return {
    ...BASE,
    id,
    sourceObjectId,
    targetObjectId,
    type,
    reviewStatus: "unreviewed",
    origin: { type: "user" },
  };
}

function boardSnapshot(
  overrides: Partial<BoardSnapshot> = {},
): BoardSnapshot {
  return {
    board: { ...BASE, id: "board-1", title: "Board" },
    viewState: null,
    sections: [],
    placements: [],
    relations: [],
    ...overrides,
  };
}

function knowledgeNodes(snapshot: BoardSnapshot) {
  return projectBoard(snapshot).nodes.filter((node) => node.type === "knowledge");
}

describe("projectBoard", () => {
  it("computes relation stats for both endpoints in a single pass", () => {
    const snapshot = boardSnapshot({
      placements: [
        {
          placement: placement("p-a", "a"),
          object: object("a"),
        },
        {
          placement: placement("p-b", "b"),
          object: object("b"),
        },
        {
          placement: placement("p-c", "c"),
          object: object("c"),
        },
      ],
      relations: [
        relation("r1", "a", "b", "supports"),
        relation("r2", "a", "b", "contradicts"),
        relation("r3", "b", "c", "related_to"),
        // A self relation counts once for the object, matching the old scan.
        relation("r4", "a", "a", "causes"),
        // Relations to unplaced objects do not create cards/edges.
        relation("r5", "a", "missing", "supports"),
      ],
    });

    const byId = new Map(
      knowledgeNodes(snapshot).map((node) => [node.id, node.data]),
    );
    expect(byId.get("p-a")?.relationStats).toEqual({
      supporting: 2,
      contradicting: 1,
      related: 1,
    });
    expect(byId.get("p-b")?.relationStats).toEqual({
      supporting: 1,
      contradicting: 1,
      related: 1,
    });
    expect(byId.get("p-c")?.relationStats).toEqual({
      supporting: 0,
      contradicting: 0,
      related: 1,
    });
    expect(projectBoard(snapshot).edges.map((edge) => edge.id)).toEqual([
      "relation:r1",
      "relation:r2",
      "relation:r3",
      "relation:r4",
    ]);
  });

  it("skips collapsed-section cards and any edge touching a collapsed section", () => {
    const snapshot = boardSnapshot({
      sections: [
        section("s1"),
        section("s2", { collapsed: true }),
      ],
      placements: [
        {
          placement: placement("p-a", "a", { sectionId: "s1" }),
          object: object("a"),
        },
        {
          placement: placement("p-b", "b", { sectionId: "s2" }),
          object: object("b"),
        },
        {
          placement: placement("p-c", "c"),
          object: object("c"),
        },
      ],
      relations: [
        relation("r-visible", "a", "c", "supports"),
        relation("r-hidden", "a", "b", "supports"),
        relation("r-far", "b", "c", "supports"),
      ],
    });

    const projection = projectBoard(snapshot);
    expect(
      projection.nodes
        .filter((node) => node.type === "knowledge")
        .map((node) => node.id),
    ).toEqual(["p-a", "p-c"]);
    expect(projection.edges.map((edge) => edge.id)).toEqual([
      "relation:r-visible",
    ]);

    // Visible cards keep counts for relations whose other endpoint is hidden.
    const cardA = projection.nodes.find((node) => node.id === "p-a");
    expect(cardA?.data).toMatchObject({
      relationStats: { supporting: 2, contradicting: 0, related: 0 },
    });
  });

  it("supplies initial dimensions and handle bounds for first-frame culling", () => {
    const snapshot = boardSnapshot({
      sections: [section("s1", { width: 640, height: 360 })],
      placements: [
        {
          placement: placement("p-auto", "auto"),
          object: object("auto"),
        },
        {
          placement: placement("p-fixed", "fixed", {
            heightMode: "fixed",
            height: 260,
          }),
          object: object("fixed"),
        },
      ],
    });
    const projection = projectBoard(snapshot);
    const autoNode = projection.nodes.find((node) => node.id === "p-auto");
    const fixedNode = projection.nodes.find((node) => node.id === "p-fixed");
    const sectionNode = projection.nodes.find(
      (node) => node.id === "section:s1",
    );

    expect(autoNode?.initialWidth).toBe(280);
    expect(autoNode?.initialHeight).toBe(180);
    expect(autoNode?.style?.height).toBeUndefined();
    expect(autoNode?.handles?.map((handle) => handle.id)).toEqual([
      "s-right",
      "t-right",
      "s-left",
      "t-left",
    ]);
    expect(
      autoNode?.handles?.every(
        (handle) =>
          typeof handle.x === "number" &&
          typeof handle.y === "number" &&
          handle.position !== undefined,
      ),
    ).toBe(true);
    expect(fixedNode?.initialHeight).toBe(260);
    expect(fixedNode?.style?.height).toBe(260);
    expect(sectionNode?.initialWidth).toBe(640);
    expect(sectionNode?.initialHeight).toBe(360);
    expect(sectionNode?.handles).toEqual([]);
  });

  it("uses cached measured heights for culled auto cards before first render", () => {
    resetCardSizeCacheForTests();
    rememberCardHeight("auto", "rev-1", 280, 246);
    const snapshot = boardSnapshot({
      placements: [
        {
          placement: placement("p-auto", "auto"),
          object: object("auto"),
        },
      ],
    });
    const autoNode = projectBoard(snapshot).nodes.find(
      (node) => node.id === "p-auto",
    );
    expect(autoNode?.initialHeight).toBe(246);
    expect(autoNode?.style?.height).toBeUndefined();
    resetCardSizeCacheForTests();
  });

  it("skips relations whose endpoint placement is filtered out (e.g. hidden evidence)", () => {
    const snapshot = boardSnapshot({
      placements: [
        {
          placement: placement("p-note", "note-1"),
          object: object("note-1"),
        },
        {
          placement: placement("p-evidence", "evidence-1"),
          object: object("evidence-1", "evidence"),
        },
      ],
      relations: [
        relation("r1", "note-1", "evidence-1", "supports"),
      ],
    });
    const filtered = boardSnapshot({
      ...snapshot,
      // Mirrors the canvas evidence-layer filter: placements narrowed while
      // relations stay whole so visible cards keep their evidence counts.
      placements: snapshot.placements.filter(
        (item) => item.object.type !== "evidence",
      ),
    });

    expect(projectBoard(filtered).edges).toEqual([]);
    expect(knowledgeNodes(filtered)[0]?.data).toMatchObject({
      relationStats: { supporting: 1, contradicting: 0, related: 0 },
    });
  });
});
