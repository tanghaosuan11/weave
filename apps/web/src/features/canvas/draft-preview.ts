import {
  DEFAULT_CARD_HEIGHT,
  DEFAULT_CARD_WIDTH,
  findPlacementPosition,
  resolveObjectDetails,
  type AIProposalRecord,
  type BoardSnapshot,
  type KnowledgeObjectDetails,
  type KnowledgeObjectType,
  type Point,
  type RelationType,
} from "@thinking/core";
import type { Edge, Node } from "@xyflow/react";
import type {
  DraftObjectChange,
  DraftRelationChange,
} from "./adapter/projector";

export interface DraftKnowledgeNodeData extends Record<string, unknown> {
  draftOpId: string;
  objectType: KnowledgeObjectType;
  title: string;
  body: string;
  details: KnowledgeObjectDetails;
}

export interface DraftSectionNodeData extends Record<string, unknown> {
  draftOpId: string;
  title: string;
  color: string | null;
}

export interface DraftRelationEdgeData extends Record<string, unknown> {
  draftOpId: string;
  relationType: RelationType;
  statement?: string;
}

export type DraftNode =
  | Node<DraftKnowledgeNodeData, "draftKnowledge">
  | Node<DraftSectionNodeData, "draftSection">;

export interface DraftPreviewProjection {
  nodes: DraftNode[];
  edges: Array<Edge<DraftRelationEdgeData>>;
  /** Keyed by existing placement id. */
  objectChanges: Record<string, DraftObjectChange>;
  /** Keyed by existing relation id. */
  relationChanges: Record<string, DraftRelationChange>;
  pendingOperationIds: string[];
}

function rectFrom(
  placement: BoardSnapshot["placements"][number]["placement"],
) {
  return {
    x: placement.x,
    y: placement.y,
    width: placement.width,
    height: placement.height,
  };
}

function sectionRect(section: BoardSnapshot["sections"][number]) {
  return {
    x: section.x,
    y: section.y,
    width: section.width,
    height: section.height,
  };
}

/**
 * Build a display-only projection for a pending proposal.
 *
 * It never mutates the board snapshot and never enters official routing or
 * context. Existing objects receive change metadata; new objects, sections and
 * relations are rendered as dashed candidates.
 */
