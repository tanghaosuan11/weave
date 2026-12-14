import type { RelationType } from "@thinking/core";

const RELATION_COLOR: Record<RelationType, string> = {
  supports: "var(--relation-supports)",
  contradicts: "var(--relation-contradicts)",
  causes: "var(--relation-causes)",
  depends_on: "var(--relation-depends-on)",
  part_of: "var(--relation-part-of)",
  related_to: "var(--relation-related)",
};

/** Presentation color token for a relation type. */
export function relationColor(type: RelationType): string {
  return RELATION_COLOR[type] ?? "var(--relation-related)";
}
