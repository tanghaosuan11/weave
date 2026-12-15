import { inflateRect, type Point, type Rect } from "./types";

/** One cubic Bézier segment; the start point is the previous end/start. */
export interface CubicSegment {
  c1: Point;
  c2: Point;
  end: Point;
}

/** A continuous chain of cubic Bézier segments. */
export interface RouteCurvePath {
  start: Point;
  segments: CubicSegment[];
}

export interface SmoothPathOptions {
  /** Raw card/section obstacles. They are inflated by `clearance` here. */
  obstacles: Rect[];
  clearance: number;
  /**
   * Zero-clearance keep-out rectangles (normally the source/target cards).
   * They stop curves from bending back into the card a port belongs to.
   */
  bodyObstacles?: Rect[];
  /** Preferred corner radius before clearance constraints shrink it. */
  maxRadius?: number;
  /** Smallest safe corner radius to try before giving up. */
  minRadius?: number;
}

export interface ShortcutPathOptions {
  obstacles: Rect[];
  clearance: number;
  /** Zero-clearance keep-out rectangles; see SmoothPathOptions. */
  bodyObstacles?: Rect[];
}

const DEFAULT_MAX_RADIUS = 40;
const DEFAULT_MIN_RADIUS = 4;
/** Control-handle factor for a cubic approximation of a quarter circle. */
const ARC_HANDLE = 0.5522847498;
const RADIUS_FACTORS = [1, 0.72, 0.5, 0.34, 0.22, 0.14, 0.08];
const VALIDATION_SAMPLES = 24;
const MIDPOINT_SAMPLES = 12;
/** Ignore sub-pixel floating error when a sample runs along a card edge. */
const BOUNDARY_EPSILON = 1e-4;

function cubicPoint(
  p0: Point,
  c1: Point,
  c2: Point,
  p3: Point,
  t: number,
): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * c1.x + c * c2.x + d * p3.x,
    y: a * p0.y + b * c1.y + c * c2.y + d * p3.y,
  };
}

function lineSegment(a: Point, b: Point): CubicSegment {
  return {
    c1: { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 },
    c2: { x: a.x + (2 * (b.x - a.x)) / 3, y: a.y + (2 * (b.y - a.y)) / 3 },
    end: { x: b.x, y: b.y },
  };
}