export function buildDraftPreview(
  proposal: AIProposalRecord,
  snapshot: BoardSnapshot,
): DraftPreviewProjection {
  const pendingIds = new Set(
    proposal.operationStates
      .filter((state) => state.status === "pending")
      .map((state) => state.opId),
  );
  const operations = proposal.draft.operations.filter((op) =>
    pendingIds.has(op.opId),
  );

  const nodes: DraftNode[] = [];
  const edges: Array<Edge<DraftRelationEdgeData>> = [];
  const objectChanges: Record<string, DraftObjectChange> = {};
  const relationChanges: Record<string, DraftRelationChange> = {};
  const placementByObjectId = new Map(
    snapshot.placements.map(({ placement, object }) => [
      object.id,
      placement,
    ]),
  );
  const occupied = [
    ...snapshot.placements.map(({ placement }) => rectFrom(placement)),
    ...snapshot.sections.map(sectionRect),
  ];
  const draftNodeByRef = new Map<string, string>();
  const appliedNodeByRef = new Map<string, string>();
  for (const state of proposal.operationStates) {
    const resolvedObjectId =
      state.resolvedObjectId ?? state.resolvedEntityId;
    if (state.status !== "applied" || !resolvedObjectId) continue;
    const op = proposal.draft.operations.find(
      (item) => item.opId === state.opId,
    );
    if (op?.type !== "create_object") continue;
    const placement = placementByObjectId.get(resolvedObjectId);
    if (placement) appliedNodeByRef.set(op.ref, placement.id);
  }

  const placeByNewRef = new Map<
    string,
    Extract<
      (typeof operations)[number],
      { type: "place_object" }
    >
  >();
  for (const op of operations) {
    if (op.type === "place_object" && op.object.kind === "new") {
      placeByNewRef.set(op.object.ref, op);
    }
  }

  let draftIndex = 0;
  for (const op of operations) {
    if (op.type !== "create_object") continue;
    const place = placeByNewRef.get(op.ref);
    const size = place?.size ?? {
      width: DEFAULT_CARD_WIDTH,
      height: DEFAULT_CARD_HEIGHT,
    };
    const position: Point =
      place?.position ??
      findPlacementPosition({
        preferredPosition: {
          x: 120 + draftIndex * 48,
          y: 120 + draftIndex * 48,
        },
        size,
        existingRects: occupied,
      });
    const id = `draft-object:${op.opId}`;
    draftNodeByRef.set(op.ref, id);
    occupied.push({ ...position, ...size });
    nodes.push({
      id,
      type: "draftKnowledge",
      position,
      style: { width: size.width, height: size.height, zIndex: 8 },
      data: {
        draftOpId: op.opId,
        objectType: op.object.type,
        title: op.object.title,
        body: op.object.body,
        details: resolveObjectDetails(
          op.object.type,
          op.object.details,
        ),
      },
      draggable: false,
      selectable: false,
      connectable: false,
    });
    draftIndex += 1;
  }

  for (const op of operations) {
    if (op.type === "create_section") {
      const size = { width: 480, height: 320 };
      const position = findPlacementPosition({
        preferredPosition: { x: 80, y: 80 },
        size,
        existingRects: occupied,
      });
      occupied.push({ ...position, ...size });
      nodes.push({
        id: `draft-section:${op.opId}`,
        type: "draftSection",
        position,
        style: { ...size, zIndex: 2 },
        data: {
          draftOpId: op.opId,
          title: op.title,
          color: op.color ?? null,
        },
        draggable: false,
        selectable: false,
        connectable: false,
      });
      continue;
    }

    if (op.type === "create_relation") {
      const source =
        op.source.kind === "existing"
          ? placementByObjectId.get(op.source.objectId)?.id
          : (draftNodeByRef.get(op.source.ref) ??
            appliedNodeByRef.get(op.source.ref));
      const target =
        op.target.kind === "existing"
          ? placementByObjectId.get(op.target.objectId)?.id
          : (draftNodeByRef.get(op.target.ref) ??
            appliedNodeByRef.get(op.target.ref));
      if (!source || !target) continue;
      edges.push({
        id: `draft-relation:${op.opId}`,
        source,
        target,
        type: "draftRelation",
        data: {
          draftOpId: op.opId,
          relationType: op.relationType,
          ...(op.statement ? { statement: op.statement } : {}),
        },
      });
      continue;
    }

    if (op.type === "update_object") {
      const placement = placementByObjectId.get(op.target.objectId);
      if (placement) {
        objectChanges[placement.id] = {
          kind: "update",
          fields: Object.keys(op.patch),
        };
      }
      continue;
    }

    if (op.type === "append_object_annotation") {
      const placement = placementByObjectId.get(op.target.objectId);
      if (placement) {
        objectChanges[placement.id] = {
          kind: "annotation",
          text: op.text,
        };
      }
      continue;
    }

    if (op.type === "reclassify_object") {
      const placement = placementByObjectId.get(op.target.objectId);
      if (placement) {
        objectChanges[placement.id] = {
          kind: "reclassify",
          nextType: op.targetType,
        };
      }
      continue;
    }

    if (op.type === "place_object" && op.object.kind === "existing") {
      const placement = placementByObjectId.get(op.object.objectId);
      if (placement) {
        objectChanges[placement.id] = { kind: "place" };
      }
      continue;
    }

    if (op.type === "update_relation") {
      const relation = snapshot.relations.find(
        (item) => item.id === op.target.relationId,
      );
      if (relation) {
        relationChanges[relation.id] = {
          kind: "update",
          fields: Object.keys(op.patch),
        };
      }
    }
  }

  return {
    nodes,
    edges,
    objectChanges,
    relationChanges,
    pendingOperationIds: [...pendingIds],
  };
}
