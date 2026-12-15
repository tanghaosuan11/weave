import type { Point } from "../canvas/routing/types";

export interface QuoteSection {
  id: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  collapsed: boolean;
  revision: string;
}

export interface QuoteSectionPlacement {
  placement: {
    sectionId: string | null;
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

export interface QuoteSectionPlan {
  position: Point;
  width: number;
  height: number;
}

const SECTION_HEADER = 48;
const SECTION_PADDING = 24;
const SECTION_CARD_GAP = 16;

export function findDiscussionSection(
  sections: ReadonlyArray<QuoteSection>,
  title: string,
): QuoteSection | null {
  const normalized = title.trim().toLowerCase();
  if (!normalized) return null;
  return (
    sections.find(
      (section) => section.title.trim().toLowerCase() === normalized,
    ) ?? null
  );
}

/**
 * Place a quote card in a discussion-owned section. The section grows to fit
 * the card; existing members are never moved.
 */
export function planQuoteCardInSection(input: {
  section: Pick<QuoteSection, "id" | "x" | "y" | "width" | "height">;
  placements: ReadonlyArray<QuoteSectionPlacement>;
  card: { width: number; height: number };
}): QuoteSectionPlan {
  const { section, placements, card } = input;
  const members = placements
    .filter((item) => item.placement.sectionId === section.id)
    .map((item) => item.placement);
  const x = section.x + SECTION_PADDING;
  const y =
    members.length === 0
      ? section.y + SECTION_HEADER
      : Math.max(...members.map((member) => member.y + member.height)) +
        SECTION_CARD_GAP;
  return {
    position: { x, y },
    width: Math.max(
      section.width,
      x - section.x + card.width + SECTION_PADDING,
    ),
    height: Math.max(
      section.height,
      y - section.y + card.height + SECTION_PADDING,
    ),
  };
}