function cubicBounds(
  p0: Point,
  c1: Point,
  c2: Point,
  p3: Point,
): Rect {
  const minX = Math.min(p0.x, c1.x, c2.x, p3.x);
  const maxX = Math.max(p0.x, c1.x, c2.x, p3.x);
  const minY = Math.min(p0.y, c1.y, c2.y, p3.y);
  const maxY = Math.max(p0.y, c1.y, c2.y, p3.y);
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function rectsIntersect(a: Rect, b: Rect): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

function openAxisInterval(
  origin: number,
  delta: number,
  min: number,
  max: number,
): [number, number] | null {
  if (Math.abs(delta) < 1e-9) {
    return origin > min && origin < max ? [-Infinity, Infinity] : null;
  }
  const a = (min - origin) / delta;
  const b = (max - origin) / delta;
  return a < b ? [a, b] : [b, a];
}

/**
 * True when the segment enters the open interior of the rectangle.
 * Touching a boundary (distance === clearance) is allowed.
 */
export function segmentEntersOpenRect(
  a: Point,
  b: Point,
  rect: Rect,
): boolean {
  const minX = rect.x + BOUNDARY_EPSILON;
  const maxX = rect.x + rect.width - BOUNDARY_EPSILON;
  const minY = rect.y + BOUNDARY_EPSILON;
  const maxY = rect.y + rect.height - BOUNDARY_EPSILON;
  if (minX >= maxX || minY >= maxY) return false;
  const xInterval = openAxisInterval(
    a.x,
    b.x - a.x,
    minX,
    maxX,
  );
  if (!xInterval) return false;
  const yInterval = openAxisInterval(
    a.y,
    b.y - a.y,
    minY,
    maxY,
  );
  if (!yInterval) return false;
  const low = Math.max(xInterval[0], yInterval[0], 0);
  const high = Math.min(xInterval[1], yInterval[1], 1);
  return low < high;
}

function cubicHitsRects(
  p0: Point,
  c1: Point,
  c2: Point,
  p3: Point,
  keepOut: Rect[],
): boolean {
  const bounds = cubicBounds(p0, c1, c2, p3);
  const nearby = keepOut.filter((obstacle) =>
    rectsIntersect(bounds, obstacle),
  );
  if (nearby.length === 0) return false;
  let previous = p0;
  for (let step = 1; step <= VALIDATION_SAMPLES; step += 1) {
    const next = cubicPoint(p0, c1, c2, p3, step / VALIDATION_SAMPLES);
    for (const obstacle of nearby) {
      if (segmentEntersOpenRect(previous, next, obstacle)) return true;
    }
    previous = next;
  }
  return false;
}

function segmentClear(
  a: Point,
  b: Point,
  keepOut: Rect[],
): boolean {
  for (const rect of keepOut) {
    if (
      Math.max(a.x, b.x) <= rect.x ||
      Math.min(a.x, b.x) >= rect.x + rect.width ||
      Math.max(a.y, b.y) <= rect.y ||
      Math.min(a.y, b.y) >= rect.y + rect.height
    ) {
      continue;
    }
    if (segmentEntersOpenRect(a, b, rect)) return false;
  }
  return true;
}

function keepOutFor(
  obstacles: Rect[],
  clearance: number,
  bodyObstacles?: Rect[],
): Rect[] {
  return [
    ...obstacles.map((obstacle) => inflateRect(obstacle, clearance)),
    ...(bodyObstacles ?? []),
  ];
}

/** Conservative bounds of a curve path (all Bézier control points). */
export function curvePathBounds(path: RouteCurvePath): Rect {
  let minX = path.start.x;
  let minY = path.start.y;
  let maxX = path.start.x;
  let maxY = path.start.y;
  for (const segment of path.segments) {
    for (const point of [segment.c1, segment.c2, segment.end]) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function isStraightSegment(start: Point, segment: CubicSegment): boolean {
  const dx = segment.end.x - start.x;
  const dy = segment.end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-9) return true;
  const c1Distance = Math.abs(
    (segment.c1.x - start.x) * dy - (segment.c1.y - start.y) * dx,
  ) / length;
  const c2Distance = Math.abs(
    (segment.c2.x - start.x) * dy - (segment.c2.y - start.y) * dx,
  ) / length;
  return c1Distance < 1e-4 && c2Distance < 1e-4;
}

/**
 * Flatten a cubic chain into a polyline for metrics, validation and hit tests.
 * Curved pieces are sampled uniformly; collinear line pieces emit only their
 * endpoint so long straight corridors do not inflate crossing checks.
 */
export function curvePathPolyline(
  path: RouteCurvePath,
  samplesPerSegment = MIDPOINT_SAMPLES,
): Point[] {
  const samples = Math.max(1, samplesPerSegment);
  const out: Point[] = [{ ...path.start }];
  let start = path.start;
  for (const segment of path.segments) {
    if (!isStraightSegment(start, segment)) {
      for (let step = 1; step <= samples; step += 1) {
        out.push(
          cubicPoint(
            start,
            segment.c1,
            segment.c2,
            segment.end,
            step / samples,
          ),
        );
      }
    } else {
      out.push({ ...segment.end });
    }
    start = segment.end;
  }
  return out;
}

/** Point at half the flattened arc length; used for edge labels. */
export function curvePathMidpoint(path: RouteCurvePath): Point {
  const points = curvePathPolyline(path, MIDPOINT_SAMPLES);
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return { ...points[0]! };

  let total = 0;
  const lengths: number[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const length = Math.hypot(
      points[i]!.x - points[i - 1]!.x,
      points[i]!.y - points[i - 1]!.y,
    );
    lengths.push(length);
    total += length;
  }
  if (total === 0) return { ...points[0]! };

  let remaining = total / 2;
  for (let i = 1; i < points.length; i += 1) {
    const length = lengths[i - 1]!;
    if (remaining <= length) {
      const a = points[i - 1]!;
      const b = points[i]!;
      const t = length === 0 ? 0 : remaining / length;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      };
    }
    remaining -= length;
  }
  return { ...points[points.length - 1]! };
}

/** True when any part of the curve enters an inflated obstacle. */
export function curvePathHitsObstacles(
  path: RouteCurvePath,
  obstacles: Rect[],
  clearance: number,
): boolean {
  const inflated = obstacles.map((obstacle) =>
    inflateRect(obstacle, clearance),
  );
  return curvePathHitsInflated(path, inflated);
}

function curvePathHitsRects(
  path: RouteCurvePath,
  keepOut: Rect[],
): boolean {
  let start = path.start;
  for (const segment of path.segments) {
    if (
      cubicHitsRects(start, segment.c1, segment.c2, segment.end, keepOut)
    ) {
      return true;
    }
    start = segment.end;
  }
  return false;
}

function curvePathHitsInflated(
  path: RouteCurvePath,
  inflated: Rect[],
): boolean {
  return curvePathHitsRects(path, inflated);
}

/** Serialize the cubic chain as an SVG path. */
export function curvePathToSvg(path: RouteCurvePath): string {
  if (path.segments.length === 0) {
    return `M ${path.start.x} ${path.start.y}`;
  }
  let d = `M ${path.start.x} ${path.start.y}`;
  for (const segment of path.segments) {
    d += ` C ${segment.c1.x} ${segment.c1.y}, ${segment.c2.x} ${segment.c2.y}, ${segment.end.x} ${segment.end.y}`;
  }
  return d;
}

function simplifyPolyline(input: Point[]): Point[] {
  const deduped: Point[] = [];
  for (const point of input) {
    const last = deduped[deduped.length - 1];
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < 1e-6) {
      continue;
    }
    deduped.push({ x: point.x, y: point.y });
  }
  if (deduped.length <= 2) return deduped;

  const out: Point[] = [deduped[0]!];
  for (let index = 1; index < deduped.length - 1; index += 1) {
    const prev = out[out.length - 1]!;
    const current = deduped[index]!;
    const next = deduped[index + 1]!;
    const ax = current.x - prev.x;
    const ay = current.y - prev.y;
    const bx = next.x - current.x;
    const by = next.y - current.y;
    const lenA = Math.hypot(ax, ay);
    const lenB = Math.hypot(bx, by);
    if (lenA < 1e-9 || lenB < 1e-9) continue;
    const cross = Math.abs(ax * by - ay * bx);
    const dot = ax * bx + ay * by;
    if (cross <= 1e-4 * lenA * lenB && dot > 0) continue;
    out.push(current);
  }
  out.push(deduped[deduped.length - 1]!);
  return out;
}

