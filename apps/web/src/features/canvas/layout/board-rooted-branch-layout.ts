import type { RelationType } from "@thinking/core";
import type { Rect } from "../routing/types";
import {
  computeRelationPresentation,
  type PresentationEdge,
} from "../presentation/relation-visibility";
import type { BoardRelationLayoutInput } from "./board-relation-layout";
import type { RelationLayoutCard } from "./relation-layout";
import {
  planRootedBranchLayout,
  type RootedBranchEdge,
  type RootedBranchLayoutResult,
} from "./rooted-branch-layout";

export interface BoardRootedBranchLayoutInput {
  placements: BoardRelationLayoutInput["placements"];
  relations: BoardRelationLayoutInput["relations"];
  sections: BoardRelationLayoutInput["sections"];
  rootPlacementId: string;
  focusDepth: 1 | 2;
  enabledRelationTypes: RelationType[];
  gap?: number;
  layerGap?: number;
  branchGap?: number;
  obstacleGap?: number;
}

/**
 * Build a rooted semantic branch plan for the current Focus subgraph.
 *
 * The focus root must be a free-canvas card. Only cards inside the current
 * Focus depth (traversing enabled relation types) and free of section
 * containment move; other placements and sections are stationary obstacles.
 */
export function planBoardRootedBranchLayout(
  input: BoardRootedBranchLayoutInput,
): RootedBranchLayoutResult | null {
  const placementById = new Map(
    input.placements.map((item) => [item.placement.id, item.placement]),
  );
  const root = placementById.get(input.rootPlacementId);
  if (!root || root.sectionId !== null) return null;

  const placementByObjectId = new Map(
    input.placements.map((item) => [
      item.placement.objectId,
      item.placement.id,
    ]),
  );
  const presentationEdges: PresentationEdge[] = [];
  for (const relation of input.relations) {
    const source = placementByObjectId.get(relation.sourceObjectId);
    const target = placementByObjectId.get(relation.targetObjectId);
    if (!source || !target || source === target) continue;
    presentationEdges.push({
      id: `${source}:${target}:${relation.type}`,
      source,
      target,
      relationType: relation.type,
    });
  }

  const presentation = computeRelationPresentation(presentationEdges, {
    mode: "focus",
    focusPlacementId: input.rootPlacementId,
    focusDepth: input.focusDepth,
    enabledTypes: input.enabledRelationTypes,
  });
  const enabled = new Set(input.enabledRelationTypes);
  const eligibleIds = new Set(
    [...presentation.focusNodeIds].filter((id) => {
      const placement = placementById.get(id);
      return placement && placement.sectionId === null;
    }),
  );
  if (!eligibleIds.has(input.rootPlacementId) || eligibleIds.size < 2) {
    return null;
  }

  const cards: RelationLayoutCard[] = [];
  for (const item of input.placements) {
    if (!eligibleIds.has(item.placement.id)) continue;
    cards.push({
      id: item.placement.id,
      x: item.placement.x,
      y: item.placement.y,
      width: item.placement.width,
      height: item.placement.height,
    });
  }

  const edges: RootedBranchEdge[] = [];
  for (const relation of input.relations) {
    if (!enabled.has(relation.type)) continue;
    const source = placementByObjectId.get(relation.sourceObjectId);
    const target = placementByObjectId.get(relation.targetObjectId);
    if (!source || !target) continue;
    if (!eligibleIds.has(source) || !eligibleIds.has(target)) continue;
    if (source === target) continue;
    edges.push({
      source,
      target,
      relationType: relation.type,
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

  return planRootedBranchLayout({
    rootId: input.rootPlacementId,
    cards,
    edges,
    obstacles,
    gap: input.gap,
    layerGap: input.layerGap,
    branchGap: input.branchGap,
    obstacleGap: input.obstacleGap,
  });
}
