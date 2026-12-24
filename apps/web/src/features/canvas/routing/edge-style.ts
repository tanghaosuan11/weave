import type { RelationType } from "@thinking/core";

const RELATION_COLOR: Record<RelationType, string> = {
  supports: "var(--relation-supports)",
  contradicts: "var(--relation-contradicts)",
  causes: "var(--relation-causes)",
  depends_on: "var(--relation-depends-on)",
  part_of: "var(--relation-part-of)",
  related_to: "var(--relation-related)",
};

/** Unified editorial relation-line tokens (new card/canvas language). */
export const EDGE_DEFAULT_COLOR = "var(--edge-default)";
export const EDGE_ACTIVE_COLOR = "var(--edge-active)";
export const EDGE_DEFAULT_WIDTH = 1.5;
export const EDGE_ACTIVE_WIDTH = 1.9;

export interface EdgeLineStyle {
  color: string;
  width: number;
}

export function edgeLineStyle(active: boolean): EdgeLineStyle {
  return active
    ? { color: EDGE_ACTIVE_COLOR, width: EDGE_ACTIVE_WIDTH }
    : { color: EDGE_DEFAULT_COLOR, width: EDGE_DEFAULT_WIDTH };
}

interface RelationLineStyle {
  width: number;
  dash?: string;
}

/**
 * Legacy relation-type style helper retained for UI legends that still show a
 * line sample. Canvas edges now share one neutral default width/color.
 */
export function relationLineStyle(_type: RelationType): RelationLineStyle {
  return { width: EDGE_DEFAULT_WIDTH };
}

/**
 * Presentation color token for a relation type. Used by semantic legends and
 * section summaries, not by default canvas edge strokes.
 */
export function relationColor(type: RelationType): string {
  return RELATION_COLOR[type] ?? "var(--relation-related)";
}
