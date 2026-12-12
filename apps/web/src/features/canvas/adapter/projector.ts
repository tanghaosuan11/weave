import type {
  BoardSnapshot,
  PlacementId,
  Point,
  RelationType,
  RelationReviewStatus,
  KnowledgeObjectType,
  KnowledgeObjectDetails,
  Size,
  SectionId,
  RelationId,
  ObjectId,
  Relation,
} from "@thinking/core";
import { resolveObjectDetails } from "@thinking/core";
import type { Edge, Node } from "@xyflow/react";

export type CanvasNodeType = "knowledge" | "section";

export interface CardRelationStats {
  supporting: number;
  contradicting: number;
  related: number;
}

export interface KnowledgeNodeData extends Record<string, unknown> {
  placementId: PlacementId;
  objectId: ObjectId;
  objectType: KnowledgeObjectType;
  objectRevision: string;
  placementRevision: string;
  title: string;
  /** Full Markdown body — card is always a Live Preview editor. */
  body: string;
  details: KnowledgeObjectDetails;
  relationStats: CardRelationStats;
  collapsed: boolean;
}

export interface SectionNodeData extends Record<string, unknown> {
  sectionId: SectionId;
  title: string;
  color: string | null;
  collapsed: boolean;
}

export interface RelationEdgeData extends Record<string, unknown> {
  relationId: RelationId;
  relationType: RelationType;
  reviewStatus: RelationReviewStatus;
  statement?: string;
}

export interface CanvasTransientState {
  positions: Record<string, Point | undefined>;
  sizes: Record<string, Size | undefined>;
  sectionPositions: Record<string, Point | undefined>;
}

export interface CanvasProjection {
  nodes: Array<Node<KnowledgeNodeData | SectionNodeData, CanvasNodeType>>;
  edges: Array<Edge<RelationEdgeData>>;
}

function relationStatsForObject(
  objectId: ObjectId,
  relations: Relation[],
): CardRelationStats {
  let supporting = 0;
  let contradicting = 0;
  let related = 0;
  for (const relation of relations) {
    if (
      relation.sourceObjectId !== objectId &&
      relation.targetObjectId !== objectId
    ) {
      continue;
    }
    if (relation.type === "supports") supporting += 1;
    else if (relation.type === "contradicts") contradicting += 1;
    else related += 1;
  }
  return { supporting, contradicting, related };
}

export function projectBoard(
  snapshot: BoardSnapshot,
  transient?: CanvasTransientState,
): CanvasProjection {
  const collapsedSections = new Set(
    snapshot.sections.filter((s) => s.collapsed).map((s) => s.id),
  );

  const sectionNodes: CanvasProjection["nodes"] = snapshot.sections.map(
    (section) => {
      const pos = transient?.sectionPositions[section.id];
      return {
        id: `section:${section.id}`,
        type: "section" as const,
        position: { x: pos?.x ?? section.x, y: pos?.y ?? section.y },
        data: {
          sectionId: section.id,
          title: section.title,
          color: section.color,
          collapsed: section.collapsed,
        },
        style: {
          width: section.width,
          height: section.height,
          zIndex: 0,
        },
        draggable: true,
        selectable: true,
      };
    },
  );

  const knowledgeNodes: CanvasProjection["nodes"] = snapshot.placements
    .filter((item) => {
      if (!item.placement.sectionId) return true;
      return !collapsedSections.has(item.placement.sectionId);
    })
    .map(({ placement, object }) => {
      const pos = transient?.positions[placement.id];
      const size = transient?.sizes[placement.id];
      return {
        id: placement.id,
        type: "knowledge" as const,
        position: { x: pos?.x ?? placement.x, y: pos?.y ?? placement.y },
        data: {
          placementId: placement.id,
          objectId: object.id,
          objectType: object.type,
          objectRevision: object.revision,
          placementRevision: placement.revision,
          title: object.title,
          body: object.body.text,
          details: resolveObjectDetails(object.type, object.details),
          relationStats: relationStatsForObject(object.id, snapshot.relations),
          collapsed: placement.collapsed,
        },
        // RF12: do not set style.height — fixed/auto height breaks dynamic
        // measurement and edge anchors. Width is placement-owned; height is measured.
        style: {
          width: size?.width ?? placement.width,
          zIndex: placement.zIndex || 1,
        },
        initialWidth: size?.width ?? placement.width,
        initialHeight: size?.height ?? placement.height,
        draggable: true,
        selectable: true,
      };
    });

  const placementByObjectId = new Map(
    snapshot.placements.map((item) => [
      item.placement.objectId,
      item.placement.id,
    ]),
  );

  const edges: CanvasProjection["edges"] = [];
  for (const relation of snapshot.relations) {
    const source = placementByObjectId.get(relation.sourceObjectId);
    const target = placementByObjectId.get(relation.targetObjectId);
    if (!source || !target) continue;
    const sourceItem = snapshot.placements.find(
      (p) => p.placement.id === source,
    );
    const targetItem = snapshot.placements.find(
      (p) => p.placement.id === target,
    );
    if (
      (sourceItem?.placement.sectionId &&
        collapsedSections.has(sourceItem.placement.sectionId)) ||
      (targetItem?.placement.sectionId &&
        collapsedSections.has(targetItem.placement.sectionId))
    ) {
      continue;
    }
    edges.push({
      id: `relation:${relation.id}`,
      source,
      target,
      type: "relation",
      data: {
        relationId: relation.id,
        relationType: relation.type,
        reviewStatus: relation.reviewStatus,
        ...(relation.statement !== undefined
          ? { statement: relation.statement }
          : {}),
      },
      label: relation.type.replace("_", " "),
    });
  }

  return {
    nodes: [...sectionNodes, ...knowledgeNodes],
    edges,
  };
}
