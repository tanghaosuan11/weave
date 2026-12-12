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

/** Deterministic spiral/grid search for a non-overlapping position. */
export function findPlacementPosition(input: PlacementRequest): Point {
  const gap = input.gap ?? 24;
  const start = input.preferredPosition ?? { x: 80, y: 80 };
  const size = input.size;
  const existing = input.existingRects;

  const first: Rect = { ...start, ...size };
  if (!collides(first, existing, gap)) {
    return start;
  }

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
