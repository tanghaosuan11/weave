import { describe, expect, it } from "vitest";
import type { RelationType } from "@thinking/core";
import type { Point, Rect } from "../routing/types";
import type { RelationLayoutCard } from "./relation-layout";
import {
  BRANCH_CATEGORY_ORDER,
  branchCategoryForRelation,
  planRootedBranchLayout,
  type RootedBranchEdge,
  type RootedBranchLayoutResult,
} from "./rooted-branch-layout";

function card(
  id: string,
  x: number,
  y: number,
  width = 100,
  height = 60,
): RelationLayoutCard {
  return { id, x, y, width, height };
}

function edge(
  source: string,
  target: string,
  relationType: RelationType,
): RootedBranchEdge {
  return { source, target, relationType };
}

function rectFor(cardValue: RelationLayoutCard, point: Point): Rect {
  return {
    x: point.x,
    y: point.y,
    width: cardValue.width,
    height: cardValue.height,
  };
}

function overlaps(a: Rect, b: Rect, gap = 0): boolean {
  return !(
    a.x + a.width + gap <= b.x ||
    b.x + b.width + gap <= a.x ||
    a.y + a.height + gap <= b.y ||
    b.y + b.height + gap <= a.y
  );
}

function expectNoOverlaps(
  cards: RelationLayoutCard[],
  result: RootedBranchLayoutResult,
  gap = 0,
): void {
  for (let i = 0; i < cards.length; i += 1) {
    for (let j = i + 1; j < cards.length; j += 1) {
      const a = cards[i]!;
      const b = cards[j]!;
      expect(
        overlaps(
          rectFor(a, result.positions.get(a.id)!),
          rectFor(b, result.positions.get(b.id)!),
          gap,
        ),
      ).toBe(false);
    }
  }
}

describe("branchCategoryForRelation", () => {
  it("maps relation types and direction into semantic branches", () => {
    expect(branchCategoryForRelation("supports", "incoming")).toBe("support");
    expect(branchCategoryForRelation("supports", "outgoing")).toBe(
      "supported",
    );
    expect(branchCategoryForRelation("contradicts", "incoming")).toBe(
      "challenge",
    );
    expect(branchCategoryForRelation("contradicts", "outgoing")).toBe(
      "challenged",
    );
    expect(branchCategoryForRelation("causes", "incoming")).toBe("cause");
    expect(branchCategoryForRelation("causes", "outgoing")).toBe("effect");
    expect(branchCategoryForRelation("depends_on", "incoming")).toBe(
      "dependent",
    );
    expect(branchCategoryForRelation("depends_on", "outgoing")).toBe(
      "dependency",
    );
    expect(branchCategoryForRelation("part_of", "incoming")).toBe(
      "dependent",
    );
    expect(branchCategoryForRelation("part_of", "outgoing")).toBe(
      "dependency",
    );
    expect(branchCategoryForRelation("related_to", "incoming")).toBe(
      "related",
    );
    expect(branchCategoryForRelation("related_to", "outgoing")).toBe(
      "related",
    );
  });
});

