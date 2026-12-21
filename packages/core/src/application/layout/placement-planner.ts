import type { Point, Rect, Size } from "../../domain/common/types.js";

export interface PlacementRequest {
  preferredPosition?: Point;
  size: Size;
  existingRects: Rect[];
  gap?: number;
}

function overlaps(a: Rect, b: Rect, gap: number): boolean {
  return !(
    a.x + a.width + gap <= b.x ||
    b.x + b.width + gap <= a.x ||
    a.y + a.height + gap <= b.y ||
    b.y + b.height + gap <= a.y
  );
}

function collides(candidate: Rect, existing: Rect[], gap: number): boolean {
  return existing.some((rect) => overlaps(candidate, rect, gap));
}

/** Smallest axis-aligned translation that clears `gap` against one obstacle. */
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
  for (let index = 1; index < options.length; index += 1) {
    const option = options[index]!;
    const dist = Math.abs(option.x) + Math.abs(option.y);
    if (dist < bestDist) {
      best = option;
      bestDist = dist;
    }
  }
  return best;
}

function nudgeApart(
  start: Point,
  size: { width: number; height: number },
  existing: Rect[],
  gap: number,
): Point | null {
  let position = { ...start };
  for (let round = 0; round < 10; round += 1) {
    const self: Rect = { ...position, ...size };
    let worst: Point | null = null;
    let worstDistance = -1;
    for (const other of existing) {
      const push = minPush(self, other, gap);
      if (!push) continue;
      const distance = Math.abs(push.x) + Math.abs(push.y);
      if (distance > worstDistance) {
        worst = push;
        worstDistance = distance;
      }
    }
    if (!worst) return position;
    position = { x: position.x + worst.x, y: position.y + worst.y };
  }
  const finalRect: Rect = { ...position, ...size };
  return collides(finalRect, existing, gap) ? null : position;
}

/**
 * Deterministic placement search: first try the smallest axis-aligned nudge
 * that clears overlaps (matching drag/drop collision behavior), then fall back
 * to a spiral/grid search only when the local area is boxed in.
 */
export function findPlacementPosition(input: PlacementRequest): Point {
  const gap = input.gap ?? 24;
  const start = input.preferredPosition ?? { x: 80, y: 80 };
  const size = input.size;
  const existing = input.existingRects;

  const first: Rect = { ...start, ...size };
  if (!collides(first, existing, gap)) {
    return start;
  }

  const nudged = nudgeApart(start, size, existing, gap);
  if (nudged) return nudged;

  const step = Math.max(size.width, size.height) + gap;
  for (let ring = 1; ring <= 40; ring += 1) {
    for (let dx = -ring; dx <= ring; dx += 1) {
      for (let dy = -ring; dy <= ring; dy += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const point = {
          x: start.x + dx * step,
          y: start.y + dy * step,
        };
        const rect: Rect = { ...point, ...size };
        if (!collides(rect, existing, gap)) {
          return point;
        }
      }
    }
  }

  return {
    x: start.x + step * 41,
    y: start.y,
  };
}

export const PlacementPlanner = {
  findPosition: findPlacementPosition,
};
