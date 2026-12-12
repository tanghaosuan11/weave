import type { Rect, SectionId } from "../../domain/common/types.js";

export interface SectionBounds {
  id: SectionId;
  x: number;
  y: number;
  width: number;
  height: number;
  collapsed?: boolean;
}

/**
 * Resolve which Section owns a card after a drag.
 * Uses card center containment; when nested overlaps exist, picks the
 * smallest area (most specific). Collapsed sections never accept cards.
 * Pure — no React Flow / repository coupling.
 */
export function findContainingSection(
  card: Rect,
  sections: readonly SectionBounds[],
): SectionId | null {
  const cx = card.x + card.width / 2;
  const cy = card.y + card.height / 2;

  let best: { id: SectionId; area: number } | null = null;
  for (const section of sections) {
    if (section.collapsed) continue;
    if (
      cx < section.x ||
      cy < section.y ||
      cx > section.x + section.width ||
      cy > section.y + section.height
    ) {
      continue;
    }
    const area = section.width * section.height;
    if (!best || area < best.area) {
      best = { id: section.id, area };
    }
  }
  return best?.id ?? null;
}
