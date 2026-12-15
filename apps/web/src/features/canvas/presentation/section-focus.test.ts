import { describe, expect, it } from "vitest";
import type { BoardSnapshot, RelationType } from "@thinking/core";
import {
  computeSectionBoundaryRegions,
  computeSectionRelationFocus,
} from "./section-focus";

function placement(
  id: string,
  objectId: string,
  sectionId: string | null,
) {
  return {
    placement: { id, objectId, sectionId },
  } as BoardSnapshot["placements"][number];
}

function relation(
  id: string,
  sourceObjectId: string,
  targetObjectId: string,
  type: RelationType,
) {
  return {
    id,
    sourceObjectId,
    targetObjectId,
    type,
  } as BoardSnapshot["relations"][number];
}

const input = {
  sections: [{ id: "s1" }, { id: "s2" }, { id: "s3" }] as BoardSnapshot["sections"],
  placements: [
    placement("a1", "oa1", "s1"),
    placement("a2", "oa2", "s1"),
    placement("b1", "ob1", "s2"),
    placement("c1", "oc1", null),
    placement("d1", "od1", "s3"),
  ],
  relations: [
    relation("r-internal", "oa1", "oa2", "supports"),
    relation("r-section", "oa1", "ob1", "contradicts"),
    relation("r-free", "oa2", "oc1", "depends_on"),
    relation("r-outside", "ob1", "od1", "related_to"),
  ],
};

describe("computeSectionRelationFocus", () => {
  it("collects internal/boundary edge roles and related regions", () => {
    const focus = computeSectionRelationFocus(input, "s1")!;
    expect(focus).not.toBeNull();
    expect(focus.insidePlacementIds).toEqual(new Set(["a1", "a2"]));
    expect(focus.externalPlacementIds).toEqual(new Set(["b1", "c1"]));
    expect(focus.relatedPlacementIds).toEqual(
      new Set(["a1", "a2", "b1", "c1"]),
    );
    expect(focus.relatedSectionIds).toEqual(new Set(["s2"]));
    expect(focus.edgeRoles.get("relation:r-internal")).toBe("internal");
    expect(focus.edgeRoles.get("relation:r-section")).toBe("boundary");
    expect(focus.edgeRoles.get("relation:r-free")).toBe("boundary");
    expect(focus.edgeRoles.has("relation:r-outside")).toBe(false);
  });

  it("respects enabled relation types for edges and highlights", () => {
    const focus = computeSectionRelationFocus(
      { ...input, enabledRelationTypes: ["supports", "depends_on"] },
      "s1",
    )!;
    expect(focus.edgeRoles.get("relation:r-internal")).toBe("internal");
    expect(focus.edgeRoles.get("relation:r-free")).toBe("boundary");
    expect(focus.edgeRoles.has("relation:r-section")).toBe(false);
    expect(focus.relatedSectionIds.size).toBe(0);
    expect(focus.externalPlacementIds).toEqual(new Set(["c1"]));
  });

  it("returns null for a missing or unset section", () => {
    expect(computeSectionRelationFocus(input, null)).toBeNull();
    expect(computeSectionRelationFocus(input, "missing")).toBeNull();
  });

  it("handles a section with no relations or cards", () => {
    const focus = computeSectionRelationFocus(
      {
        ...input,
        sections: [
          ...input.sections,
          { id: "empty" } as BoardSnapshot["sections"][number],
        ],
      },
      "empty",
    )!;
    expect(focus.relatedPlacementIds.size).toBe(0);
    expect(focus.externalPlacementIds.size).toBe(0);
    expect(focus.relatedSectionIds.size).toBe(0);
    expect(focus.edgeRoles.size).toBe(0);
  });

  it("includes only directly connected external placements", () => {
    const focus = computeSectionRelationFocus(input, "s3")!;
    expect(focus.relatedPlacementIds).toEqual(new Set(["d1", "b1"]));
    expect(focus.externalPlacementIds).toEqual(new Set(["b1"]));
    expect(focus.relatedSectionIds).toEqual(new Set(["s2"]));
    expect(focus.edgeRoles.get("relation:r-outside")).toBe("boundary");
  });
});

describe("computeSectionBoundaryRegions", () => {
  it("groups boundary relations by target section and free canvas", () => {
    const regions = computeSectionBoundaryRegions(input, "s1");
    expect(regions.map((region) => region.sectionId)).toEqual(["s2", null]);
    expect(regions[0]).toMatchObject({
      sectionId: "s2",
      relationCount: 1,
      counts: { contradicts: 1 },
      endpoints: [
        {
          placementId: "b1",
          relationCount: 1,
          counts: { contradicts: 1 },
        },
      ],
    });
    expect(regions[1]).toMatchObject({
      sectionId: null,
      relationCount: 1,
      counts: { depends_on: 1 },
      endpoints: [
        {
          placementId: "c1",
          relationCount: 1,
          counts: { depends_on: 1 },
        },
      ],
    });
    // Internal and unrelated outside relations are excluded.
    expect(
      regions.reduce((sum, region) => sum + region.relationCount, 0),
    ).toBe(2);
  });

  it("respects enabled relation types and section order", () => {
    const regions = computeSectionBoundaryRegions(
      {
        ...input,
        sections: [
          ...input.sections,
          { id: "s0" } as BoardSnapshot["sections"][number],
        ].sort((a, b) => (a.id === "s2" ? -1 : 0)),
      },
      "s1",
    );
    expect(regions.map((region) => region.sectionId)).toEqual(["s2", null]);

    const filtered = computeSectionBoundaryRegions(
      { ...input, enabledRelationTypes: ["depends_on"] },
      "s1",
    );
    expect(filtered).toHaveLength(1);
    expect(filtered[0]).toMatchObject({
      sectionId: null,
      relationCount: 1,
      counts: { depends_on: 1 },
    });
  });

  it("returns no regions for missing or relation-free sections", () => {
    expect(computeSectionBoundaryRegions(input, null)).toEqual([]);
    expect(computeSectionBoundaryRegions(input, "missing")).toEqual([]);
  });

  it("groups multiple relations to the same free card into one endpoint", () => {
    const regions = computeSectionBoundaryRegions(
      {
        ...input,
        relations: [
          ...input.relations,
          relation("r-free-2", "oa1", "oc1", "contradicts"),
        ],
      },
      "s1",
    );
    const free = regions.find((region) => region.sectionId === null)!;
    expect(free.relationCount).toBe(2);
    expect(free.endpoints).toHaveLength(1);
    expect(free.endpoints[0]).toMatchObject({
      placementId: "c1",
      relationCount: 2,
      counts: { depends_on: 1, contradicts: 1 },
    });
  });
});