describe("planRootedBranchLayout", () => {
  it("places direction-aware semantic branches in bands to the right of the root", () => {
    const cards = [
      card("root", 0, 0),
      card("s", 200, 200),
      card("c", 300, 200),
      card("cause", 400, 200),
      card("dep", 500, 200),
      card("supported", 600, 200),
      card("challenged", 700, 200),
      card("effect", 800, 200),
      card("dependent", 900, 200),
      card("rel", 1000, 200),
    ];
    const result = planRootedBranchLayout({
      rootId: "root",
      cards,
      edges: [
        edge("s", "root", "supports"),
        edge("c", "root", "contradicts"),
        edge("cause", "root", "causes"),
        edge("root", "dep", "depends_on"),
        edge("root", "supported", "supports"),
        edge("root", "challenged", "contradicts"),
        edge("root", "effect", "causes"),
        edge("dependent", "root", "depends_on"),
        edge("root", "rel", "related_to"),
      ],
    })!;

    expect(result).not.toBeNull();
    const root = result.positions.get("root")!;
    const orderedIds = [
      "s",
      "c",
      "cause",
      "dep",
      "supported",
      "challenged",
      "effect",
      "dependent",
      "rel",
    ];
    const children = orderedIds.map((id) => result.positions.get(id)!);
    // Depth-one column shares a center x and sits right of the root.
    const centers = children.map((p) => p.x + 50);
    for (const center of centers) {
      expect(center).toBe(centers[0]);
      expect(center).toBeGreaterThan(root.x + 100);
    }
    // Bands follow semantic order top-to-bottom.
    const orderY = orderedIds.map(
      (id) => result.positions.get(id)!.y,
    );
    expect(orderY).toEqual([...orderY].sort((a, b) => a - b));
    expect(new Set(orderY).size).toBe(orderedIds.length);

    expect(result.branches.get("s")).toBe("support");
    expect(result.branches.get("c")).toBe("challenge");
    expect(result.branches.get("cause")).toBe("cause");
    expect(result.branches.get("dep")).toBe("dependency");
    expect(result.branches.get("supported")).toBe("supported");
    expect(result.branches.get("challenged")).toBe("challenged");
    expect(result.branches.get("effect")).toBe("effect");
    expect(result.branches.get("dependent")).toBe("dependent");
    expect(result.branches.get("rel")).toBe("related");
    expectNoOverlaps(cards, result, 40);
  });

  it("places depth-two nodes further right and shared nodes once", () => {
    const cards = [
      card("root", 0, 0),
      card("h", 200, 0),
      card("counter", 200, 200),
      card("evidence", 400, 0),
      card("evidence2", 400, 200),
    ];
    const result = planRootedBranchLayout({
      rootId: "root",
      cards,
      edges: [
        edge("root", "h", "supports"),
        edge("h", "evidence", "supports"),
        edge("root", "counter", "contradicts"),
        edge("counter", "evidence2", "contradicts"),
        // Non-tree cross-branch edge does not duplicate either node.
        edge("evidence", "counter", "contradicts"),
      ],
    })!;

    expect(result.positions.size).toBe(cards.length);
    const root = result.positions.get("root")!;
    const h = result.positions.get("h")!;
    const evidence = result.positions.get("evidence")!;
    expect(h.x).toBeGreaterThan(root.x + 100);
    expect(evidence.x).toBeGreaterThan(h.x + 100);
    expect(result.branches.get("h")).toBe("supported");
    expect(result.branches.get("evidence")).toBe("supported");
    expect(result.branches.get("counter")).toBe("challenged");
    expect(result.branches.get("evidence2")).toBe("challenged");
    expectNoOverlaps(cards, result, 40);
  });

  it("uses the strongest relation category for duplicate pairs", () => {
    const cards = [card("root", 0, 0), card("a", 200, 0)];
    const result = planRootedBranchLayout({
      rootId: "root",
      cards,
      edges: [
        edge("root", "a", "related_to"),
        edge("root", "a", "supports"),
      ],
    })!;
    expect(result.branches.get("a")).toBe("supported");
    expect(result.positions.size).toBe(2);
  });

  it("keeps branch bands inside the standard branch order", () => {
    expect(BRANCH_CATEGORY_ORDER).toEqual([
      "support",
      "challenge",
      "cause",
      "dependency",
      "supported",
      "challenged",
      "effect",
      "dependent",
      "related",
    ]);
    const cards = [card("root", 0, 0), card("r", 200, 0)];
    const result = planRootedBranchLayout({
      rootId: "root",
      cards,
      edges: [edge("root", "r", "related_to")],
    })!;
    expect(result.branches.get("r")).toBe("related");
  });

  it("translates the whole branch layout clear of stationary obstacles", () => {
    const cards = [card("root", 0, 0), card("a", 200, 0)];
    const obstacle: Rect = { x: -100, y: -80, width: 600, height: 300 };
    const result = planRootedBranchLayout({
      rootId: "root",
      cards,
      edges: [edge("a", "root", "supports")],
      obstacles: [obstacle],
    })!;
    expect(result).not.toBeNull();
    for (const cardValue of cards) {
      const point = result.positions.get(cardValue.id)!;
      expect(overlaps(rectFor(cardValue, point), obstacle, 16)).toBe(false);
    }
    const root = result.positions.get("root")!;
    const a = result.positions.get("a")!;
    expect(a.x).toBeGreaterThan(root.x);
  });

  it("returns null without a root card and handles a single-card focus", () => {
    expect(
      planRootedBranchLayout({
        rootId: "missing",
        cards: [card("a", 0, 0)],
        edges: [],
      }),
    ).toBeNull();
    const single = planRootedBranchLayout({
      rootId: "a",
      cards: [card("a", 0, 0)],
      edges: [],
    })!;
    expect(single.positions.get("a")).toEqual({ x: 0, y: 0 });
  });

  it("is deterministic regardless of card and edge input order", () => {
    const cards = [
      card("root", 0, 0),
      card("a", 200, 0),
      card("b", 200, 100),
    ];
    const edges = [
      edge("a", "root", "supports"),
      edge("b", "root", "supports"),
    ];
    const first = planRootedBranchLayout({ rootId: "root", cards, edges })!;
    const second = planRootedBranchLayout({
      rootId: "root",
      cards: [...cards].reverse(),
      edges: [...edges].reverse(),
    })!;
    expect([...second.positions.entries()]).toEqual([
      ...first.positions.entries(),
    ]);
  });
});