interface CornerFillet {
  a: Point;
  b: Point;
  segment: CubicSegment;
}

function smoothCorner(
  prev: Point,
  corner: Point,
  next: Point,
  keepOut: Rect[],
  options: {
    maxRadius: number;
    minRadius: number;
    allowFullIncoming: boolean;
    allowFullOutgoing: boolean;
  },
): CornerFillet | null {
  const inX = corner.x - prev.x;
  const inY = corner.y - prev.y;
  const outX = next.x - corner.x;
  const outY = next.y - corner.y;
  const lenIn = Math.hypot(inX, inY);
  const lenOut = Math.hypot(outX, outY);
  if (lenIn < 1e-6 || lenOut < 1e-6) return null;

  const inDir = { x: inX / lenIn, y: inY / lenIn };
  const outDir = { x: outX / lenOut, y: outY / lenOut };

  const incomingLimit = options.allowFullIncoming
    ? lenIn
    : lenIn * 0.48;
  const outgoingLimit = options.allowFullOutgoing
    ? lenOut
    : lenOut * 0.48;
  const limit = Math.min(
    options.maxRadius,
    incomingLimit,
    outgoingLimit,
  );
  if (limit < 1e-3) return null;
  const floor = Math.min(options.minRadius, limit);

  const radii: number[] = [];
  for (const factor of RADIUS_FACTORS) {
    const radius = Math.min(limit, Math.max(floor, limit * factor));
    if (!radii.some((value) => Math.abs(value - radius) < 1e-4)) {
      radii.push(radius);
    }
  }
  if (!radii.some((value) => Math.abs(value - floor) < 1e-4)) {
    radii.push(floor);
  }

  for (const radius of radii) {
    const a: Point = {
      x: corner.x - inDir.x * radius,
      y: corner.y - inDir.y * radius,
    };
    const b: Point = {
      x: corner.x + outDir.x * radius,
      y: corner.y + outDir.y * radius,
    };
    const handle = radius * ARC_HANDLE;
    const c1: Point = {
      x: a.x + inDir.x * handle,
      y: a.y + inDir.y * handle,
    };
    const c2: Point = {
      x: b.x - outDir.x * handle,
      y: b.y - outDir.y * handle,
    };
    if (!cubicHitsRects(a, c1, c2, b, keepOut)) {
      return { a, b, segment: { c1, c2, end: b } };
    }
  }
  return null;
}

