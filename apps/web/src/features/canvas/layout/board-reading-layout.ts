import type {
  KnowledgeObjectType,
  RelationType,
  SectionId,
} from "@thinking/core";
import type { Point, Rect } from "../routing/types";

export interface ReadingLayoutPlacement {
  id: string;
  objectId: string;
  sectionId: SectionId | null;
  x: number;
  y: number;
  width: number;
  height: number;
  objectType: KnowledgeObjectType;
  title?: string;
}

export interface ReadingLayoutSection {
  id: SectionId;
  title?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BoardReadingLayoutInput {
  placements: ReadingLayoutPlacement[];
  relations: Array<{
    sourceObjectId: string;
    targetObjectId: string;
    type: RelationType;
  }>;
  sections: ReadingLayoutSection[];
  rootPlacementId: string;
  /** Vertical gap between sibling groups. Default 56. */
  gap?: number;
  /** Horizontal gap between depth columns. Default 120. */
  layerGap?: number;
  /** Wrap a depth layer into multiple columns when its stack exceeds this height. */
  maxColumnHeight?: number;
}

export interface BoardReadingLayoutPlan {
  /** New positions for free (non-section) placements. */
  placements: Map<string, Point>;
  /** New positions for sections; section children move with their section. */
  sections: Map<string, Point>;
  rootPlacementId: string;
  bounds: Rect;
}

interface LayoutGroup {
  id: string;
  kind: "placement" | "section";
  width: number;
  height: number;
  placementIds: string[];
  objectIds: string[];
  types: KnowledgeObjectType[];
  title: string;
}

const DEFAULT_GAP = 56;
const DEFAULT_LAYER_GAP = 120;

const RELATION_WEIGHT: Record<RelationType, number> = {
  supports: 1,
  contradicts: 1,
  causes: 1,
  depends_on: 1,
  part_of: 1,
  related_to: 2,
};

const TYPE_RANK: Record<KnowledgeObjectType, number> = {
  question: 0,
  evidence: 1,
  fact: 1,
  claim: 2,
  hypothesis: 2,
  counterargument: 2,
  note: 2,
  conclusion: 3,
};

function groupRank(group: LayoutGroup): number {
  let rank = 9;
  for (const type of group.types) {
    rank = Math.min(rank, TYPE_RANK[type]);
  }
  return rank;
}

/**
 * Section-aware reading layout: root first, then weighted relation depth
 * columns (supports/contradicts/part_of step 1, related_to step 2).
 *
 * User sections participate as whole layout units; their internal cards keep
 * relative positions and move with the section. Unconnected groups are placed
 * in a final column instead of being dropped.
 */
export function planBoardReadingLayout(
  input: BoardReadingLayoutInput,
): BoardReadingLayoutPlan | null {
  const placementById = new Map(
    input.placements.map((placement) => [placement.id, placement]),
  );
  if (!placementById.has(input.rootPlacementId)) return null;

  const sectionById = new Map(
    input.sections.map((section) => [section.id, section]),
  );
  const groups = new Map<string, LayoutGroup>();
  const groupByPlacementId = new Map<string, string>();
  const groupByObjectId = new Map<string, string>();

  const membersBySectionId = new Map<SectionId, ReadingLayoutPlacement[]>();
  const freePlacements: ReadingLayoutPlacement[] = [];
  for (const placement of input.placements) {
    if (
      placement.sectionId &&
      sectionById.has(placement.sectionId)
    ) {
      const members = membersBySectionId.get(placement.sectionId) ?? [];
      members.push(placement);
      membersBySectionId.set(placement.sectionId, members);
    } else {
      freePlacements.push(placement);
    }
  }

  for (const section of input.sections) {
    const members = membersBySectionId.get(section.id);
    if (!members || members.length === 0) continue;
    const id = `section:${section.id}`;
    const group: LayoutGroup = {
      id,
      kind: "section",
      width: section.width,
      height: section.height,
      placementIds: members.map((item) => item.id),
      objectIds: members.map((item) => item.objectId),
      types: members.map((item) => item.objectType),
      title: section.title ?? "",
    };
    groups.set(id, group);
    for (const member of members) {
      groupByPlacementId.set(member.id, id);
      groupByObjectId.set(member.objectId, id);
    }
  }

  for (const placement of freePlacements) {
    const id = `placement:${placement.id}`;
    const group: LayoutGroup = {
      id,
      kind: "placement",
      width: placement.width,
      height: placement.height,
      placementIds: [placement.id],
      objectIds: [placement.objectId],
      types: [placement.objectType],
      title: placement.title ?? "",
    };
    groups.set(id, group);
    groupByPlacementId.set(placement.id, id);
    groupByObjectId.set(placement.objectId, id);
  }

  const rootGroupId = groupByPlacementId.get(input.rootPlacementId);
  if (!rootGroupId) return null;

  const adjacency = new Map<string, Array<{ to: string; weight: number }>>();
  for (const groupId of groups.keys()) adjacency.set(groupId, []);
  const seenEdges = new Set<string>();
  for (const relation of input.relations) {
    const source = groupByObjectId.get(relation.sourceObjectId);
    const target = groupByObjectId.get(relation.targetObjectId);
    if (!source || !target || source === target) continue;
    const key = source < target ? `${source}\0${target}` : `${target}\0${source}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);
    const weight = RELATION_WEIGHT[relation.type] ?? 1;
    adjacency.get(source)!.push({ to: target, weight });
    adjacency.get(target)!.push({ to: source, weight });
  }

  // Dijkstra over the small group graph (weights 1-2).
  const distance = new Map<string, number>();
  for (const groupId of groups.keys()) {
    distance.set(groupId, Number.POSITIVE_INFINITY);
  }
  distance.set(rootGroupId, 0);
  const unvisited = new Set(groups.keys());
  while (unvisited.size > 0) {
    let current: string | null = null;
    let currentDistance = Number.POSITIVE_INFINITY;
    for (const groupId of unvisited) {
      const value = distance.get(groupId)!;
      if (value < currentDistance) {
        current = groupId;
        currentDistance = value;
      }
    }
    if (!current || !Number.isFinite(currentDistance)) break;
    unvisited.delete(current);
    for (const neighbor of adjacency.get(current) ?? []) {
      const nextDistance = currentDistance + neighbor.weight;
      if (nextDistance < (distance.get(neighbor.to) ?? Number.POSITIVE_INFINITY)) {
        distance.set(neighbor.to, nextDistance);
      }
    }
  }

  const finiteDistances = [...distance.values()].filter(Number.isFinite);
  const maxFiniteDistance =
    finiteDistances.length > 0 ? Math.max(...finiteDistances) : 0;
  const layers = new Map<number, LayoutGroup[]>();
  for (const group of groups.values()) {
    const value = distance.get(group.id) ?? Number.POSITIVE_INFINITY;
    const layer = Number.isFinite(value)
      ? value
      : maxFiniteDistance + 1;
    const list = layers.get(layer) ?? [];
    list.push(group);
    layers.set(layer, list);
  }
  for (const list of layers.values()) {
    list.sort(
      (a, b) =>
        groupRank(a) - groupRank(b) ||
        a.title.localeCompare(b.title) ||
        a.id.localeCompare(b.id),
    );
  }

  const rootGroup = groups.get(rootGroupId)!;
  const rootCenterY = rootGroup.height / 2;
  const gap = input.gap ?? DEFAULT_GAP;
  const layerGap = input.layerGap ?? DEFAULT_LAYER_GAP;
  const maxColumnHeight = input.maxColumnHeight;
  const layerNumbers = [...layers.keys()].sort((a, b) => a - b);

  function wrapLayer(layer: number, layerGroups: LayoutGroup[]): LayoutGroup[][] {
    if (layer === 0 || !maxColumnHeight || maxColumnHeight <= 0) {
      return [layerGroups];
    }
    const totalHeight =
      layerGroups.reduce((sum, group) => sum + group.height, 0) +
      gap * Math.max(0, layerGroups.length - 1);
    if (totalHeight <= maxColumnHeight) return [layerGroups];

    const chunks: LayoutGroup[][] = [];
    let current: LayoutGroup[] = [];
    let currentHeight = 0;
    for (const group of layerGroups) {
      const nextHeight =
        current.length === 0 ? group.height : currentHeight + gap + group.height;
      if (current.length > 0 && nextHeight > maxColumnHeight) {
        chunks.push(current);
        current = [group];
        currentHeight = group.height;
      } else {
        current.push(group);
        currentHeight = nextHeight;
      }
    }
    if (current.length > 0) chunks.push(current);
    return chunks;
  }

  const groupPositions = new Map<string, Point>();
  let cursorX = 0;
  for (const layer of layerNumbers) {
    const chunks = wrapLayer(layer, layers.get(layer)!);
    for (const chunk of chunks) {
      const chunkWidth = Math.max(...chunk.map((group) => group.width));
      const totalHeight =
        chunk.reduce((sum, group) => sum + group.height, 0) +
        gap * Math.max(0, chunk.length - 1);
      let cursorY = rootCenterY - totalHeight / 2;
      for (const group of chunk) {
        groupPositions.set(group.id, { x: cursorX, y: cursorY });
        cursorY += group.height + gap;
      }
      cursorX += chunkWidth + layerGap;
    }
  }

  const freePositions = new Map<string, Point>();
  const sectionPositions = new Map<string, Point>();
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const group of groups.values()) {
    const position = groupPositions.get(group.id)!;
    minX = Math.min(minX, position.x);
    minY = Math.min(minY, position.y);
    maxX = Math.max(maxX, position.x + group.width);
    maxY = Math.max(maxY, position.y + group.height);
    if (group.kind === "section") {
      sectionPositions.set(group.id.slice("section:".length), position);
    } else {
      const placementId = group.placementIds[0];
      if (placementId) freePositions.set(placementId, position);
    }
  }

  return {
    placements: freePositions,
    sections: sectionPositions,
    rootPlacementId: input.rootPlacementId,
    bounds: {
      x: minX,
      y: minY,
      width: Math.max(0, maxX - minX),
      height: Math.max(0, maxY - minY),
    },
  };
}
