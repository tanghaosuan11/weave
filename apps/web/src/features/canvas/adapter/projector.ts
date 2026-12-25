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
  DEFAULT_CARD_HEIGHT,
  activeObjectAnnotations,
  resolveCardHeightMode,
  resolveObjectDetails,
} from "@thinking/core";
import { Position, type Edge, type Node } from "@xyflow/react";
import {
  computeSectionRelationSummaries,
  emptySectionRelationSummary,
  type SectionRelationSummary,
} from "../presentation/section-relations";
import { shortLabel } from "../../knowledge/card-summary";
import { cachedCardHeight } from "./card-size-cache";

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

/**
 * Aggregate relation counts for every object in one pass over relations.
 * Counting each relation once for both endpoints avoids O(cards × relations)
 * work when a board grows.
 */
function relationStatsByObject(
  relations: Relation[],
): Map<ObjectId, CardRelationStats> {
  const stats = new Map<ObjectId, CardRelationStats>();
  const count = (objectId: ObjectId, type: Relation["type"]) => {
    let entry = stats.get(objectId);
    if (!entry) {
      entry = { supporting: 0, contradicting: 0, related: 0 };
      stats.set(objectId, entry);
    }
    if (type === "supports") entry.supporting += 1;
    else if (type === "contradicts") entry.contradicting += 1;
    else entry.related += 1;
  };
  for (const relation of relations) {
    count(relation.sourceObjectId, relation.type);
    if (relation.targetObjectId !== relation.sourceObjectId) {
      count(relation.targetObjectId, relation.type);
    }
  }
  return stats;
}

/**
 * Pre-measure handles let viewport culling skip offscreen cards on the very
 * first render instead of mounting the whole board once to discover handles.
 * Visible cards overwrite these with DOM-measured bounds as soon as they mount.
 */
function knowledgeCardHandles(
  width: number,
  height: number,
): NonNullable<Node["handles"]> {
  const handleSize = 10;
  const y = Math.max(0, height / 2 - handleSize / 2);
  return [
    {
      id: "s-right",
      type: "source",
      position: Position.Right,
      x: width - 4,
      y,
      width: handleSize,
      height: handleSize,
    },
    {
      id: "t-right",
      type: "target",
      position: Position.Right,
      x: width - 4,
      y,
      width: handleSize,
      height: handleSize,
    },
    {
      id: "s-left",
      type: "source",
      position: Position.Left,
      x: -6,
      y,
      width: handleSize,
      height: handleSize,
    },
    {
      id: "t-left",
      type: "target",
      position: Position.Left,
      x: -6,
      y,
      width: handleSize,
      height: handleSize,
    },
  ];
}

export function projectBoard(snapshot: BoardSnapshot): CanvasProjection {
  const collapsedSections = new Set(
    snapshot.sections.filter((s) => s.collapsed).map((s) => s.id),
  );
  const sectionSummaries = computeSectionRelationSummaries(snapshot);
  const statsByObject = relationStatsByObject(snapshot.relations);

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
        initialWidth: section.width,
        initialHeight: section.height,
        // Sections have no handles; explicit empty bounds avoid the initial
        // full-board render forced by missing handleBounds.
        handles: [],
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
      const cachedHeight =
        height === undefined
          ? cachedCardHeight(object.id, object.revision, width)
          : undefined;
      const initialHeight =
        height ??
        cachedHeight ??
        (placement.height > 0 ? placement.height : DEFAULT_CARD_HEIGHT);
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
          relationStats: statsByObject.get(object.id) ?? {
            supporting: 0,
            contradicting: 0,
            related: 0,
          },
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
        initialHeight,
        handles: knowledgeCardHandles(width, initialHeight),
        draggable: true,
        selectable: true,
      };
    });

  const placementByObjectId = new Map<
    ObjectId,
    BoardSnapshot["placements"][number]["placement"]
  >();
  for (const item of snapshot.placements) {
    placementByObjectId.set(item.placement.objectId, item.placement);
  }

  const edges: CanvasProjection["edges"] = [];
  for (const relation of snapshot.relations) {
    const sourcePlacement = placementByObjectId.get(relation.sourceObjectId);
    const targetPlacement = placementByObjectId.get(relation.targetObjectId);
    if (!sourcePlacement || !targetPlacement) continue;
    if (
      (sourcePlacement.sectionId &&
        collapsedSections.has(sourcePlacement.sectionId)) ||
      (targetPlacement.sectionId &&
        collapsedSections.has(targetPlacement.sectionId))
    ) {
      continue;
    }
    edges.push({
      id: `relation:${relation.id}`,
      source: sourcePlacement.id,
      target: targetPlacement.id,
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
