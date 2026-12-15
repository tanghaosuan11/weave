import {
  RELATION_TYPES,
  type BoardSnapshot,
  type RelationType,
  type SectionId,
} from "@thinking/core";

export type RelationTypeCounts = Record<RelationType, number>;

export interface SectionRelationSummary {
  /** All cards assigned to the section, including hidden ones. */
  cardCount: number;
  /** Relations whose two endpoints are both inside this section. */
  internal: RelationTypeCounts;
  internalTotal: number;
  /** Relations crossing the section boundary, seen from this section. */
  boundary: RelationTypeCounts;
  boundaryTotal: number;
  /** Distinct other sections (or the free canvas) touched by boundary edges. */
  boundaryRegionCount: number;
}

export interface SectionRelationInput {
  placements: BoardSnapshot["placements"];
  relations: BoardSnapshot["relations"];
  sections: BoardSnapshot["sections"];
}

export function emptyRelationTypeCounts(): RelationTypeCounts {
  return Object.fromEntries(
    RELATION_TYPES.map((type) => [type, 0]),
  ) as RelationTypeCounts;
}

export function emptySectionRelationSummary(): SectionRelationSummary {
  return {
    cardCount: 0,
    internal: emptyRelationTypeCounts(),
    boundary: emptyRelationTypeCounts(),
    internalTotal: 0,
    boundaryTotal: 0,
    boundaryRegionCount: 0,
  };
}

/**
 * Aggregate section-level relation counts from the full snapshot.
 *
 * This runs before collapsed-section filtering, so collapsed sections retain
 * an accurate summary of their hidden internal and cross-region relations.
 * Free-canvas cards are their own implicit region (`null`) for boundary
 * region counting. Relations with an endpoint missing from the board are
 * ignored.
 */
export function computeSectionRelationSummaries(
  input: SectionRelationInput,
): Map<SectionId, SectionRelationSummary> {
  const summaries = new Map<SectionId, SectionRelationSummary>();
  const regions = new Map<SectionId, Set<SectionId | null>>();
  for (const section of input.sections) {
    summaries.set(section.id, emptySectionRelationSummary());
    regions.set(section.id, new Set());
  }

  const placementByObjectId = new Map<
    string,
    SectionRelationInput["placements"][number]["placement"]
  >();
  for (const item of input.placements) {
    const placement = item.placement;
    placementByObjectId.set(placement.objectId, placement);
    if (!placement.sectionId) continue;
    const summary = summaries.get(placement.sectionId);
    if (summary) summary.cardCount += 1;
  }

  for (const relation of input.relations) {
    const source = placementByObjectId.get(relation.sourceObjectId);
    const target = placementByObjectId.get(relation.targetObjectId);
    if (!source || !target) continue;
    const sourceSection = source.sectionId;
    const targetSection = target.sectionId;
    if (!sourceSection && !targetSection) continue;

    if (sourceSection && sourceSection === targetSection) {
      const summary = summaries.get(sourceSection);
      if (!summary) continue;
      summary.internal[relation.type] += 1;
      summary.internalTotal += 1;
      continue;
    }

    if (sourceSection) {
      const summary = summaries.get(sourceSection);
      if (summary) {
        summary.boundary[relation.type] += 1;
        summary.boundaryTotal += 1;
        regions.get(sourceSection)!.add(targetSection);
      }
    }
    if (targetSection) {
      const summary = summaries.get(targetSection);
      if (summary) {
        summary.boundary[relation.type] += 1;
        summary.boundaryTotal += 1;
        regions.get(targetSection)!.add(sourceSection);
      }
    }
  }

  for (const [sectionId, summary] of summaries) {
    summary.boundaryRegionCount = regions.get(sectionId)?.size ?? 0;
  }
  return summaries;
}
