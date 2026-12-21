import type {
  BoardSnapshot,
  CardHeightMode,
  KnowledgeSource,
  PlacementId,
  RelationType,
  RelationReviewStatus,
  KnowledgeObjectType,
  KnowledgeObjectDetails,
  ObjectAnnotation,
  RevisitCondition,
  SectionId,
  RelationId,
  ObjectId,
  Relation,
} from "@thinking/core";
import {
  activeObjectAnnotations,
  resolveCardHeightMode,
  resolveObjectDetails,
} from "@thinking/core";
import type { Edge, Node } from "@xyflow/react";
import {
  computeSectionRelationSummaries,
  emptySectionRelationSummary,
  type SectionRelationSummary,
} from "../presentation/section-relations";
import { shortLabel } from "../../knowledge/card-summary";

export type CanvasNodeType = "knowledge" | "section";

export interface CardRelationStats {
  supporting: number;
  contradicting: number;
  related: number;
}

export interface DraftObjectChange {
  kind: "update" | "reclassify" | "annotation" | "place";
  fields?: string[];
  nextType?: KnowledgeObjectType;
  text?: string;
}

export interface DraftRelationChange {
  kind: "update";
  fields: string[];
}

export interface KnowledgeNodeData extends Record<string, unknown> {
  placementId: PlacementId;
  objectId: ObjectId;
  objectType: KnowledgeObjectType;
  objectRevision: string;
  placementRevision: string;
  title: string;
  /** Compact display label; full title remains available in tooltip. */
  shortTitle?: string;
  /** Full Markdown body — idle cards use static preview; edit mounts CM. */
  body: string;
  details: KnowledgeObjectDetails;
  annotations: ObjectAnnotation[];
  revisit?: RevisitCondition;
  sourceCount: number;
  relationStats: CardRelationStats;
  collapsed: boolean;
  heightMode: CardHeightMode;
  /** Persisted height — used when heightMode is fixed. */
  placementHeight: number;
  /** Display-only proposal change metadata; never persisted. */
  draftChange?: DraftObjectChange;
}

export interface SectionNodeData extends Record<string, unknown> {
  sectionId: SectionId;
  sectionRevision: string;
  title: string;
  color: string | null;
  collapsed: boolean;
  relationSummary: SectionRelationSummary;
}

export interface RelationEdgeData extends Record<string, unknown> {
  relationId: RelationId;
  relationRevision: string;
  relationType: RelationType;
  reviewStatus: RelationReviewStatus;
  statement?: string;
  sources?: KnowledgeSource[];
  /** Display-only proposal change metadata; never persisted. */
  draftChange?: DraftRelationChange;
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

export function projectBoard(snapshot: BoardSnapshot): CanvasProjection {
  const collapsedSections = new Set(
    snapshot.sections.filter((s) => s.collapsed).map((s) => s.id),
  );
  const sectionSummaries = computeSectionRelationSummaries(snapshot);

  const sectionNodes: CanvasProjection["nodes"] = snapshot.sections.map(
    (section) => {
      return {
        id: `section:${section.id}`,
        type: "section" as const,
        position: { x: section.x, y: section.y },
        data: {
          sectionId: section.id,
          sectionRevision: section.revision,
          title: section.title,
          color: section.color,
          collapsed: section.collapsed,
          relationSummary:
            sectionSummaries.get(section.id) ??
            emptySectionRelationSummary(),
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
      const heightMode = resolveCardHeightMode(placement);
      const width = placement.width;
      // Fixed mode pins persisted height; Auto omits it so RF measures the DOM.
      const height = heightMode === "fixed" ? placement.height : undefined;
      return {
        id: placement.id,
        type: "knowledge" as const,
        position: { x: placement.x, y: placement.y },
        data: {
          placementId: placement.id,
          objectId: object.id,
          objectType: object.type,
          objectRevision: object.revision,
          placementRevision: placement.revision,
          title: object.title,
          shortTitle: shortLabel(object.title),
          body: object.body.text,
          details: resolveObjectDetails(object.type, object.details),
          annotations: activeObjectAnnotations(object),
          revisit: object.revisit,
          sourceCount: object.sources?.length ?? 0,
          relationStats: relationStatsForObject(object.id, snapshot.relations),
          collapsed: placement.collapsed,
          heightMode,
          placementHeight: placement.height,
        },
        style: {
          width,
          ...(height !== undefined ? { height } : {}),
          zIndex: placement.zIndex || 1,
        },
        initialWidth: width,
        ...(height !== undefined ? { initialHeight: height } : {}),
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
        relationRevision: relation.revision,
        relationType: relation.type,
        reviewStatus: relation.reviewStatus,
        ...(relation.statement !== undefined
          ? { statement: relation.statement }
          : {}),
        ...(relation.sources && relation.sources.length > 0
          ? { sources: relation.sources }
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
