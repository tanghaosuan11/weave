import type { Point, Rect } from "../routing/types";
import {
  BRANCH_CATEGORY_ORDER,
  type BranchCategory,
} from "./rooted-branch-layout";

export interface BranchCardSize {
  width: number;
  height: number;
}

export interface CompactBranchLayoutInput {
  rootId: string;
  /** Positions of the applied rooted branch layout. */
  positions: Record<string, Point>;
  /** Primary semantic branch for every non-root card. */
  branches: Record<string, BranchCategory>;
  sizes: Record<string, BranchCardSize>;
  collapsed: BranchCategory[];
  /** Vertical gap between branch lanes. Default 64 (matches planner). */
  branchGap?: number;
  /** Vertical footprint of a collapsed lane. Default 28. */
  collapsedHeight?: number;
}

export interface CompactBranchBand {
  category: BranchCategory;
  ids: string[];
  /** Left edge of the branch band, used to anchor its label. */
  left: number;
  /** Top edge in the compacted layout; collapsed lanes use a small strip. */
  top: number;
  height: number;
}

export interface CompactBranchLayoutResult {
  /** Visual positions of visible cards; hidden branches are omitted. */
  positions: Record<string, Point>;
  /** Card ids hidden because their branch is collapsed. */
  hiddenIds: string[];
  /** Compacted lane geometry for all present branches, including collapsed. */
  bands: CompactBranchBand[];
  /** Flow-space bounds of the root and visible cards. */
  bounds: Rect;
}

const DEFAULT_BRANCH_GAP = 64;
const DEFAULT_COLLAPSED_HEIGHT = 28;

interface SourceBand {
  category: BranchCategory;
  ids: string[];
  left: number;
  top: number;
  height: number;
}

function sizeFor(
  sizes: Record<string, BranchCardSize>,
  id: string,
): BranchCardSize {
  return sizes[id] ?? { width: 0, height: 0 };
}

function boundsFor(
  positions: Record<string, Point>,
  sizes: Record<string, BranchCardSize>,
): Rect {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const [id, point] of Object.entries(positions)) {
    const size = sizeFor(sizes, id);
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x + size.width);
    maxY = Math.max(maxY, point.y + size.height);
  }
  if (!Number.isFinite(minX)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

function collectSourceBands(
  positions: Record<string, Point>,
  branches: Record<string, BranchCategory>,
  sizes: Record<string, BranchCardSize>,
): SourceBand[] {
  const byCategory = new Map<BranchCategory, string[]>();
  for (const [id, category] of Object.entries(branches)) {
    if (!positions[id]) continue;
    const list = byCategory.get(category) ?? [];
    list.push(id);
    byCategory.set(category, list);
  }

  const bands: SourceBand[] = [];
  for (const category of BRANCH_CATEGORY_ORDER) {
    const ids = byCategory.get(category);
    if (!ids || ids.length === 0) continue;
    ids.sort(
      (a, b) =>
        positions[a]!.y - positions[b]!.y ||
        positions[a]!.x - positions[b]!.x ||
        a.localeCompare(b),
    );
    let left = Number.POSITIVE_INFINITY;
    let top = Number.POSITIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    for (const id of ids) {
      const point = positions[id]!;
      const size = sizeFor(sizes, id);
      left = Math.min(left, point.x);
      top = Math.min(top, point.y);
      bottom = Math.max(bottom, point.y + size.height);
    }
    bands.push({
      category,
      ids,
      left,
      top,
      height: Math.max(0, bottom - top),
    });
  }
  return bands;
}

/**
 * Vertically compact an applied rooted branch map after semantic branches are
 * collapsed.
 *
 * The root and horizontal depth columns never move; visible bands are packed
 * around the root's center while collapsed branches shrink to a compact label
 * lane. With no collapsed branch present the original positions are returned
 * unchanged. This is presentation geometry only — callers must not write the
 * result back to placement data.
 */
export function compactBranchLayout(
  input: CompactBranchLayoutInput,
): CompactBranchLayoutResult {
  const collapsed = new Set(input.collapsed);
  const sourceBands = collectSourceBands(
    input.positions,
    input.branches,
    input.sizes,
  );
  const hiddenIds = Object.entries(input.branches)
    .filter(([, category]) => collapsed.has(category))
    .map(([id]) => id);
  const hasCollapsedBand = sourceBands.some((band) =>
    collapsed.has(band.category),
  );

  if (!hasCollapsedBand) {
    return {
      positions: { ...input.positions },
      hiddenIds: [],
      bands: sourceBands,
      bounds: boundsFor(input.positions, input.sizes),
    };
  }

  const gap = input.branchGap ?? DEFAULT_BRANCH_GAP;
  const collapsedHeight = input.collapsedHeight ?? DEFAULT_COLLAPSED_HEIGHT;
  const heights = sourceBands.map((band) =>
    collapsed.has(band.category) ? collapsedHeight : band.height,
  );
  const totalHeight =
    heights.reduce((sum, height) => sum + height, 0) +
    gap * Math.max(0, sourceBands.length - 1);

  const rootPoint = input.positions[input.rootId];
  let centerY: number;
  if (rootPoint) {
    centerY = rootPoint.y + sizeFor(input.sizes, input.rootId).height / 2;
  } else {
    const top = Math.min(...sourceBands.map((band) => band.top));
    const bottom = Math.max(
      ...sourceBands.map((band) => band.top + band.height),
    );
    centerY = (top + bottom) / 2;
  }

  const visiblePositions: Record<string, Point> = {};
  for (const [id, point] of Object.entries(input.positions)) {
    if (!input.branches[id]) {
      visiblePositions[id] = point;
    }
  }

  const bands: CompactBranchBand[] = [];
  let cursorY = centerY - totalHeight / 2;
  for (let index = 0; index < sourceBands.length; index += 1) {
    const band = sourceBands[index]!;
    const height = heights[index]!;
    if (collapsed.has(band.category)) {
      bands.push({
        category: band.category,
        ids: band.ids,
        left: band.left,
        top: cursorY,
        height,
      });
    } else {
      const deltaY = cursorY - band.top;
      for (const id of band.ids) {
        const point = input.positions[id]!;
        visiblePositions[id] = { x: point.x, y: point.y + deltaY };
      }
      bands.push({
        category: band.category,
        ids: band.ids,
        left: band.left,
        top: cursorY,
        height,
      });
    }
    cursorY += height + gap;
  }

  return {
    positions: visiblePositions,
    hiddenIds,
    bands,
    bounds: boundsFor(visiblePositions, input.sizes),
  };
}
