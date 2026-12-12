import type { Point } from "./types";

/** Drop collinear intermediate points (axis-aligned paths). */
export function simplifyOrthogonalPath(points: Point[]): Point[] {
  if (points.length <= 2) return points.slice();

  const out: Point[] = [points[0]!];
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = out[out.length - 1]!;
    const cur = points[i]!;
    const next = points[i + 1]!;
    const colinear =
      (prev.x === cur.x && cur.x === next.x) ||
      (prev.y === cur.y && cur.y === next.y);
    if (!colinear) out.push(cur);
  }
  out.push(points[points.length - 1]!);
  return out;
}

/** Build an SVG path from orthogonal waypoints. */
export function pointsToSvgPath(points: Point[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) {
    return `M ${points[0]!.x} ${points[0]!.y}`;
  }
  let d = `M ${points[0]!.x} ${points[0]!.y}`;
  for (let i = 1; i < points.length; i += 1) {
    d += ` L ${points[i]!.x} ${points[i]!.y}`;
  }
  return d;
}

export function pathMidpoint(points: Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return { ...points[0]! };

  let total = 0;
  const segs: number[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    segs.push(len);
    total += len;
  }
  if (total === 0) return { ...points[0]! };

  let remain = total / 2;
  for (let i = 1; i < points.length; i += 1) {
    const len = segs[i - 1]!;
    if (remain <= len) {
      const a = points[i - 1]!;
      const b = points[i]!;
      const t = len === 0 ? 0 : remain / len;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      };
    }
    remain -= len;
  }
  return { ...points[points.length - 1]! };
}
