import type { Node } from "@xyflow/react";
import type {
  CardRelationStats,
  CanvasNodeType,
  KnowledgeNodeData,
  SectionNodeData,
} from "./projector";
import type { SectionRelationSummary } from "../presentation/section-relations";

type CanvasNode = Node<KnowledgeNodeData | SectionNodeData, CanvasNodeType>;

function sameRelationStats(
  a: CardRelationStats,
  b: CardRelationStats,
): boolean {
  return (
    a.supporting === b.supporting &&
    a.contradicting === b.contradicting &&
    a.related === b.related
  );
}

/**
 * Details, annotations and revisit are derived from the object revision, so
 * the revision tuple is the cache key for those nested values. Relation stats
 * live outside the object and are compared explicitly.
 */
function sameKnowledgeData(
  a: KnowledgeNodeData,
  b: KnowledgeNodeData,
): boolean {
  return (
    a.placementId === b.placementId &&
    a.objectId === b.objectId &&
    a.objectType === b.objectType &&
    a.objectRevision === b.objectRevision &&
    a.placementRevision === b.placementRevision &&
    a.title === b.title &&
    a.body === b.body &&
    a.collapsed === b.collapsed &&
    a.heightMode === b.heightMode &&
    a.placementHeight === b.placementHeight &&
    a.sourceCount === b.sourceCount &&
    sameRelationStats(a.relationStats, b.relationStats)
  );
}

function sameSectionSummary(
  a: SectionRelationSummary,
  b: SectionRelationSummary,
): boolean {
  if (
    a.cardCount !== b.cardCount ||
    a.internalTotal !== b.internalTotal ||
    a.boundaryTotal !== b.boundaryTotal ||
    a.boundaryRegionCount !== b.boundaryRegionCount
  ) {
    return false;
  }
  const types = Object.keys(a.internal) as Array<
    keyof SectionRelationSummary["internal"]
  >;
  return types.every(
    (type) =>
      a.internal[type] === b.internal[type] &&
      a.boundary[type] === b.boundary[type],
  );
}

function sameSectionData(a: SectionNodeData, b: SectionNodeData): boolean {
  return (
    a.sectionId === b.sectionId &&
    a.sectionRevision === b.sectionRevision &&
    a.title === b.title &&
    a.color === b.color &&
    a.collapsed === b.collapsed &&
    sameSectionSummary(a.relationSummary, b.relationSummary)
  );
}

function isKnowledgeData(
  data: Record<string, unknown>,
): data is KnowledgeNodeData {
  return "objectId" in data && "relationStats" in data;
}

function sameNodeData(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): boolean {
  if (isKnowledgeData(a) && isKnowledgeData(b)) {
    return sameKnowledgeData(a, b);
  }
  if (!isKnowledgeData(a) && !isKnowledgeData(b)) {
    return sameSectionData(
      a as SectionNodeData,
      b as SectionNodeData,
    );
  }
  return false;
}

interface BoxStyle {
  width?: unknown;
  height?: unknown;
  zIndex?: unknown;
}

function boxStyle(node: Node): BoxStyle {
  return (node.style ?? {}) as BoxStyle;
}

/** Snapshot-owned node fields; RF runtime fields are deliberately excluded. */
function sameProjectedFields(prev: Node, projected: CanvasNode): boolean {
  if (
    prev.type !== projected.type ||
    prev.position.x !== projected.position.x ||
    prev.position.y !== projected.position.y ||
    prev.draggable !== projected.draggable ||
    prev.selectable !== projected.selectable ||
    prev.initialWidth !== projected.initialWidth ||
    prev.initialHeight !== projected.initialHeight
  ) {
    return false;
  }
  const a = boxStyle(prev);
  const b = boxStyle(projected);
  return a.width === b.width && a.height === b.height && a.zIndex === b.zIndex;
}

