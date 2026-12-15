import type { RelationType } from "@thinking/core";
import type { Point, Rect } from "../routing/types";
import {
  layoutAnchorForCards,
  placeLayoutAroundAnchor,
  type RelationLayoutCard,
} from "./relation-layout";

export type BranchCategory =
  | "support"
  | "supported"
  | "challenge"
  | "challenged"
  | "cause"
  | "effect"
  | "dependency"
  | "dependent"
  | "related";

/** Vertical order of semantic branch bands around a Focus root. */
export const BRANCH_CATEGORY_ORDER: BranchCategory[] = [
  "support",
  "challenge",
  "cause",
  "dependency",
  "supported",
  "challenged",
  "effect",
  "dependent",
  "related",
];

export interface RootedBranchEdge {
  source: string;
  target: string;
  relationType: RelationType;
}

export interface RootedBranchInput {
  rootId: string;
  /** Focused subgraph cards, including the root. */
  cards: RelationLayoutCard[];
  edges: RootedBranchEdge[];
  /** Stationary cards/sections that the moved branch group must avoid. */
  obstacles?: Rect[];
  /** Vertical gap between sibling cards. Default 40. */
  gap?: number;
  /** Horizontal gap between root/depth columns. Default 96. */
  layerGap?: number;
  /** Extra vertical gap between semantic branch bands. Default 64. */
  branchGap?: number;
  /** Minimum gap to stationary obstacles. Default 16. */
  obstacleGap?: number;
}

export interface RootedBranchLayoutResult {
  positions: Map<string, Point>;
  rootId: string;
  /** Primary semantic branch assigned to each non-root node. */
  branches: Map<string, BranchCategory>;
}

const DEFAULT_GAP = 40;
const DEFAULT_LAYER_GAP = 96;
const DEFAULT_BRANCH_GAP = 64;
const DEFAULT_OBSTACLE_GAP = 16;

export type BranchDirection = "incoming" | "outgoing";

/**
 * Classify a relation relative to the card whose branch is being assigned.
 * `incoming` means the neighbor points at this card (e.g. evidence supports
 * the root); `outgoing` means this card points at the neighbor.
 */
export function branchCategoryForRelation(
  type: RelationType,
  direction: BranchDirection = "incoming",
): BranchCategory {
  const outgoing = direction === "outgoing";
  switch (type) {
    case "supports":
      return outgoing ? "supported" : "support";
    case "contradicts":
      return outgoing ? "challenged" : "challenge";
    case "causes":
      return outgoing ? "effect" : "cause";
    case "depends_on":
    case "part_of":
      return outgoing ? "dependency" : "dependent";
    case "related_to":
      return "related";
  }
}

function relationTypePriority(type: RelationType): number {
  switch (type) {
    case "supports":
      return 0;
    case "contradicts":
      return 1;
    case "causes":
      return 2;
    case "depends_on":
      return 3;
    case "part_of":
      return 4;
    case "related_to":
      return 5;
  }
}

function sortedCards(cards: RelationLayoutCard[]): RelationLayoutCard[] {
  return cards
    .slice()
    .sort(
      (a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id),
    );
}

interface Neighbor {
  id: string;
  relationType: RelationType;
  /** Category relative to the current node this adjacency list belongs to. */
  category: BranchCategory;
}

interface PairRelation {
  source: string;
  target: string;
  relationType: RelationType;
}

