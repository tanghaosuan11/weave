import { describe, expect, it } from "vitest";
import type { Point, Rect } from "../routing/types";
import {
  planRelationLayout,
  type RelationLayoutCard,
  type RelationLayoutEdge,
} from "./relation-layout";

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
  directed = true,
): RelationLayoutEdge {
  return { source, target, directed };
}

function rectFor(
  cardValue: RelationLayoutCard,
  position: Point,
): Rect {
  return {
    x: position.x,
    y: position.y,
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
  positions: Map<string, Point>,
  gap = 0,
): void {
  for (let i = 0; i < cards.length; i += 1) {
    for (let j = i + 1; j < cards.length; j += 1) {
      const a = cards[i]!;
      const b = cards[j]!;
      expect(
        overlaps(
          rectFor(a, positions.get(a.id)!),
          rectFor(b, positions.get(b.id)!),
        ),
      ).toBe(false);
      if (gap > 0) {
        expect(
          overlaps(
            rectFor(a, positions.get(a.id)!),
            rectFor(b, positions.get(b.id)!),
            gap,
          ),
        ).toBe(false);
      }
    }
  }
}

describe("planRelationLayout", () => {
  it("lays a directed chain out left to right, centered on the selection", () => {
    const cards = [card("a", 0, 0), card("b", 200, 0), card("c", 400, 0)];
    const positions = planRelationLayout({
      mode: "layered",
      cards,
      edges: [edge("a", "b"), edge("b", "c")],
    })!;

    expect(positions.get("a")).toEqual({ x: 4, y: 0 });
    expect(positions.get("b")).toEqual({ x: 200, y: 0 });
    expect(positions.get("c")).toEqual({ x: 396, y: 0 });
    expectNoOverlaps(cards, positions, 40);
  });

  it("respects directed layer order and orients undirected links by reading order", () => {
    const cards = [card("a", 200, 0), card("b", 0, 0)];
    const directed = planRelationLayout({
      mode: "layered",
      cards,
      edges: [edge("a", "b")],
    })!;
    // Source (a) precedes target (b), even though b was positioned left.
    expect(directed.get("a")!.x).toBeLessThan(directed.get("b")!.x);

    const undirected = planRelationLayout({
      mode: "layered",
      cards,
      edges: [edge("a", "b", false)],
    })!;
    // Undirected links orient by reading order: b at x=0 comes before a.
    expect(undirected.get("b")!.x).toBeLessThan(undirected.get("a")!.x);
  });

  it("breaks cycles deterministically instead of dropping cards", () => {
    const cards = [card("a", 0, 0), card("b", 200, 0), card("c", 400, 0)];
    const positions = planRelationLayout({
      mode: "layered",
      cards,
      edges: [edge("a", "b"), edge("b", "c"), edge("c", "a")],
    })!;

    expect(positions.size).toBe(3);
    expect(positions.get("a")!.x).toBeLessThan(positions.get("b")!.x);
    expect(positions.get("b")!.x).toBeLessThan(positions.get("c")!.x);
    expectNoOverlaps(cards, positions, 40);
  });

  it("stacks a layer vertically and keeps different card sizes from overlapping", () => {
    const cards = [
      card("root", 0, 0),
      card("tall", 200, 0, 120, 120),
      card("short", 200, 100, 100, 60),
    ];
    const positions = planRelationLayout({
      mode: "layered",
      cards,
      edges: [edge("root", "tall"), edge("root", "short")],
    })!;

    const tall = positions.get("tall")!;
    const short = positions.get("short")!;
    // Cards in one layer share a center line while keeping their own widths.
    expect(tall.x + 60).toBe(short.x + 50);
    expect(short.y).toBeGreaterThanOrEqual(tall.y + 120 + 40);
    expectNoOverlaps(cards, positions, 40);
  });

  it("puts the highest-degree card at the center of a radial layout", () => {
    const cards = [
      card("hub", 0, 0),
      card("l1", 200, 0),
      card("l2", 400, 0),
      card("l3", 200, 100),
    ];
    const positions = planRelationLayout({
      mode: "radial",
      cards,
      edges: [edge("hub", "l1"), edge("hub", "l2"), edge("hub", "l3")],
    })!;
    const hub = positions.get("hub")!;
    // Selection bbox center: (250, 80). Hub top-left sits at center - half size.
    expect(hub).toEqual({ x: 200, y: 50 });
    const hubCenter = { x: hub.x + 50, y: hub.y + 30 };
    const distances = ["l1", "l2", "l3"].map((id) => {
      const p = positions.get(id)!;
      return Math.hypot(p.x + 50 - hubCenter.x, p.y + 30 - hubCenter.y);
    });
    for (const distance of distances) {
      expect(Math.abs(distance - distances[0]!)).toBeLessThan(0.8);
    }
    expectNoOverlaps(cards, positions, 40);
  });

  it("places disconnected cards on an outer ring without overlaps", () => {
    const cards = [
      card("a", 0, 0),
      card("b", 100, 0),
      card("c", 200, 0),
      card("d", 300, 0),
    ];
    const positions = planRelationLayout({
      mode: "radial",
      cards,
      edges: [],
    })!;

    expect(positions.size).toBe(4);
    expectNoOverlaps(cards, positions, 40);
    const center = positions.get("a")!;
    const centerPoint = { x: center.x + 50, y: center.y + 30 };
    const radii = ["b", "c", "d"].map((id) => {
      const p = positions.get(id)!;
      return Math.hypot(p.x + 50 - centerPoint.x, p.y + 30 - centerPoint.y);
    });
    for (const radius of radii) {
      expect(Math.abs(radius - radii[0]!)).toBeLessThan(0.8);
    }
  });

  it("expands a crowded radial ring until wide cards clear each other", () => {
    const cards = [card("hub", 0, 0, 200, 100)];
    const edges: RelationLayoutEdge[] = [];
    for (let index = 0; index < 8; index += 1) {
      const id = `leaf-${index}`;
      cards.push(card(id, 300 + index * 40, 0, 200, 100));
      edges.push(edge("hub", id));
    }
    const positions = planRelationLayout({
      mode: "radial",
      cards,
      edges,
    })!;

    expect(positions.size).toBe(9);
    expectNoOverlaps(cards, positions, 40);
  });

  it("shifts the whole layout clear of stationary obstacles", () => {
    const cards = [card("a", 0, 0), card("b", 200, 0)];
    const obstacle: Rect = { x: 80, y: -20, width: 350, height: 100 };
    const positions = planRelationLayout({
      mode: "layered",
      cards,
      edges: [edge("a", "b")],
      obstacles: [obstacle],
    })!;

    expect(positions).not.toBeNull();
    for (const cardValue of cards) {
      expect(
        overlaps(
          rectFor(cardValue, positions.get(cardValue.id)!),
          obstacle,
          16,
        ),
      ).toBe(false);
    }
    // Translation is rigid: relative spacing is preserved.
    expect(positions.get("b")!.x - positions.get("a")!.x).toBe(196);
    expect(positions.get("b")!.y - positions.get("a")!.y).toBe(0);
  });

  it("returns null when no nearby free translation exists", () => {
    const positions = planRelationLayout({
      mode: "layered",
      cards: [card("a", 0, 0), card("b", 200, 0)],
      edges: [edge("a", "b")],
      obstacles: [{ x: -5000, y: -5000, width: 10_000, height: 10_000 }],
    });
    expect(positions).toBeNull();
  });

  it("is deterministic regardless of card and edge input order", () => {
    const first = planRelationLayout({
      mode: "layered",
      cards: [card("a", 0, 0), card("b", 200, 0), card("c", 400, 0)],
      edges: [edge("a", "b"), edge("b", "c")],
    })!;
    const second = planRelationLayout({
      mode: "layered",
      cards: [card("c", 400, 0), card("a", 0, 0), card("b", 200, 0)],
      edges: [edge("b", "c"), edge("a", "b")],
    })!;
    expect([...second.entries()]).toEqual([...first.entries()]);

    const radialA = planRelationLayout({
      mode: "radial",
      cards: [card("a", 0, 0), card("b", 200, 0), card("c", 400, 0)],
      edges: [edge("a", "b"), edge("a", "c")],
    })!;
    const radialB = planRelationLayout({
      mode: "radial",
      cards: [card("c", 400, 0), card("b", 200, 0), card("a", 0, 0)],
      edges: [edge("a", "c"), edge("a", "b")],
    })!;
    expect([...radialB.entries()]).toEqual([...radialA.entries()]);
  });

  it("returns an empty map for an empty selection", () => {
    expect(
      planRelationLayout({ mode: "layered", cards: [], edges: [] }),
    ).toEqual(new Map());
  });
});
