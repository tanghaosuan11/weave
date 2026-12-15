import type { Point, Rect } from "../routing/types";
import { overlapsWithGap } from "./tidy-board";

export type RelationLayoutMode = "layered" | "radial";

export interface RelationLayoutCard {
  id: string;
  width: number;
  height: number;
  /** Current position; used for reading-order tie-breaks and layout center. */
  x: number;
  y: number;
  /** Optional semantic order (question, claims, conclusion) before y/x. */
  rank?: number;
}

export interface RelationLayoutEdge {
  source: string;
  target: string;
  /** Undirected links are oriented by current reading order for layering. */
  directed?: boolean;
}

export interface RelationLayoutInput {
  mode: RelationLayoutMode;
  cards: RelationLayoutCard[];
  /** Relations within the selected subgraph only. */
  edges: RelationLayoutEdge[];
  /** Stationary card/section rectangles that the moved subgraph must avoid. */
  obstacles?: Rect[];
  /** Gap between laid-out cards. Default 40. */
  gap?: number;
  /** Horizontal gap between layers. Default 96. */
  layerGap?: number;
  /** Minimum gap to stationary obstacles. Default 16. */
  obstacleGap?: number;
}

const DEFAULT_GAP = 40;
const DEFAULT_LAYER_GAP = 96;
const DEFAULT_OBSTACLE_GAP = 16;
const OBSTACLE_STEP = 64;
const MAX_OBSTACLE_RINGS = 24;
const MAX_RING_EXPANSIONS = 80;

function rectOverlaps(
  a: Rect,
  b: Rect,
  gap: number,
): boolean {
  return overlapsWithGap(a, b, gap);
}

function cardRect(card: RelationLayoutCard, point: Point): Rect {
  return { x: point.x, y: point.y, width: card.width, height: card.height };
}

function sortedCards(cards: RelationLayoutCard[]): RelationLayoutCard[] {
  return cards
    .slice()
    .sort(
      (a, b) =>
        (a.rank ?? 0) - (b.rank ?? 0) ||
        a.y - b.y ||
        a.x - b.x ||
        a.id.localeCompare(b.id),
    );
}

interface LocalLayout {
  positions: Map<string, Point>;
  anchor: Point;
}

function anchorFor(cards: RelationLayoutCard[]): Point {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const card of cards) {
    minX = Math.min(minX, card.x);
    minY = Math.min(minY, card.y);
    maxX = Math.max(maxX, card.x + card.width);
    maxY = Math.max(maxY, card.y + card.height);
  }
  return {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
  };
}

