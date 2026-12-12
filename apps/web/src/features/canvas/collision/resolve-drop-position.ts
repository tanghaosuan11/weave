import {
  findPlacementPosition,
  type Point,
  type Rect,
} from "@thinking/core";
import type { BoardSnapshot } from "@thinking/core";
import type { Node } from "@xyflow/react";

/** Soft gap on drop — enough to not stick, not a full card teleport. */
const DEFAULT_GAP = 12;
const MAX_NUDGE_ROUNDS = 10;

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

function overlaps(a: Rect, b: Rect, gap: number): boolean {
  return !(
    a.x + a.width + gap <= b.x ||
    b.x + b.width + gap <= a.x ||
    a.y + a.height + gap <= b.y ||
    b.y + b.height + gap <= a.y
  );
}

/**
 * Smallest axis-aligned translation that clears `gap` against one obstacle.
 * Prefers the direction with the least movement (MTV-style).
 */
function minPush(self: Rect, other: Rect, gap: number): Point | null {
  if (!overlaps(self, other, gap)) return null;

  const pushLeft = self.x + self.width + gap - other.x;
  const pushRight = other.x + other.width + gap - self.x;
  const pushUp = self.y + self.height + gap - other.y;
  const pushDown = other.y + other.height + gap - self.y;

  const options: Point[] = [
    { x: -pushLeft, y: 0 },
    { x: pushRight, y: 0 },
    { x: 0, y: -pushUp },
    { x: 0, y: pushDown },
  ];

  let best = options[0]!;
  let bestDist = Math.abs(best.x) + Math.abs(best.y);
  for (let i = 1; i < options.length; i += 1) {
    const opt = options[i]!;
    const dist = Math.abs(opt.x) + Math.abs(opt.y);
    if (dist < bestDist) {
      best = opt;
      bestDist = dist;
    }
  }
  return best;
}

function nudgeApart(
  start: Point,
  size: { width: number; height: number },
  obstacles: Rect[],
  gap: number,
): Point | null {
  let pos = { ...start };
  for (let round = 0; round < MAX_NUDGE_ROUNDS; round += 1) {
    const self: Rect = { ...pos, ...size };
    let moved = false;
    // Resolve against the worst (largest required) push each round.
    let worst: Point | null = null;
    let worstDist = -1;
    for (const other of obstacles) {
      const push = minPush(self, other, gap);
      if (!push) continue;
      const dist = Math.abs(push.x) + Math.abs(push.y);
      if (dist > worstDist) {
        worst = push;
        worstDist = dist;
      }
    }
    if (!worst) return pos;
    pos = { x: pos.x + worst.x, y: pos.y + worst.y };
    moved = true;
    if (!moved) break;
  }

  const finalRect: Rect = { ...pos, ...size };
  if (obstacles.some((o) => overlaps(finalRect, o, gap))) {
    return null;
  }
  return pos;
}

/**
 * If the dropped card overlaps others (with gap), nudge by the smallest
 * separation. Only fall back to spiral placement when a gentle nudge fails.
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
  const dropped = nodeBox(node, selfFallback);
  const size = { width: dropped.width, height: dropped.height };
  const preferred = { x: node.position.x, y: node.position.y };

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

  const selfAtDrop: Rect = { ...preferred, ...size };
  if (!existingRects.some((o) => overlaps(selfAtDrop, o, gap))) {
    return preferred;
  }

  const nudged = nudgeApart(preferred, size, existingRects, gap);
  if (nudged) return nudged;

  // Crowded / boxed-in — last resort spiral (rare).
  return findPlacementPosition({
    preferredPosition: preferred,
    size,
    existingRects,
    gap,
  });
}
