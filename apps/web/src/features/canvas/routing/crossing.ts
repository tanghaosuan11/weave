import type { Point } from "./types";

/**
 * Count proper intersections between two polylines (endpoint touches ignored).
 * Works for mixed ortho/diagonal segments.
 */
export function countPathCrossings(a: Point[], b: Point[]): number {
  if (a.length < 2 || b.length < 2) return 0;
  let count = 0;
  for (let i = 1; i < a.length; i += 1) {
    const a1 = a[i - 1]!;
    const a2 = a[i]!;
    for (let j = 1; j < b.length; j += 1) {
      const b1 = b[j - 1]!;
      const b2 = b[j]!;
      if (segmentsProperlyIntersect(a1, a2, b1, b2)) count += 1;
    }
  }
  return count;
}

export function countCrossingsAgainst(
  path: Point[],
  others: Point[][],
): number {
  let total = 0;
  for (const other of others) {
    total += countPathCrossings(path, other);
  }
  return total;
}

function segmentsProperlyIntersect(
  p1: Point,
  p2: Point,
  p3: Point,
  p4: Point,
): boolean {
  if (
    Math.max(p1.x, p2.x) < Math.min(p3.x, p4.x) ||
    Math.max(p3.x, p4.x) < Math.min(p1.x, p2.x) ||
    Math.max(p1.y, p2.y) < Math.min(p3.y, p4.y) ||
    Math.max(p3.y, p4.y) < Math.min(p1.y, p2.y)
  ) {
    return false;
  }
  const d1 = direction(p3, p4, p1);
  const d2 = direction(p3, p4, p2);
  const d3 = direction(p1, p2, p3);
  const d4 = direction(p1, p2, p4);

  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
      ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return false;
}

function direction(a: Point, b: Point, c: Point): number {
  return (c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x);
}