function orientEdges(
  edges: RelationLayoutEdge[],
  orderIndex: Map<string, number>,
): Array<{ source: string; target: string }> {
  const seen = new Set<string>();
  const oriented: Array<{ source: string; target: string }> = [];
  for (const edge of edges) {
    if (!orderIndex.has(edge.source) || !orderIndex.has(edge.target)) {
      continue;
    }
    if (edge.source === edge.target) continue;
    let source = edge.source;
    let target = edge.target;
    if (
      edge.directed === false &&
      orderIndex.get(source)! > orderIndex.get(target)!
    ) {
      [source, target] = [target, source];
    }
    const key = `${source}\u0000${target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    oriented.push({ source, target });
  }
  return oriented;
}

interface DirectedEdge {
  source: string;
  target: string;
}

/**
 * Remove cycle-closing back edges with a deterministic DFS, then layer by
 * longest path from source nodes. This keeps arbitrary cyclic relation graphs
 * usable without throwing or dropping cards.
 */
function buildDagEdges(
  nodes: string[],
  orderIndex: Map<string, number>,
  edges: DirectedEdge[],
): DirectedEdge[] {
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    const list = outgoing.get(edge.source) ?? [];
    list.push(edge.target);
    outgoing.set(edge.source, list);
  }
  for (const list of outgoing.values()) {
    list.sort((a, b) => orderIndex.get(a)! - orderIndex.get(b)!);
  }

  const state = new Map<string, 0 | 1 | 2>();
  const dagEdges: DirectedEdge[] = [];
  const visit = (id: string): void => {
    state.set(id, 1);
    for (const target of outgoing.get(id) ?? []) {
      const targetState = state.get(target) ?? 0;
      if (targetState === 1) continue;
      dagEdges.push({ source: id, target });
      if (targetState === 0) visit(target);
    }
    state.set(id, 2);
  };
  for (const id of nodes) {
    if ((state.get(id) ?? 0) === 0) visit(id);
  }
  return dagEdges;
}

function layeredLayout(
  cards: RelationLayoutCard[],
  nodes: string[],
  orderIndex: Map<string, number>,
  edges: DirectedEdge[],
  gap: number,
  layerGap: number,
): LocalLayout {
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const dagEdges = buildDagEdges(nodes, orderIndex, edges);

  const indegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const id of nodes) {
    indegree.set(id, 0);
    outgoing.set(id, []);
  }
  for (const edge of dagEdges) {
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
    outgoing.get(edge.source)!.push(edge.target);
  }
  for (const list of outgoing.values()) {
    list.sort((a, b) => orderIndex.get(a)! - orderIndex.get(b)!);
  }

  const ready = nodes.filter((id) => (indegree.get(id) ?? 0) === 0);
  const topo: string[] = [];
  while (ready.length > 0) {
    const id = ready.shift()!;
    topo.push(id);
    for (const target of outgoing.get(id) ?? []) {
      const next = (indegree.get(target) ?? 0) - 1;
      indegree.set(target, next);
      if (next === 0) ready.push(target);
    }
  }
  // A back-edge-free graph is acyclic, but keep a guard for malformed data.
  for (const id of nodes) {
    if (!topo.includes(id)) topo.push(id);
  }

  const layerOf = new Map<string, number>();
  for (const id of nodes) layerOf.set(id, 0);
  for (const id of topo) {
    const currentLayer = layerOf.get(id) ?? 0;
    for (const target of outgoing.get(id) ?? []) {
      const next = Math.max(layerOf.get(target) ?? 0, currentLayer + 1);
      layerOf.set(target, next);
    }
  }

  const maxLayer = Math.max(0, ...layerOf.values());
  const layers: string[][] = Array.from({ length: maxLayer + 1 }, () => []);
  for (const id of nodes) layers[layerOf.get(id) ?? 0]!.push(id);

  // One barycenter pass reduces obvious crossings without trying to solve a
  // global crossing minimization problem.
  const incomingByNode = new Map<string, string[]>();
  for (const edge of dagEdges) {
    const list = incomingByNode.get(edge.target) ?? [];
    list.push(edge.source);
    incomingByNode.set(edge.target, list);
  }
  const positionOf = new Map<string, number>();
  const indexLayer = (layer: string[]) => {
    layer.forEach((id, index) => positionOf.set(id, index));
  };
  layers.forEach(indexLayer);
  for (let layerIndex = 1; layerIndex < layers.length; layerIndex += 1) {
    const layer = layers[layerIndex]!;
    const previousLength = layers[layerIndex - 1]!.length;
    const scored = layer.map((id, index) => {
      const incoming = (incomingByNode.get(id) ?? []).filter(
        (source) => (layerOf.get(source) ?? 0) < layerIndex,
      );
      const barycenter =
        incoming.length === 0
          ? index
          : incoming.reduce(
              (sum, source) =>
                sum +
                (positionOf.get(source) ?? 0) /
                  Math.max(1, previousLength),
              0,
            ) / incoming.length;
      return { id, barycenter, index };
    });
    scored.sort(
      (a, b) =>
        a.barycenter - b.barycenter ||
        a.index - b.index ||
        orderIndex.get(a.id)! - orderIndex.get(b.id)!,
    );
    layers[layerIndex] = scored.map((entry) => entry.id);
    indexLayer(layers[layerIndex]!);
  }

  const columns = layers.map((layer) => {
    const width = Math.max(
      0,
      ...layer.map((id) => cardById.get(id)?.width ?? 0),
    );
    const height =
      layer.reduce((sum, id) => sum + (cardById.get(id)?.height ?? 0), 0) +
      gap * Math.max(0, layer.length - 1);
    return { layer, width, height };
  });
  const totalWidth =
    columns.reduce((sum, column) => sum + column.width, 0) +
    layerGap * Math.max(0, columns.length - 1);
  let cursorX = -totalWidth / 2;
  const positions = new Map<string, Point>();
  for (const column of columns) {
    const centerX = cursorX + column.width / 2;
    let y = -column.height / 2;
    for (const id of column.layer) {
      const card = cardById.get(id)!;
      positions.set(id, {
        x: centerX - card.width / 2,
        y,
      });
      y += card.height + gap;
    }
    cursorX += column.width + layerGap;
  }
  return { positions, anchor: anchorFor(cards) };
}

function radialLayout(
  cards: RelationLayoutCard[],
  nodes: string[],
  orderIndex: Map<string, number>,
  edges: DirectedEdge[],
  gap: number,
): LocalLayout {
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const adjacency = new Map<string, Set<string>>();
  for (const id of nodes) adjacency.set(id, new Set());
  for (const edge of edges) {
    adjacency.get(edge.source)?.add(edge.target);
    adjacency.get(edge.target)?.add(edge.source);
  }
  for (const list of adjacency.values()) {
    const sorted = [...list].sort(
      (a, b) => orderIndex.get(a)! - orderIndex.get(b)!,
    );
    list.clear();
    for (const id of sorted) list.add(id);
  }

  const root =
    nodes
      .slice()
      .sort(
        (a, b) =>
          (adjacency.get(b)?.size ?? 0) - (adjacency.get(a)?.size ?? 0) ||
          orderIndex.get(a)! - orderIndex.get(b)!,
      )[0] ?? nodes[0]!;

  const distance = new Map<string, number>([[root, 0]]);
  const queue: string[] = [root];
  const rings: string[][] = [[root]];
  for (let head = 0; head < queue.length; head += 1) {
    const id = queue[head]!;
    const nextDistance = (distance.get(id) ?? 0) + 1;
    for (const neighbor of adjacency.get(id) ?? []) {
      if (distance.has(neighbor)) continue;
      distance.set(neighbor, nextDistance);
      if (!rings[nextDistance]) rings[nextDistance] = [];
      rings[nextDistance]!.push(neighbor);
      queue.push(neighbor);
    }
  }
  const reachableMax = Math.max(0, ...distance.values());
  const unreachable = nodes.filter((id) => !distance.has(id));
  if (unreachable.length > 0) {
    rings[reachableMax + 1] = unreachable;
  }

  const positions = new Map<string, Point>();
  const rootCard = cardById.get(root)!;
  const rootLocal = {
    x: -rootCard.width / 2,
    y: -rootCard.height / 2,
  };
  positions.set(root, rootLocal);

  const placed: Rect[] = [
    { ...rootLocal, width: rootCard.width, height: rootCard.height },
  ];
  const maxWidth = Math.max(...cards.map((card) => card.width));
  const maxHeight = Math.max(...cards.map((card) => card.height));
  const radiusStep = Math.max(24, gap);
  let previousRadius = 0;

  for (let ringIndex = 1; ringIndex < rings.length; ringIndex += 1) {
    const ring = rings[ringIndex] ?? [];
    if (ring.length === 0) continue;
    let radius =
      ringIndex === 1
        ? Math.max(160, maxWidth / 2 + gap)
        : previousRadius + Math.max(120, maxHeight + gap);
    const startAngle =
      -Math.PI / 2 +
      (ringIndex % 2 === 0 ? Math.PI / Math.max(1, ring.length) : 0);

    const placeRing = (candidateRadius: number) => {
      const local = new Map<string, Point>();
      const rects: Rect[] = [];
      ring.forEach((id, index) => {
        const card = cardById.get(id)!;
        const angle =
          startAngle + (index / ring.length) * Math.PI * 2;
        const point = {
          x: Math.cos(angle) * candidateRadius - card.width / 2,
          y: Math.sin(angle) * candidateRadius - card.height / 2,
        };
        local.set(id, point);
        rects.push({ ...point, width: card.width, height: card.height });
      });
      return { local, rects };
    };

    let placement = placeRing(radius);
    for (let expansion = 0; expansion < MAX_RING_EXPANSIONS; expansion += 1) {
      const collidesWithin = placement.rects.some((rect, index) =>
        placement.rects.some(
          (other, otherIndex) =>
            otherIndex > index && rectOverlaps(rect, other, gap),
        ),
      );
      const collidesInner = placement.rects.some((rect) =>
        placed.some((inner) => rectOverlaps(rect, inner, gap)),
      );
      if (!collidesWithin && !collidesInner) break;
      radius += radiusStep;
      placement = placeRing(radius);
    }

    for (const [id, point] of placement.local) positions.set(id, point);
    placed.push(...placement.rects);
    previousRadius = radius;
  }

  return { positions, anchor: anchorFor(cards) };
}

export function layoutAnchorForCards(
  cards: RelationLayoutCard[],
): Point {
  return anchorFor(cards);
}

/**
 * Place local (origin-centered) card coordinates around an anchor and search
 * nearby rigid translations until the whole group clears stationary obstacles.
 */
export function placeLayoutAroundAnchor(
  localPositions: ReadonlyMap<string, Point>,
  cards: RelationLayoutCard[],
  anchor: Point,
  obstacles: Rect[],
  obstacleGap = DEFAULT_OBSTACLE_GAP,
): Map<string, Point> | null {
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const candidate = (offsetX: number, offsetY: number) => {
    const result = new Map<string, Point>();
    for (const [id, local] of localPositions) {
      result.set(id, {
        x: Math.round(anchor.x + local.x + offsetX),
        y: Math.round(anchor.y + local.y + offsetY),
      });
    }
    return result;
  };
  const clear = (positions: Map<string, Point>): boolean => {
    if (obstacles.length === 0) return true;
    for (const [id, point] of positions) {
      const card = cardById.get(id)!;
      const rect = cardRect(card, point);
      if (
        obstacles.some((obstacle) =>
          rectOverlaps(rect, obstacle, obstacleGap),
        )
      ) {
        return false;
      }
    }
    return true;
  };

  for (let ring = 0; ring <= MAX_OBSTACLE_RINGS; ring += 1) {
    const offsets: Array<{ dx: number; dy: number; distance: number }> = [];
    for (let dx = -ring; dx <= ring; dx += 1) {
      for (let dy = -ring; dy <= ring; dy += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        offsets.push({ dx, dy, distance: dx * dx + dy * dy });
      }
    }
    // Within a ring prefer the nearest Euclidean shift; dx/dy break ties so
    // the chosen translation stays deterministic.
    offsets.sort(
      (a, b) =>
        a.distance - b.distance || a.dx - b.dx || a.dy - b.dy,
    );
    for (const offset of offsets) {
      const positions = candidate(
        offset.dx * OBSTACLE_STEP,
        offset.dy * OBSTACLE_STEP,
      );
      if (clear(positions)) return positions;
    }
  }
  return null;
}

function translateToAvoidObstacles(
  layout: LocalLayout,
  cards: RelationLayoutCard[],
  obstacles: Rect[],
  obstacleGap: number,
): Map<string, Point> | null {
  return placeLayoutAroundAnchor(
    layout.positions,
    cards,
    layout.anchor,
    obstacles,
    obstacleGap,
  );
}

/**
 * Explicit relation-aware layout for a selected subgraph.
 *
 * - `layered`: directed relations flow left to right; cycles are broken
 *   deterministically and cards in each layer are stacked vertically.
 * - `radial`: the most connected card sits at the center; other cards are
 *   placed in BFS rings with radii expanded until they no longer overlap.
 *
 * Both modes keep the selected subgraph's current center and search nearby
 * translations when the result would overlap stationary cards or sections.
 */
export function planRelationLayout(
  input: RelationLayoutInput,
): Map<string, Point> | null {
  if (input.cards.length === 0) return new Map();
  const gap = input.gap ?? DEFAULT_GAP;
  const layerGap = input.layerGap ?? DEFAULT_LAYER_GAP;
  const obstacleGap = input.obstacleGap ?? DEFAULT_OBSTACLE_GAP;
  const order = sortedCards(input.cards);
  const nodes = order.map((card) => card.id);
  const orderIndex = new Map(nodes.map((id, index) => [id, index]));
  const edges = orientEdges(input.edges, orderIndex);
  const layout =
    input.mode === "layered"
      ? layeredLayout(order, nodes, orderIndex, edges, gap, layerGap)
      : radialLayout(order, nodes, orderIndex, edges, gap);
  return translateToAvoidObstacles(
    layout,
    input.cards,
    input.obstacles ?? [],
    obstacleGap,
  );
}
