import {
  directOrthogonalPathFromPoints,
  rankAnchorPairs,
} from "./anchor-selector";
import { countCrossingsAgainst } from "./crossing";
import { simplifyOrthogonalPath } from "./path-simplifier";
import {
  anchorPoint,
  inflateRect,
  type EdgeRouter,
  type Point,
  type Rect,
  type RouterInput,
  type RouterOutput,
  type RouterStats,
  type AnchorSide,
} from "./types";

const TURN_PENALTY = 18;
const CROSSING_PENALTY = 90;
const MAX_CANDIDATES = 8;

interface Grid {
  originX: number;
  originY: number;
  cols: number;
  rows: number;
  cell: number;
  blocked: Uint8Array;
}

type Dir = 0 | 1 | 2 | 3 | 4;

interface SearchNode {
  col: number;
  row: number;
  dir: Dir;
  g: number;
  f: number;
  /** Insertion order; makes equal-f ordering deterministic. */
  seq: number;
  parent: number; // index into closed/nodes array, -1 for start
}

function heapLess(a: SearchNode, b: SearchNode): boolean {
  return a.f < b.f || (a.f === b.f && a.seq < b.seq);
}

function heapPush(heap: SearchNode[], node: SearchNode): void {
  heap.push(node);
  let index = heap.length - 1;
  while (index > 0) {
    const parent = (index - 1) >> 1;
    if (!heapLess(heap[index]!, heap[parent]!)) break;
    [heap[index], heap[parent]] = [heap[parent]!, heap[index]!];
    index = parent;
  }
}

function heapPop(heap: SearchNode[]): SearchNode | undefined {
  const top = heap[0];
  if (!top) return undefined;
  const last = heap.pop()!;
  if (heap.length === 0) return top;
  heap[0] = last;
  let index = 0;
  for (;;) {
    const left = index * 2 + 1;
    const right = left + 1;
    let smallest = index;
    if (left < heap.length && heapLess(heap[left]!, heap[smallest]!)) {
      smallest = left;
    }
    if (right < heap.length && heapLess(heap[right]!, heap[smallest]!)) {
      smallest = right;
    }
    if (smallest === index) break;
    [heap[index], heap[smallest]] = [heap[smallest]!, heap[index]!];
    index = smallest;
  }
  return top;
}

function buildGrid(
  bounds: Rect,
  cell: number,
  inflatedObstacles: Rect[],
  stats?: RouterStats,
): Grid {
  const originX = Math.floor(bounds.x / cell) * cell;
  const originY = Math.floor(bounds.y / cell) * cell;
  const cols = Math.max(2, Math.ceil(bounds.width / cell) + 1);
  const rows = Math.max(2, Math.ceil(bounds.height / cell) + 1);
  const blocked = new Uint8Array(cols * rows);
  if (stats) {
    const cells = cols * rows;
    stats.gridCells += cells;
    stats.maxGridCells = Math.max(stats.maxGridCells, cells);
  }

  // Fill by obstacle instead of checking every cell against every obstacle.
  for (const obstacle of inflatedObstacles) {
    const startCol = Math.max(
      0,
      Math.floor((obstacle.x - originX) / cell),
    );
    const endCol = Math.min(
      cols - 1,
      Math.ceil((obstacle.x + obstacle.width - originX) / cell) - 1,
    );
    const startRow = Math.max(
      0,
      Math.floor((obstacle.y - originY) / cell),
    );
    const endRow = Math.min(
      rows - 1,
      Math.ceil((obstacle.y + obstacle.height - originY) / cell) - 1,
    );
    if (endCol < startCol || endRow < startRow) continue;
    for (let row = startRow; row <= endRow; row += 1) {
      const offset = row * cols;
      for (let col = startCol; col <= endCol; col += 1) {
        blocked[offset + col] = 1;
      }
    }
  }

  return { originX, originY, cols, rows, cell, blocked };
}

function toCell(grid: Grid, point: Point): { col: number; row: number } {
  return {
    col: Math.round((point.x - grid.originX) / grid.cell),
    row: Math.round((point.y - grid.originY) / grid.cell),
  };
}

function toWorld(grid: Grid, col: number, row: number): Point {
  return {
    x: grid.originX + col * grid.cell + grid.cell / 2,
    y: grid.originY + row * grid.cell + grid.cell / 2,
  };
}

