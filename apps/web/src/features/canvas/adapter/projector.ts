import type {
  BoardSnapshot,
  PlacementId,
  Point,
  RelationType,
  RelationReviewStatus,
  KnowledgeObjectType,
  Size,
  SectionId,
  RelationId,
  ObjectId,
} from "@thinking/core";
import type { Edge, Node } from "@xyflow/react";

export type CanvasNodeType = "knowledge" | "section";

export interface KnowledgeNodeData extends Record<string, unknown> {
  placementId: PlacementId;
  objectId: ObjectId;
  objectType: KnowledgeObjectType;
  title: string;
  preview: string;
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

function excerpt(text: string, max = 160): string {
  const cleaned = text.trim().replace(/\s+/g, " ");
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, max)}…`;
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
          title: object.title,
          preview: excerpt(object.body.text),
          collapsed: placement.collapsed,
        },
        style: {
          width: size?.width ?? placement.width,
          height: size?.height ?? placement.height,
          // Temporary edit expand elevates the card above neighbors.
          zIndex: size ? Math.max(placement.zIndex || 1, 1000) : placement.zIndex || 1,
        },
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
    // Hide edge if either endpoint is hidden by collapsed section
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