function buildAdjacency(
  nodes: string[],
  edges: RootedBranchEdge[],
  orderIndex: Map<string, number>,
  cardIds: Set<string>,
): Map<string, Neighbor[]> {
  // Multiple relations between the same pair form one primary branch; choose
  // the semantically strongest relation type deterministically.
  const primaryByPair = new Map<string, PairRelation>();
  for (const edge of edges) {
    if (
      edge.source === edge.target ||
      !cardIds.has(edge.source) ||
      !cardIds.has(edge.target)
    ) {
      continue;
    }
    const a =
      (orderIndex.get(edge.source) ?? 0) <=
      (orderIndex.get(edge.target) ?? 0)
        ? edge.source
        : edge.target;
    const b = a === edge.source ? edge.target : edge.source;
    const key = `${a}\u0000${b}`;
    const existing = primaryByPair.get(key);
    if (
      !existing ||
      relationTypePriority(edge.relationType) <
        relationTypePriority(existing.relationType)
    ) {
      primaryByPair.set(key, {
        source: edge.source,
        target: edge.target,
        relationType: edge.relationType,
      });
    }
  }

  const adjacency = new Map<string, Neighbor[]>();
  for (const id of nodes) adjacency.set(id, []);
  for (const relation of primaryByPair.values()) {
    adjacency.get(relation.source)!.push({
      id: relation.target,
      relationType: relation.relationType,
      category: branchCategoryForRelation(relation.relationType, "outgoing"),
    });
    adjacency.get(relation.target)!.push({
      id: relation.source,
      relationType: relation.relationType,
      category: branchCategoryForRelation(relation.relationType, "incoming"),
    });
  }
  for (const list of adjacency.values()) {
    list.sort(
      (x, y) =>
        (orderIndex.get(x.id) ?? 0) - (orderIndex.get(y.id) ?? 0) ||
        relationTypePriority(x.relationType) -
          relationTypePriority(y.relationType) ||
        x.id.localeCompare(y.id),
    );
  }
  return adjacency;
}

/**
 * Root-node semantic branch layout.
 *
 * BFS from `rootId` assigns each card a single primary branch (supports,
 * challenge, cause, dependency or related), so shared nodes appear only once.
 * Root sits left of the branch bands; depth columns flow left to right and each
 * semantic category occupies its own vertical band. Non-tree relations stay in
 * the graph/overlay; the layout only decides positions.
 */