function inBounds(grid: Grid, col: number, row: number): boolean {
  return col >= 0 && row >= 0 && col < grid.cols && row < grid.rows;
}

function clearCell(grid: Grid, col: number, row: number): void {
  if (inBounds(grid, col, row)) grid.blocked[row * grid.cols + col] = 0;
}

function clearAround(grid: Grid, point: Point, radius: number): void {
  const { col, row } = toCell(grid, point);
  for (let dr = -radius; dr <= radius; dr += 1) {
    for (let dc = -radius; dc <= radius; dc += 1) {
      clearCell(grid, col + dc, row + dr);
    }
  }
}

function nearestFree(
  grid: Grid,
  point: Point,
): { col: number; row: number } | null {
  const start = toCell(grid, point);
  if (
    inBounds(grid, start.col, start.row) &&
    !grid.blocked[start.row * grid.cols + start.col]
  ) {
    return start;
  }
  for (let ring = 1; ring <= 12; ring += 1) {
    for (let dr = -ring; dr <= ring; dr += 1) {
      for (let dc = -ring; dc <= ring; dc += 1) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
        const col = start.col + dc;
        const row = start.row + dr;
        if (!inBounds(grid, col, row)) continue;
        if (!grid.blocked[row * grid.cols + col]) return { col, row };
      }
    }
  }
  return null;
}

function dirOf(dc: number, dr: number): Dir {
  if (dr === -1 && dc === 0) return 1;
  if (dr === 0 && dc === 1) return 2;
  if (dr === 1 && dc === 0) return 3;
  if (dr === 0 && dc === -1) return 4;
  return 0;
}

function stateKey(col: number, row: number, dir: Dir, cols: number): number {
  return ((row * cols + col) << 3) | dir;
}

function astar(
  grid: Grid,
  start: { col: number; row: number },
  goal: { col: number; row: number },
  stats?: RouterStats,
): Point[] | null {
  if (stats) stats.astarCalls += 1;
  const open: SearchNode[] = [];
  const bestG = new Map<number, number>();
  const nodes: SearchNode[] = [];
  let nextSeq = 0;

  const heuristic = (col: number, row: number) =>
    (Math.abs(col - goal.col) + Math.abs(row - goal.row)) * grid.cell;

  const startNode: SearchNode = {
    col: start.col,
    row: start.row,
    dir: 0,
    g: 0,
    f: heuristic(start.col, start.row),
    seq: nextSeq,
    parent: -1,
  };
  nextSeq += 1;
  heapPush(open, startNode);
  bestG.set(stateKey(start.col, start.row, 0, grid.cols), 0);

  const deltas = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ] as const;

  let goalIndex = -1;

  while (open.length > 0) {
    const cur = heapPop(open);
    if (!cur) break;
    if (stats) stats.astarExpansions += 1;
    const curIndex = nodes.length;
    nodes.push(cur);

    if (cur.col === goal.col && cur.row === goal.row) {
      goalIndex = curIndex;
      break;
    }

    for (const [dc, dr] of deltas) {
      const ncol = cur.col + dc;
      const nrow = cur.row + dr;
      if (!inBounds(grid, ncol, nrow)) continue;
      if (grid.blocked[nrow * grid.cols + ncol]) continue;

      const ndir = dirOf(dc, dr);
      const step =
        grid.cell + (cur.dir !== 0 && cur.dir !== ndir ? TURN_PENALTY : 0);
      const ng = cur.g + step;
      const sk = stateKey(ncol, nrow, ndir, grid.cols);
      const prev = bestG.get(sk);
      if (prev !== undefined && prev <= ng) continue;
      bestG.set(sk, ng);
      heapPush(open, {
        col: ncol,
        row: nrow,
        dir: ndir,
        g: ng,
        f: ng + heuristic(ncol, nrow),
        seq: nextSeq,
        parent: curIndex,
      });
      nextSeq += 1;
    }
  }

  if (goalIndex < 0) return null;

  const cells: Array<{ col: number; row: number }> = [];
  let idx = goalIndex;
  while (idx >= 0) {
    const n = nodes[idx]!;
    cells.push({ col: n.col, row: n.row });
    idx = n.parent;
  }
  cells.reverse();
  return cells.map((c) => toWorld(grid, c.col, c.row));
}

