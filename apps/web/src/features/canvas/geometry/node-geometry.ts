import type { Node } from "@xyflow/react";
import type { Rect } from "../routing/types";

/**
 * Authoritative on-canvas size for a React Flow node.
 *
 * Prefer explicit projected/persisted `style` and RF `width`/`height` over
 * `measured`. After NodeResizer, `measured` often lags and would otherwise
 * keep routing / collision on the pre-resize box.
 */
export function resolveNodeSize(node: Node): {
  width: number;
  height: number;
} | null {
  const styleWidth =
    typeof node.style?.width === "number" ? node.style.width : undefined;
  const styleHeight =
    typeof node.style?.height === "number" ? node.style.height : undefined;

  const width =
    styleWidth ?? node.width ?? node.measured?.width ?? node.initialWidth;
  const height =
    styleHeight ??
    node.height ??
    node.measured?.height ??
    node.initialHeight;

  if (width == null || height == null || width <= 0 || height <= 0) {
    return null;
  }
  return { width, height };
}

/** Resolve the on-canvas axis-aligned box for a React Flow node. */
export function nodeRect(node: Node): Rect | null {
  const size = resolveNodeSize(node);
  if (!size) return null;

  return {
    x: node.position.x,
    y: node.position.y,
    width: size.width,
    height: size.height,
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