function dimension(
  node: Node,
  key: "width" | "height",
): number | undefined {
  const live = node[key];
  if (typeof live === "number") return live;
  const measured = node.measured?.[key];
  if (typeof measured === "number") return measured;
  const style = boxStyle(node)[key];
  return typeof style === "number" ? style : undefined;
}

function withoutHandles<T extends Node>(node: T): T {
  if (!("handles" in node)) return node;
  const { handles: _handles, ...rest } = node;
  return rest as T;
}

function mergeLiveResize(
  prev: Node,
  projected: CanvasNode,
  data: KnowledgeNodeData | SectionNodeData,
): CanvasNode {
  const width = dimension(prev, "width");
  const height = dimension(prev, "height");
  const merged: CanvasNode = {
    ...projected,
    data,
    selected: prev.selected,
    dragging: prev.dragging,
    ...(typeof prev.resizing === "boolean" ? { resizing: prev.resizing } : {}),
    position: prev.position,
    ...(width != null ? { width } : {}),
    ...(height != null ? { height } : {}),
    style: {
      ...projected.style,
      ...(width != null ? { width } : {}),
      ...(height != null ? { height } : {}),
    },
    ...(prev.measured ? { measured: prev.measured } : {}),
  };
  return prev.measured ? (withoutHandles(merged) as CanvasNode) : merged;
}

function mergeProjected(
  prev: Node,
  projected: CanvasNode,
  data: KnowledgeNodeData | SectionNodeData,
): CanvasNode {
  const style = boxStyle(projected);
  const nextWidth =
    typeof projected.width === "number"
      ? projected.width
      : typeof style.width === "number"
        ? style.width
        : undefined;
  const nextHeight =
    typeof projected.height === "number"
      ? projected.height
      : typeof style.height === "number"
        ? style.height
        : undefined;
  const measured = prev.measured;
  const measuredWidth = measured?.width;
  const measuredHeight = measured?.height;
  const measuredMatches =
    measuredWidth != null &&
    measuredHeight != null &&
    (nextWidth == null || Math.abs(measuredWidth - nextWidth) <= 1) &&
    (nextHeight == null || Math.abs(measuredHeight - nextHeight) <= 1);
  const merged: CanvasNode = {
    ...projected,
    data,
    selected: prev.selected,
    dragging: prev.dragging,
    ...(typeof prev.resizing === "boolean" ? { resizing: prev.resizing } : {}),
    // Keep measured only when it still matches the projected box — otherwise
    // stale dimensions would feed edge anchors and collision.
    ...(measuredMatches ? { measured } : {}),
  };
  return prev.measured ? (withoutHandles(merged) as CanvasNode) : merged;
}

/**
 * Reconcile a fresh projection with the controlled React Flow node list.
 *
 * Unchanged nodes keep their exact object reference, so React Flow and the
 * card/edge memo boundaries do not see a board-wide update when one placement
 * (or one snapshot field) changes. While a card is actively resized, its live
 * geometry wins over the older snapshot box.
 */
export function reconcileProjectedNodes(
  previous: Node[],
  projected: CanvasNode[],
  activeResizeId: string | null,
): Node[] {
  const prevById = new Map(previous.map((node) => [node.id, node]));
  let changed = previous.length !== projected.length;

  const next = projected.map((node, index) => {
    const prev = prevById.get(node.id);
    if (!prev) {
      changed = true;
      return node;
    }

    const data: KnowledgeNodeData | SectionNodeData = sameNodeData(
      prev.data,
      node.data,
    )
      ? (prev.data as KnowledgeNodeData | SectionNodeData)
      : node.data;
    if (data === prev.data && sameProjectedFields(prev, node)) {
      // Preserve array identity when every node stays in place.
      if (previous[index] !== prev) changed = true;
      return prev;
    }

    changed = true;
    return activeResizeId === node.id
      ? mergeLiveResize(prev, node, data)
      : mergeProjected(prev, node, data);
  });

  return changed ? next : previous;
}