function routingBounds(source: Rect, target: Rect, obstacles: Rect[]): Rect {
  let minX = Math.min(source.x, target.x);
  let minY = Math.min(source.y, target.y);
  let maxX = Math.max(source.x + source.width, target.x + target.width);
  let maxY = Math.max(source.y + source.height, target.y + target.height);
  for (const o of obstacles) {
    minX = Math.min(minX, o.x);
    minY = Math.min(minY, o.y);
    maxX = Math.max(maxX, o.x + o.width);
    maxY = Math.max(maxY, o.y + o.height);
  }
  const pad = 120;
  return {
    x: minX - pad,
    y: minY - pad,
    width: maxX - minX + pad * 2,
    height: maxY - minY + pad * 2,
  };
}

function offsetOut(point: Point, side: AnchorSide, amount: number): Point {
  switch (side) {
    case "top":
      return { x: point.x, y: point.y - amount };
    case "bottom":
      return { x: point.x, y: point.y + amount };
    case "left":
      return { x: point.x - amount, y: point.y };
    case "right":
      return { x: point.x + amount, y: point.y };
  }
}

/** Join two points with at most one orthographic elbow. */
function orthoJoin(a: Point, b: Point): Point[] {
  if (a.x === b.x || a.y === b.y) return [a, b];
  return [a, { x: b.x, y: a.y }, b];
}

function concatOrtho(parts: Point[][]): Point[] {
  const out: Point[] = [];
  for (const part of parts) {
    for (const p of part) {
      const last = out[out.length - 1];
      if (last && last.x === p.x && last.y === p.y) continue;
      out.push(p);
    }
  }
  return out;
}

function tryRoutePair(
  gridTemplate: Grid,
  source: Rect,
  target: Rect,
  sourceSide: AnchorSide,
  targetSide: AnchorSide,
  sourcePortPoint?: Point,
  targetPortPoint?: Point,
  stats?: RouterStats,
): Point[] | null {
  const grid: Grid = {
    ...gridTemplate,
    blocked: gridTemplate.blocked.slice(),
  };

  const startPt = sourcePortPoint ?? anchorPoint(source, sourceSide);
  const endPt = targetPortPoint ?? anchorPoint(target, targetSide);
  const leave = offsetOut(startPt, sourceSide, 12);
  const enter = offsetOut(endPt, targetSide, 12);
  // Keep the cleared area roughly constant in world pixels. A fixed radius of
  // 2 would erase too much of a coarse (24-48px) grid near the endpoints.
  const clearRadius = Math.max(1, Math.round(32 / grid.cell));
  clearAround(grid, leave, clearRadius);
  clearAround(grid, enter, clearRadius);

  const start = nearestFree(grid, leave);
  const goal = nearestFree(grid, enter);
  if (!start || !goal) return null;

  const mid = astar(grid, start, goal, stats);
  if (!mid || mid.length === 0) return null;

  const midStart = mid[0]!;
  const midEnd = mid[mid.length - 1]!;
  const path = concatOrtho([
    [startPt, leave],
    orthoJoin(leave, midStart).slice(1),
    mid,
    orthoJoin(midEnd, enter).slice(1),
    [enter, endPt],
  ]);

  return simplifyOrthogonalPath(path);
}

/** Strict interior intersection for axis-aligned segments and rectangles. */
function segmentHitsRect(a: Point, b: Point, rect: Rect): boolean {
  if (a.y === b.y) {
    if (a.y <= rect.y || a.y >= rect.y + rect.height) return false;
    return (
      Math.max(a.x, b.x) > rect.x &&
      Math.min(a.x, b.x) < rect.x + rect.width
    );
  }
  if (a.x === b.x) {
    if (a.x <= rect.x || a.x >= rect.x + rect.width) return false;
    return (
      Math.max(a.y, b.y) > rect.y &&
      Math.min(a.y, b.y) < rect.y + rect.height
    );
  }
  return false;
}

/** Reject candidates that graze an inflated obstacle near an anchor. */
function pathHitsObstacles(points: Point[], obstacles: Rect[]): boolean {
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    for (const obstacle of obstacles) {
      if (segmentHitsRect(a, b, obstacle)) return true;
    }
  }
  return false;
}

function pathLength(points: Point[]): number {
  let n = 0;
  for (let i = 1; i < points.length; i += 1) {
    n +=
      Math.abs(points[i]!.x - points[i - 1]!.x) +
      Math.abs(points[i]!.y - points[i - 1]!.y);
  }
  return n;
}

