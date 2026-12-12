import { describe, expect, it } from "vitest";
import type { BoardSnapshot } from "@thinking/core";
import type { Node } from "@xyflow/react";
import { resolveKnowledgeDropPosition } from "./resolve-drop-position";

function placement(
  id: string,
  x: number,
  y: number,
  width = 200,
  height = 120,
) {
  return {
    placement: {
      id,
      boardId: "b1",
      objectId: `o-${id}`,
      sectionId: null,
      x,
      y,
      width,
      height,
      zIndex: 1,
      collapsed: false,
      revision: "1",
      createdAt: 0,
      updatedAt: 0,
    },
    object: {
      id: `o-${id}`,
      workspaceId: "w1",
      type: "note" as const,
      title: id,
      body: { format: "markdown" as const, text: "" },
      tags: [] as string[],
      details: { kind: "none" as const },
      revision: "1",
      createdAt: 0,
      updatedAt: 0,
    },
  };
}

function knowledgeNode(
  id: string,
  x: number,
  y: number,
  width = 200,
  height = 120,
): Node {
  return {
    id,
    type: "knowledge",
    position: { x, y },
    data: {},
    measured: { width, height },
  };
}

describe("resolveKnowledgeDropPosition", () => {
  it("keeps the drop when there is no overlap", () => {
    const snapshot = {
      placements: [placement("a", 0, 0), placement("b", 400, 0)],
      sections: [],
      relations: [],
    } as unknown as BoardSnapshot;

    const point = resolveKnowledgeDropPosition({
      node: knowledgeNode("a", 0, 0),
      snapshot,
      liveNodes: [knowledgeNode("a", 0, 0), knowledgeNode("b", 400, 0)],
    });

    expect(point).toEqual({ x: 0, y: 0 });
  });

  it("nudges the card when dropped on top of another", () => {
    const snapshot = {
      placements: [placement("a", 0, 0), placement("b", 200, 0)],
      sections: [],
      relations: [],
    } as unknown as BoardSnapshot;

    const point = resolveKnowledgeDropPosition({
      node: knowledgeNode("a", 210, 10),
      snapshot,
      liveNodes: [knowledgeNode("a", 210, 10), knowledgeNode("b", 200, 0)],
    });

    expect(point).not.toEqual({ x: 210, y: 10 });
    // Resolved slot should clear the 24px gap against b
    expect(
      point.x >= 200 + 200 + 24 ||
        point.x + 200 + 24 <= 200 ||
        point.y >= 0 + 120 + 24 ||
        point.y + 120 + 24 <= 0,
    ).toBe(true);
  });
});
