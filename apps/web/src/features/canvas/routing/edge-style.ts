import type { RelationType } from "@thinking/core";

const RELATION_COLOR: Record<RelationType, string> = {
  supports: "var(--relation-supports)",
  contradicts: "var(--relation-contradicts)",
  causes: "var(--relation-causes)",
  depends_on: "var(--relation-depends-on)",
  part_of: "var(--relation-part-of)",
  related_to: "var(--relation-related)",
};

interface RelationLineStyle {
  width: number;
  dash?: string;
}

/**
 * Relation lines carry meaning beyond colour so colour-blind users and
 * dense canvases can tell support, challenge, dependency, and background
 * context apart. Widths stay near the existing visual weight; only the
 * background relation becomes intentionally quieter.
 */
const RELATION_LINE: Record<RelationType, RelationLineStyle> = {
  supports: { width: 1.25 },
  contradicts: { width: 1.35, dash: "6 3" },
  causes: { width: 1.35 },
  depends_on: { width: 1.15, dash: "2 3" },
  part_of: { width: 1.15, dash: "9 3" },
  related_to: { width: 0.9, dash: "1 4" },
};

/** Presentation color token for a relation type. */
export function relationColor(type: RelationType): string {
  return RELATION_COLOR[type] ?? "var(--relation-related)";
}

/** Presentation stroke style for a relation type. */
export function relationLineStyle(type: RelationType): RelationLineStyle {
  return RELATION_LINE[type] ?? RELATION_LINE.related_to;
}