function turnCount(points: Point[]): number {
  let turns = 0;
  for (let i = 2; i < points.length; i += 1) {
    const a = points[i - 2]!;
    const b = points[i - 1]!;
    const c = points[i]!;
    const d1x = Math.sign(b.x - a.x);
    const d1y = Math.sign(b.y - a.y);
    const d2x = Math.sign(c.x - b.x);
    const d2y = Math.sign(c.y - b.y);
    if (d1x !== d2x || d1y !== d2y) turns += 1;
  }
  return turns;
}

/**
 * Grid A* orthogonal router. Obstacles are inflated by `clearance`.
 * Falls back to a direct L/Z path when search fails.
 */
export const gridOrthogonalRouter: EdgeRouter = {
  route(input: RouterInput): RouterOutput {
    const cell = input.cellSize ?? 16;
    const inflated = input.obstacles.map((o) =>
      inflateRect(o, input.clearance),
    );
    const bounds =
      input.bounds ?? routingBounds(input.source, input.target, inflated);
    const baseGrid = buildGrid(bounds, cell, inflated, input.stats);

    const primaryPort =
      input.sourcePort && input.targetPort
        ? { source: input.sourcePort, target: input.targetPort }
        : null;
    let candidates = rankAnchorPairs(input.source, input.target).slice(
      0,
      input.maxCandidates ?? MAX_CANDIDATES,
    );

    if (primaryPort) {
      if (input.stats) input.stats.candidatePaths += 1;
      const primaryPoints = tryRoutePair(
        baseGrid,
        input.source,
        input.target,
        primaryPort.source.side,
        primaryPort.target.side,
        primaryPort.source.point,
        primaryPort.target.point,
        input.stats,
      );
      if (
        primaryPoints &&
        primaryPoints.length >= 2 &&
        !pathHitsObstacles(primaryPoints, inflated)
      ) {
        return {
          sourceSide: primaryPort.source.side,
          targetSide: primaryPort.target.side,
          points: primaryPoints,
          degraded: false,
        };
      }
      // The allocated side is blocked. Fall back to other side pairs rather
      // than drawing a degraded line through a card; the result reports the
      // chosen sides so port data can be updated.
      candidates = candidates.filter(
        (candidate) =>
          candidate.sourceSide !== primaryPort.source.side ||
          candidate.targetSide !== primaryPort.target.side,
      );
    }

    if (input.stats) input.stats.candidatePaths += candidates.length;
    let best: RouterOutput | null = null;
    let bestCost = Number.POSITIVE_INFINITY;

    for (const candidate of candidates) {
      const points = tryRoutePair(
        baseGrid,
        input.source,
        input.target,
        candidate.sourceSide,
        candidate.targetSide,
        undefined,
        undefined,
        input.stats,
      );
      if (!points || points.length < 2) continue;
      if (pathHitsObstacles(points, inflated)) continue;
      const crossings = countCrossingsAgainst(
        points,
        input.existingRoutes ?? [],
      );
      const cost =
        pathLength(points) +
        turnCount(points) * TURN_PENALTY +
        crossings * CROSSING_PENALTY +
        candidate.score * 0.15;
      if (cost < bestCost) {
        bestCost = cost;
        best = {
          sourceSide: candidate.sourceSide,
          targetSide: candidate.targetSide,
          points,
          degraded: false,
        };
      }
    }

    if (best) return best;

    const fallback = primaryPort
      ? {
          sourceSide: primaryPort.source.side,
          targetSide: primaryPort.target.side,
          sourcePoint: primaryPort.source.point,
          targetPoint: primaryPort.target.point,
        }
      : {
          sourceSide: candidates[0]?.sourceSide ?? ("right" as const),
          targetSide: candidates[0]?.targetSide ?? ("left" as const),
          sourcePoint: undefined,
          targetPoint: undefined,
        };
    return {
      sourceSide: fallback.sourceSide,
      targetSide: fallback.targetSide,
      points: simplifyOrthogonalPath(
        directOrthogonalPathFromPoints(
          fallback.sourcePoint ??
            anchorPoint(input.source, fallback.sourceSide),
          fallback.targetPoint ??
            anchorPoint(input.target, fallback.targetSide),
          fallback.sourceSide,
          fallback.targetSide,
          input.source,
          input.target,
        ),
      ),
      degraded: true,
    };
  },
};
