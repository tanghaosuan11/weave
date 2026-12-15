import type { RelationType, SectionId } from "@thinking/core";
import type { Point, Rect } from "../routing/types";
import { isDirectedRelation } from "../../knowledge/object-type-meta";
import {
  planRelationLayout,
  type RelationLayoutCard,
  type RelationLayoutEdge,
  type RelationLayoutMode,
} from "./relation-layout";

export interface BoardRelationLayoutInput {
  placements: Array<{
    placement: {
      id: string;
      objectId: string;
      sectionId: SectionId | null;
      x: number;
      y: number;
      width: number;
      height: number;
    };
  }>;
  relations: Array<{
    sourceObjectId: string;
    targetObjectId: string;
    type: RelationType;
  }>;
  sections: Array<{
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }>;
  selectedPlacementIds: string[];
  mode: RelationLayoutMode;
  /** Optional semantic rank per placement; lower ranks flow first. */
  rankByPlacementId?: Readonly<Record<string, number>>;
  gap?: number;
  layerGap?: number;
  obstacleGap?: number;
}

/** Free selected cards eligible for relation-aware layout. */
export function layoutEligiblePlacementIds(
  placements: BoardRelationLayoutInput["placements"],
  selectedPlacementIds: string[],
): string[] {
  const selected = new Set(selectedPlacementIds);
  return placements
    .filter(
      (item) =>
        selected.has(item.placement.id) &&
        item.placement.sectionId === null,
    )
    .map((item) => item.placement.id);
}

/**
 * Build a relation-layout plan from board data.
 *
 * Only selected free-canvas cards move. Selected cards inside a section keep
 * their container position, and every unselected card/section is treated as a
 * stationary obstacle. Relations outside the selected subgraph are ignored.
 */
export function planBoardRelationLayout(
  input: BoardRelationLayoutInput,
): Map<string, Point> | null {
  const eligibleIds = new Set(
    layoutEligiblePlacementIds(
      input.placements,
      input.selectedPlacementIds,
    ),
  );
  if (eligibleIds.size < 2) return null;

  const cards: RelationLayoutCard[] = [];
  const placementById = new Map(
    input.placements.map((item) => [item.placement.id, item.placement]),
  );
  for (const id of eligibleIds) {
    const placement = placementById.get(id);
    if (!placement) continue;
    cards.push({
      id: placement.id,
      x: placement.x,
      y: placement.y,
      width: placement.width,
      height: placement.height,
      ...(input.rankByPlacementId?.[placement.id] !== undefined
        ? { rank: input.rankByPlacementId[placement.id] }
        : {}),
    });
  }
  if (cards.length < 2) return null;

  const placementByObjectId = new Map(
    input.placements.map((item) => [
      item.placement.objectId,
      item.placement.id,
    ]),
  );
  const edges: RelationLayoutEdge[] = [];
  for (const relation of input.relations) {
    const source = placementByObjectId.get(relation.sourceObjectId);
    const target = placementByObjectId.get(relation.targetObjectId);
    if (!source || !target) continue;
    if (!eligibleIds.has(source) || !eligibleIds.has(target)) continue;
    if (source === target) continue;
    edges.push({
      source,
      target,
      directed: isDirectedRelation(relation.type),
    });
  }

  const obstacles: Rect[] = [];
  for (const item of input.placements) {
    if (eligibleIds.has(item.placement.id)) continue;
    obstacles.push({
      x: item.placement.x,
      y: item.placement.y,
      width: item.placement.width,
      height: item.placement.height,
    });
  }
  for (const section of input.sections) {
    obstacles.push({
      x: section.x,
      y: section.y,
      width: section.width,
      height: section.height,
    });
  }

  return planRelationLayout({
    mode: input.mode,
    cards,
    edges,
    obstacles,
    gap: input.gap,
    layerGap: input.layerGap,
    obstacleGap: input.obstacleGap,
  });
}
