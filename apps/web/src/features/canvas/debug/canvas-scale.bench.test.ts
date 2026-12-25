import { describe, expect, it } from "vitest";
import type {
  BoardSnapshot,
  KnowledgeObject,
  Relation,
  RelationType,
} from "@thinking/core";
import { projectBoard } from "../adapter/projector";
import { reconcileProjectedNodes } from "../adapter/reconcile-nodes";
import { computeRelationPresentation } from "../presentation/relation-visibility";

const BASE = {
  workspaceId: "ws-bench",
  createdAt: 1,
  updatedAt: 1,
  revision: "rev-1",
};

function note(id: string): KnowledgeObject {
  return {
    ...BASE,
    id,
    type: "note",
    title: `Card ${id}`,
    body: { format: "markdown", text: `Body for ${id}` },
    details: { kind: "none" },
    tags: [],
    origin: { type: "user" },
  };
}

function relation(
  id: string,
  source: string,
  target: string,
  type: RelationType,
): Relation {
  return {
    ...BASE,
    id,
    sourceObjectId: source,
    targetObjectId: target,
    type,
    reviewStatus: "unreviewed",
    origin: { type: "user" },
  };
}

function boardSnapshot(cards: number, relationCount: number): BoardSnapshot {
  const cols = 10;
  const placements = Array.from({ length: cards }, (_, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    return {
      placement: {
        ...BASE,
        id: `p-${index}`,
        boardId: "board-bench",
        objectId: `o-${index}`,
        x: col * 360 + (row % 2) * 30,
        y: row * 300,
        width: 300,
        height: 200,
        heightMode: "auto" as const,
        sectionId: null,
        collapsed: false,
        zIndex: 1,
      },
      object: note(`o-${index}`),
    };
  });
  const types: RelationType[] = [
    "supports",
    "contradicts",
    "related_to",
    "causes",
    "depends_on",
    "part_of",
  ];
  const relations = Array.from({ length: relationCount }, (_, index) => {
    const source = index % cards;
    const target = (index * 7 + 3) % cards;
    return relation(
      `r-${index}`,
      `o-${source}`,
      `o-${target === source ? (target + 1) % cards : target}`,
      types[index % types.length]!,
    );
  });
  return {
    board: { ...BASE, id: "board-bench", title: "Bench" },
    viewState: null,
    sections: [],
    placements,
    relations,
  };
}

describe("canvas scale benchmark", () => {
  for (const [cards, relations] of [
    [100, 150],
    [300, 450],
    [500, 750],
  ] as const) {
    it(`projects and reconciles ${cards} cards / ${relations} relations`, () => {
      const snapshot = boardSnapshot(cards, relations);
      const started = performance.now();
      const projection = projectBoard(snapshot);
      const projectMs = performance.now() - started;
      expect(projection.nodes).toHaveLength(cards);
      expect(projection.edges).toHaveLength(relations);

      const reconcileStart = performance.now();
      const first = reconcileProjectedNodes([], projection.nodes, null);
      const reconcileMs = performance.now() - reconcileStart;
      expect(first).toHaveLength(cards);

      const movedSnapshot: BoardSnapshot = {
        ...snapshot,
        placements: snapshot.placements.map((item, index) =>
          index === 0
            ? {
                ...item,
                placement: {
                  ...item.placement,
                  x: item.placement.x + 48,
                },
              }
            : item,
        ),
      };
      const movedProjection = projectBoard(movedSnapshot);
      const incrementStart = performance.now();
      const next = reconcileProjectedNodes(first, movedProjection.nodes, null);
      const incrementMs = performance.now() - incrementStart;
      expect(next[0]).not.toBe(first[0]);
      expect(next[1]).toBe(first[1]);

      const presentationStart = performance.now();
      const presentation = computeRelationPresentation(
        projection.edges.map((edge) => ({
          id: edge.id,
          source: edge.source,
          target: edge.target,
          relationType: edge.data?.relationType ?? "related_to",
        })),
        {
          mode: "network",
          focusPlacementId: null,
          focusDepth: 1,
          enabledTypes: [
            "supports",
            "contradicts",
            "causes",
            "depends_on",
            "related_to",
            "part_of",
          ],
          edgeDensity: "full",
        },
      );
      const presentationMs = performance.now() - presentationStart;
      expect(presentation.edgeStates.size).toBe(relations);

      console.info(
        "[canvas-bench]",
        JSON.stringify({
          cards,
          relations,
          projectMs: +projectMs.toFixed(2),
          reconcileMs: +reconcileMs.toFixed(2),
          incrementMs: +incrementMs.toFixed(2),
          presentationMs: +presentationMs.toFixed(2),
        }),
      );

      // Generous sanity ceilings; the printed metrics are the regression signal.
      expect(projectMs).toBeLessThan(800);
      expect(reconcileMs).toBeLessThan(400);
      expect(incrementMs).toBeLessThan(400);
      expect(presentationMs).toBeLessThan(200);
    });
  }
});