export function planRootedBranchLayout(
  input: RootedBranchInput,
): RootedBranchLayoutResult | null {
  if (input.cards.length === 0) return null;
  const order = sortedCards(input.cards);
  const roots = order.filter((card) => card.id === input.rootId);
  if (roots.length === 0) return null;
  const root = roots[0]!;
  const cardById = new Map(order.map((card) => [card.id, card]));
  const nodes = order.map((card) => card.id);
  const orderIndex = new Map(nodes.map((id, index) => [id, index]));
  const cardIds = new Set(nodes);
  const adjacency = buildAdjacency(nodes, input.edges, orderIndex, cardIds);

  const distance = new Map<string, number>([[root.id, 0]]);
  const parent = new Map<string, string>();
  const branchOf = new Map<string, BranchCategory>();
  const queue: string[] = [root.id];
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head]!;
    const currentBranch = branchOf.get(current);
    for (const neighbor of adjacency.get(current) ?? []) {
      if (distance.has(neighbor.id)) continue;
      distance.set(neighbor.id, (distance.get(current) ?? 0) + 1);
      parent.set(neighbor.id, current);
      branchOf.set(
        neighbor.id,
        current === root.id ? neighbor.category : currentBranch ?? "related",
      );
      queue.push(neighbor.id);
    }
  }

  // Defensive: cards without an enabled relation to the root still get one
  // deterministic placement instead of disappearing from the plan.
  for (const id of nodes) {
    if (distance.has(id)) continue;
    distance.set(id, 1);
    parent.set(id, root.id);
    branchOf.set(id, "related");
  }

  const maxDepth = Math.max(0, ...distance.values());
  const byBranch = new Map<BranchCategory, Map<number, string[]>>();
  for (const category of BRANCH_CATEGORY_ORDER) {
    byBranch.set(category, new Map());
  }
  for (const id of nodes) {
    if (id === root.id) continue;
    const category = branchOf.get(id) ?? "related";
    const depth = distance.get(id) ?? 1;
    const depthMap = byBranch.get(category)!;
    const list = depthMap.get(depth) ?? [];
    list.push(id);
    depthMap.set(depth, list);
  }

  // Order each depth by parent order then reading order so depth-two groups
  // stay close to the branch sibling that introduced them.
  for (const depthMap of byBranch.values()) {
    let parentOrder = new Map<string, number>();
    for (let depth = 1; depth <= maxDepth; depth += 1) {
      const list = depthMap.get(depth);
      if (!list) continue;
      list.sort((a, b) => {
        const pa = parentOrder.get(parent.get(a) ?? root.id) ?? 0;
        const pb = parentOrder.get(parent.get(b) ?? root.id) ?? 0;
        return (
          pa - pb ||
          (orderIndex.get(a) ?? 0) - (orderIndex.get(b) ?? 0) ||
          a.localeCompare(b)
        );
      });
      parentOrder = new Map(list.map((id, index) => [id, index]));
    }
  }

  const gap = input.gap ?? DEFAULT_GAP;
  const layerGap = input.layerGap ?? DEFAULT_LAYER_GAP;
  const branchGap = input.branchGap ?? DEFAULT_BRANCH_GAP;
  const obstacleGap = input.obstacleGap ?? DEFAULT_OBSTACLE_GAP;

  const columnWidths: number[] = [root.width];
  for (let depth = 1; depth <= maxDepth; depth += 1) {
    let width = 0;
    for (const depthMap of byBranch.values()) {
      for (const id of depthMap.get(depth) ?? []) {
        width = Math.max(width, cardById.get(id)?.width ?? 0);
      }
    }
    columnWidths.push(width);
  }
  while (columnWidths.length > 1 && columnWidths[columnWidths.length - 1] === 0) {
    columnWidths.pop();
  }

  const columnCount = columnWidths.length;
  const totalWidth =
    columnWidths.reduce((sum, width) => sum + width, 0) +
    layerGap * Math.max(0, columnCount - 1);
  const columnCenters: number[] = [];
  let cursorX = -totalWidth / 2;
  for (const width of columnWidths) {
    columnCenters.push(cursorX + width / 2);
    cursorX += width + layerGap;
  }

  const bands: Array<{
    category: BranchCategory;
    depthMap: Map<number, string[]>;
    height: number;
  }> = [];
  for (const category of BRANCH_CATEGORY_ORDER) {
    const depthMap = byBranch.get(category)!;
    const hasNodes = [...depthMap.values()].some((list) => list.length > 0);
    if (!hasNodes) continue;
    let height = 0;
    for (const list of depthMap.values()) {
      if (list.length === 0) continue;
      const columnHeight =
        list.reduce(
          (sum, id) => sum + (cardById.get(id)?.height ?? 0),
          0,
        ) +
        gap * (list.length - 1);
      height = Math.max(height, columnHeight);
    }
    bands.push({ category, depthMap, height });
  }
  const totalHeight =
    bands.reduce((sum, band) => sum + band.height, 0) +
    branchGap * Math.max(0, bands.length - 1);

  const positions = new Map<string, Point>();
  positions.set(root.id, {
    x: columnCenters[0]! - root.width / 2,
    y: -root.height / 2,
  });

  let bandCenterY = -totalHeight / 2;
  for (const band of bands) {
    const centerY = bandCenterY + band.height / 2;
    for (let depth = 1; depth < columnCount; depth += 1) {
      const list = band.depthMap.get(depth) ?? [];
      if (list.length === 0) continue;
      const columnHeight =
        list.reduce(
          (sum, id) => sum + (cardById.get(id)?.height ?? 0),
          0,
        ) +
        gap * (list.length - 1);
      let y = centerY - columnHeight / 2;
      for (const id of list) {
        const card = cardById.get(id)!;
        positions.set(id, {
          x: columnCenters[depth]! - card.width / 2,
          y,
        });
        y += card.height + gap;
      }
    }
    bandCenterY += band.height + branchGap;
  }

  const anchor = layoutAnchorForCards(input.cards);
  const placed = placeLayoutAroundAnchor(
    positions,
    input.cards,
    anchor,
    input.obstacles ?? [],
    obstacleGap,
  );
  if (!placed) return null;
  return {
    positions: placed,
    rootId: root.id,
    branches: branchOf,
  };
}
