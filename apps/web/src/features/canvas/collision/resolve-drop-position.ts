import {
  findPlacementPosition,
  type Point,
  type Rect,
} from "@thinking/core";
import type { BoardSnapshot } from "@thinking/core";
import type { Node } from "@xyflow/react";

const DEFAULT_GAP = 24;

function nodeBox(node: Node, fallback: Rect): Rect {
  return {
    x: node.position.x,
    y: node.position.y,
    width:
      node.measured?.width ??
      node.width ??
      (typeof node.style?.width === "number" ? node.style.width : fallback.width),
    height:
      node.measured?.height ??
      node.height ??
      (typeof node.style?.height === "number"
        ? node.style.height
        : fallback.height),
  };
}

/**
 * If the dropped card overlaps others (with gap), snap to the nearest free
 * slot via core `findPlacementPosition`. Sections are not hard obstacles —
 * they are containers, not peers.
 */
export function resolveKnowledgeDropPosition(input: {
  node: Node;
  snapshot: BoardSnapshot;
  liveNodes: Node[];
  gap?: number;
}): Point {
  const { node, snapshot, liveNodes } = input;
  const gap = input.gap ?? DEFAULT_GAP;
  const item = snapshot.placements.find((p) => p.placement.id === node.id);
  if (!item) return node.position;

  const collapsed = new Set(
    snapshot.sections.filter((s) => s.collapsed).map((s) => s.id),
  );

  const liveById = new Map(liveNodes.map((n) => [n.id, n]));
  const selfFallback: Rect = {
    x: item.placement.x,
    y: item.placement.y,
    width: item.placement.width,
    height: item.placement.height,
  };
  const size = {
    width: nodeBox(node, selfFallback).width,
    height: nodeBox(node, selfFallback).height,
  };

  const existingRects: Rect[] = [];
  for (const other of snapshot.placements) {
    if (other.placement.id === node.id) continue;
    if (
      other.placement.sectionId &&
      collapsed.has(other.placement.sectionId)
    ) {
      continue;
    }
    const live = liveById.get(other.placement.id);
    const fallback: Rect = {
      x: other.placement.x,
      y: other.placement.y,
      width: other.placement.width,
      height: other.placement.height,
    };
    if (live) {
      existingRects.push(nodeBox(live, fallback));
    } else {
      existingRects.push(fallback);
    }
  }

  return findPlacementPosition({
    preferredPosition: { x: node.position.x, y: node.position.y },
    size,
    existingRects,
    gap,
  });
}
