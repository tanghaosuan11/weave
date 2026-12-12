import { inflateRect, type Point, type Rect } from "./types";

/** True if the open segment from `a` to `b` pierces any inflated obstacle. */
export function segmentHitsObstacles(
  a: Point,
  b: Point,
  obstacles: Rect[],
  clearance: number,
  samples = 24,
): boolean {
  for (const raw of obstacles) {
    const r = inflateRect(raw, clearance);
    for (let i = 1; i < samples; i += 1) {
      const t = i / samples;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      if (
        x > r.x &&
        x < r.x + r.width &&
        y > r.y &&
        y < r.y + r.height
      ) {
        return true;
      }
    }
  }
  return false;
}

export function centerDistance(a: Rect, b: Rect): number {
  const ax = a.x + a.width / 2;
  const ay = a.y + a.height / 2;
  const bx = b.x + b.width / 2;
  const by = b.y + b.height / 2;
  return Math.hypot(bx - ax, by - ay);
}
