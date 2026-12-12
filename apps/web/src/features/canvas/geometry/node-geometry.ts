import type { Node } from "@xyflow/react";
import type { Rect } from "../routing/types";

/** Resolve the on-canvas axis-aligned box for a React Flow node. */
export function nodeRect(node: Node): Rect | null {
  const width =
    node.measured?.width ??
    node.width ??
    (typeof node.style?.width === "number" ? node.style.width : undefined);
  const height =
    node.measured?.height ??
    node.height ??
    (typeof node.style?.height === "number" ? node.style.height : undefined);

  if (width == null || height == null || width <= 0 || height <= 0) {
    return null;
  }

  return {
    x: node.position.x,
    y: node.position.y,
    width,
    height,
  };
}

export interface CanvasGeometry {
  /** Knowledge card rectangles by node id. */
  cards: Map<string, Rect>;
  /** Section rectangles (obstacles only). */
  sections: Map<string, Rect>;
  /** Compact signature for memo / cache invalidation. */
  signature: string;
}

export function collectCanvasGeometry(nodes: Node[]): CanvasGeometry {
  const cards = new Map<string, Rect>();
  const sections = new Map<string, Rect>();
  const parts: string[] = [];

  for (const node of nodes) {
    const rect = nodeRect(node);
    if (!rect) continue;
    if (node.type === "section") {
      sections.set(node.id, rect);
    } else if (node.type === "knowledge") {
      cards.set(node.id, rect);
    } else {
      continue;
    }
    parts.push(
      `${node.id}:${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.width)},${Math.round(rect.height)}`,
    );
  }

  parts.sort();
  return { cards, sections, signature: parts.join("|") };
}

/** Obstacles for routing an edge between `sourceId` and `targetId`. */
export function obstaclesForEdge(
  geometry: CanvasGeometry,
  sourceId: string,
  targetId: string,
): Rect[] {
  const out: Rect[] = [];
  for (const [id, rect] of geometry.cards) {
    if (id === sourceId || id === targetId) continue;
    out.push(rect);
  }
  for (const rect of geometry.sections.values()) {
    out.push(rect);
  }
  return out;
}
