import {
  RELATION_TYPES,
  type RelationType,
  type SectionId,
} from "@thinking/core";
import {
  emptyRelationTypeCounts,
  type RelationTypeCounts,
  type SectionRelationInput,
} from "./section-relations";

export type SectionEdgeRole = "boundary" | "internal";

export interface SectionRelationFocus {
  sectionId: SectionId;
  /** Placements assigned to the focused section. */
  insidePlacementIds: ReadonlySet<string>;
  /** Inside placements plus external placements directly connected to them. */
  relatedPlacementIds: ReadonlySet<string>;
  /** External placements directly connected to the focused section. */
  externalPlacementIds: ReadonlySet<string>;
  /** Other sections that hold external endpoints connected to this section. */
  relatedSectionIds: ReadonlySet<SectionId>;
  /** Relation edge id (`relation:<id>`) -> internal/boundary role. */
  edgeRoles: ReadonlyMap<string, SectionEdgeRole>;
}

interface SectionFocusInput extends SectionRelationInput {
  enabledRelationTypes?: readonly RelationType[];
}

export interface SectionBoundaryRegion {
  /** Target section, or `null` for cards on the free canvas. */
  sectionId: SectionId | null;
  relationCount: number;
  counts: RelationTypeCounts;
}

/**
 * Build the transient presentation graph for a Section relation focus.
 *
 * Uses the full snapshot rather than the projected edges so a collapsed
 * section still knows which external cards/sections are connected. Internal
 * and boundary edges are identified by their projected edge id so the canvas
 * can prioritize them without creating synthetic edges or touching data.
 */
export function computeSectionRelationFocus(
  input: SectionFocusInput,
  sectionId: SectionId | null,
): SectionRelationFocus | null {
  if (!sectionId) return null;
  if (!input.sections.some((section) => section.id === sectionId)) {
    return null;
  }
  const enabled = new Set(input.enabledRelationTypes ?? RELATION_TYPES);
  const placementByObjectId = new Map<
    string,
    SectionFocusInput["placements"][number]["placement"]
  >();
  const insidePlacementIds = new Set<string>();
  for (const item of input.placements) {
    const placement = item.placement;
    placementByObjectId.set(placement.objectId, placement);
    if (placement.sectionId === sectionId) {
      insidePlacementIds.add(placement.id);
    }
  }

  const relatedPlacementIds = new Set(insidePlacementIds);
  const externalPlacementIds = new Set<string>();
  const relatedSectionIds = new Set<SectionId>();
  const edgeRoles = new Map<string, SectionEdgeRole>();

  for (const relation of input.relations) {
    if (!enabled.has(relation.type)) continue;
    const source = placementByObjectId.get(relation.sourceObjectId);
    const target = placementByObjectId.get(relation.targetObjectId);
    if (!source || !target) continue;
    const sourceInside = source.sectionId === sectionId;
    const targetInside = target.sectionId === sectionId;
    if (!sourceInside && !targetInside) continue;

    if (sourceInside && targetInside) {
      edgeRoles.set(`relation:${relation.id}`, "internal");
      continue;
    }

    edgeRoles.set(`relation:${relation.id}`, "boundary");
    const outside = sourceInside ? target : source;
    externalPlacementIds.add(outside.id);
    relatedPlacementIds.add(outside.id);
    if (outside.sectionId) relatedSectionIds.add(outside.sectionId);
  }

  return {
    sectionId,
    insidePlacementIds,
    relatedPlacementIds,
    externalPlacementIds,
    relatedSectionIds,
    edgeRoles,
  };
}

/**
 * Group a section's boundary relations by the external region they reach.
 * Other sections keep snapshot order; free-canvas cards are listed last.
 */
export function computeSectionBoundaryRegions(
  input: SectionFocusInput,
  sectionId: SectionId | null,
): SectionBoundaryRegion[] {
  if (!sectionId) return [];
  if (!input.sections.some((section) => section.id === sectionId)) {
    return [];
  }
  const enabled = new Set(input.enabledRelationTypes ?? RELATION_TYPES);
  const placementByObjectId = new Map<
    string,
    SectionFocusInput["placements"][number]["placement"]
  >();
  for (const item of input.placements) {
    placementByObjectId.set(item.placement.objectId, item.placement);
  }

  const byRegion = new Map<SectionId | null, SectionBoundaryRegion>();
  for (const relation of input.relations) {
    if (!enabled.has(relation.type)) continue;
    const source = placementByObjectId.get(relation.sourceObjectId);
    const target = placementByObjectId.get(relation.targetObjectId);
    if (!source || !target) continue;
    const sourceInside = source.sectionId === sectionId;
    const targetInside = target.sectionId === sectionId;
    if (sourceInside === targetInside) continue;
    const outside = sourceInside ? target : source;
    const key = outside.sectionId;
    let region = byRegion.get(key);
    if (!region) {
      region = {
        sectionId: key,
        relationCount: 0,
        counts: emptyRelationTypeCounts(),
      };
      byRegion.set(key, region);
    }
    region.relationCount += 1;
    region.counts[relation.type] += 1;
  }

  const order = new Map(
    input.sections.map((section, index) => [section.id, index]),
  );
  return [...byRegion.values()].sort((a, b) => {
    if (a.sectionId === null) return 1;
    if (b.sectionId === null) return -1;
    return (
      (order.get(a.sectionId) ?? Number.MAX_SAFE_INTEGER) -
      (order.get(b.sectionId) ?? Number.MAX_SAFE_INTEGER)
    );
  });
}