/**
 * Pull an orthogonal route taut by replacing chains of grid bends with clear
 * diagonal segments. The first and last segments are preserved so ports keep
 * their outward/enter tangents.
 */
export function shortcutPolyline(
  input: Point[],
  options: ShortcutPathOptions,
): Point[] {
  const points = simplifyPolyline(input);
  if (points.length <= 3) return points;
  const keepOut = keepOutFor(
    options.obstacles,
    options.clearance,
    options.bodyObstacles,
  );
  const lastIndex = points.length - 2;
  const result: Point[] = [points[0]!, points[1]!];
  let current = 1;
  while (current < lastIndex) {
    let next = current + 1;
    for (let candidate = lastIndex; candidate > current; candidate -= 1) {
      if (
        segmentClear(points[current]!, points[candidate]!, keepOut)
      ) {
        next = candidate;
        break;
      }
    }
    result.push(points[next]!);
    current = next;
  }
  result.push(points[points.length - 1]!);
  return simplifyPolyline(result);
}

function smoothSplineCandidate(
  points: Point[],
  tension: number,
): RouteCurvePath {
  if (points.length === 2) {
    const a = points[0]!;
    const b = points[1]!;
    return {
      start: { ...a },
      segments: [lineSegment(a, b)],
    };
  }
  // Centripetal knots avoid loops/overshoot on unevenly spaced waypoints.
  const knots = [0];
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]!;
    const current = points[index]!;
    knots.push(
      knots[index - 1]! +
        Math.max(
          1e-4,
          Math.sqrt(
            Math.hypot(
              current.x - previous.x,
              current.y - previous.y,
            ),
          ),
        ),
    );
  }

  const tangents: Point[] = points.map((point, index) => {
    if (index === 0) {
      const next = points[1]!;
      const h = knots[1]! - knots[0]!;
      return {
        x: ((next.x - point.x) / h) * tension,
        y: ((next.y - point.y) / h) * tension,
      };
    }
    if (index === points.length - 1) {
      const previous = points[index - 1]!;
      const h = knots[index]! - knots[index - 1]!;
      return {
        x: ((point.x - previous.x) / h) * tension,
        y: ((point.y - previous.y) / h) * tension,
      };
    }
    const previous = points[index - 1]!;
    const next = points[index + 1]!;
    const h = knots[index + 1]! - knots[index - 1]!;
    return {
      x: ((next.x - previous.x) / h) * tension,
      y: ((next.y - previous.y) / h) * tension,
    };
  });

  const segments: CubicSegment[] = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index]!;
    const end = points[index + 1]!;
    const h = knots[index + 1]! - knots[index]!;
    const startTangent = tangents[index]!;
    const endTangent = tangents[index + 1]!;
    segments.push({
      c1: {
        x: start.x + (startTangent.x * h) / 3,
        y: start.y + (startTangent.y * h) / 3,
      },
      c2: {
        x: end.x - (endTangent.x * h) / 3,
        y: end.y - (endTangent.y * h) / 3,
      },
      end: { ...end },
    });
  }
  return { start: { ...points[0]! }, segments };
}

