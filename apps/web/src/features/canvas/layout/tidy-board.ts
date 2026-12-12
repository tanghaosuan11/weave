import type { Point, Rect } from "../routing/types";

export interface TidyCard {
  id: string;
  width: number;
  height: number;
  sectionId: string | null;
  /** Current position — used only to preserve relative order. */
  x: number;
  y: number;
}

export interface TidySection {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TidyBoardInput {
  cards: TidyCard[];
  sections: TidySection[];
  gap?: number;
  /** Max content width for free (non-section) cards before wrapping. */
  rowWidth?: number;
  origin?: Point;
}

/**
 * Active “tidy board” layout: preserve reading order (sort by y,x),
 * pack free cards into rows, pack section members inside their section.
 * Does not move sections themselves.
 */
export function planBoardTidy(input: TidyBoardInput): Map<string, Point> {
  const gap = input.gap ?? 32;
  const rowWidth = input.rowWidth ?? 1100;
  const origin = input.origin ?? { x: 80, y: 80 };
  const result = new Map<string, Point>();

  const free = input.cards
    .filter((c) => !c.sectionId)
    .slice()
    .sort((a, b) => a.y - b.y || a.x - b.x);

  packRowMajor(free, origin, rowWidth, gap, result);

  const bySection = new Map<string, TidyCard[]>();
  for (const card of input.cards) {
    if (!card.sectionId) continue;
    const list = bySection.get(card.sectionId) ?? [];
    list.push(card);
    bySection.set(card.sectionId, list);
  }

  for (const section of input.sections) {
    const members = (bySection.get(section.id) ?? [])
      .slice()
      .sort((a, b) => a.y - b.y || a.x - b.x);
    if (members.length === 0) continue;
    const pad = 24;
    const innerOrigin = {
      x: section.x + pad,
      y: section.y + pad + 28,
    };
    const innerWidth = Math.max(160, section.width - pad * 2);
    packRowMajor(members, innerOrigin, innerWidth, gap, result);
  }

  return result;
}

function packRowMajor(
  cards: TidyCard[],
  origin: Point,
  rowWidth: number,
  gap: number,
  out: Map<string, Point>,
): void {
  let x = origin.x;
  let y = origin.y;
  let rowHeight = 0;

  for (const card of cards) {
    if (x > origin.x && x + card.width > origin.x + rowWidth) {
      x = origin.x;
      y += rowHeight + gap;
      rowHeight = 0;
    }
    out.set(card.id, { x, y });
    x += card.width + gap;
    rowHeight = Math.max(rowHeight, card.height);
  }
}

/** True when two AABBs intersect with optional gap (same semantics as planner). */
export function overlapsWithGap(a: Rect, b: Rect, gap: number): boolean {
  return !(
    a.x + a.width + gap <= b.x ||
    b.x + b.width + gap <= a.x ||
    a.y + a.height + gap <= b.y ||
    b.y + b.height + gap <= a.y
  );
}