const SPLINE_TENSIONS = [0.5, 0.66, 0.82, 1, 0.36, 0.24, 0.14, 0.06];

/**
 * Fit a flowing centripetal cubic spline through a taut corridor polyline.
 * Tension is reduced until the curve clears all keep-out rectangles. If no
 * spline tension is safe, fall back to the straight-leg fillet builder.
 */
export function smoothTautPath(
  input: Point[],
  options: SmoothPathOptions,
): RouteCurvePath | null {
  const points = simplifyPolyline(input);
  if (points.length < 2) return null;
  const keepOut = keepOutFor(
    options.obstacles,
    options.clearance,
    options.bodyObstacles,
  );
  for (const tension of SPLINE_TENSIONS) {
    const candidate = smoothSplineCandidate(points, tension);
    if (!curvePathHitsRects(candidate, keepOut)) return candidate;
  }
  return smoothOrthogonalPath(points, options);
}

/**
 * Smooth an A* polyline with cubic corner fillets.
 *
 * Each corner starts at the preferred radius and shrinks toward `minRadius`
 * until its cubic clears every clearance-inflated obstacle and zero-clearance
 * body obstacle (source/target cards). Corner fillets adjacent to a route
 * endpoint can consume the full port stub, so the curve begins and ends with
 * a proper tangent instead of a tiny kink. If even the smallest fillet is
 * unsafe (or the input is not a valid path), returns null so the caller can
 * keep the orthogonal fallback.
 */
export function smoothOrthogonalPath(
  input: Point[],
  options: SmoothPathOptions,
): RouteCurvePath | null {
  const points = simplifyPolyline(input);
  if (points.length < 2) return null;

  const keepOut = keepOutFor(
    options.obstacles,
    options.clearance,
    options.bodyObstacles,
  );
  const maxRadius = options.maxRadius ?? DEFAULT_MAX_RADIUS;
  const minRadius = options.minRadius ?? DEFAULT_MIN_RADIUS;

  const fillets: Array<CornerFillet | null> = [null];
  for (let index = 1; index < points.length - 1; index += 1) {
    const fillet = smoothCorner(
      points[index - 1]!,
      points[index]!,
      points[index + 1]!,
      keepOut,
      {
        maxRadius,
        minRadius,
        allowFullIncoming: index === 1,
        allowFullOutgoing: index === points.length - 2,
      },
    );
    if (!fillet) return null;
    fillets.push(fillet);
  }
  fillets.push(null);

  const path: RouteCurvePath = {
    start: { ...points[0]! },
    segments: [],
  };
  let cursor = path.start;
  const pushLine = (to: Point) => {
    if (Math.hypot(to.x - cursor.x, to.y - cursor.y) < 1e-6) return;
    const segment = lineSegment(cursor, to);
    path.segments.push(segment);
    cursor = segment.end;
  };

  for (let index = 1; index < points.length - 1; index += 1) {
    const fillet = fillets[index]!;
    pushLine(fillet.a);
    path.segments.push({
      c1: fillet.segment.c1,
      c2: fillet.segment.c2,
      end: { ...fillet.b },
    });
    cursor = fillet.b;
  }
  pushLine(points[points.length - 1]!);

  if (path.segments.length === 0) return null;
  // Defensive final check: validate the complete chain, including body
  // obstacles, so callers can treat smoothing as atomic.
  if (curvePathHitsRects(path, keepOut)) return null;
  return path;
}
