import { describe, expect, it } from "vitest";
import {
  computeRelationPresentation,
  resolveEdgePresentation,
  type PresentationEdge,
  type RelationPresentationState,
} from "./relation-visibility";

const edges: PresentationEdge[] = [
  { id: "e1", source: "a", target: "b", relationType: "supports" },
  { id: "e2", source: "b", target: "c", relationType: "contradicts" },
  { id: "e3", source: "c", target: "d", relationType: "depends_on" },
  { id: "e4", source: "a", target: "c", relationType: "related_to" },
];

function state(
  overrides: Partial<RelationPresentationState>,
): RelationPresentationState {
  return {
    mode: "overview",
    focusPlacementId: null,
    focusDepth: 1,
    enabledTypes: [
      "supports",
      "contradicts",
      "causes",
      "depends_on",
      "part_of",
      "related_to",
    ],
    ...overrides,
  };
}

describe("computeRelationPresentation", () => {
  it("hides all edges in overview until a card is hovered", () => {
    const presentation = computeRelationPresentation(edges, state({}));
    expect(presentation.edgeStates.size).toBe(0);
    expect(
      resolveEdgePresentation(presentation, edges[0]!, "b"),
    ).toBe("preview");
    expect(
      resolveEdgePresentation(presentation, edges[0]!, "d"),
    ).toBe("hidden");
    // e2 is incident to b as well; e3 is not.
    expect(
      resolveEdgePresentation(presentation, edges[1]!, "b"),
    ).toBe("preview");
    expect(
      resolveEdgePresentation(presentation, edges[2]!, "b"),
    ).toBe("hidden");
  });

  it("never previews relation types disabled by the filter", () => {
    const presentation = computeRelationPresentation(
      edges,
      state({ enabledTypes: ["supports"] }),
    );
    expect(
      resolveEdgePresentation(presentation, edges[1]!, "b"),
    ).toBe("hidden");
    expect(
      resolveEdgePresentation(presentation, edges[0]!, "b"),
    ).toBe("preview");
  });

  it("shows all enabled edges in network mode", () => {
    const presentation = computeRelationPresentation(
      edges,
      state({ mode: "network", enabledTypes: ["supports", "related_to"] }),
    );
    expect(presentation.edgeStates.get("e1")).toBe("normal");
    expect(presentation.edgeStates.get("e2")).toBe("hidden");
    expect(presentation.edgeStates.get("e4")).toBe("normal");
  });

  it("focus depth 1 shows only root-incident relations", () => {
    const presentation = computeRelationPresentation(
      edges,
      state({ mode: "focus", focusPlacementId: "a", focusDepth: 1 }),
    );
    expect(presentation.focusNodeIds).toEqual(new Set(["a", "b", "c"]));
    expect(presentation.edgeStates.get("e1")).toBe("focus");
    expect(presentation.edgeStates.get("e4")).toBe("focus");
    expect(presentation.edgeStates.get("e2")).toBe("hidden");
    expect(presentation.edgeStates.get("e3")).toBe("hidden");
  });

  it("focus depth 2 expands to neighbor edges but not beyond", () => {
    const presentation = computeRelationPresentation(
      edges,
      state({ mode: "focus", focusPlacementId: "a", focusDepth: 2 }),
    );
    expect(presentation.focusNodeIds).toEqual(
      new Set(["a", "b", "c", "d"]),
    );
    expect(presentation.edgeStates.get("e1")).toBe("focus");
    expect(presentation.edgeStates.get("e4")).toBe("focus");
    expect(presentation.edgeStates.get("e2")).toBe("normal");
    expect(presentation.edgeStates.get("e3")).toBe("normal");
  });

  it("focus traversal ignores disabled relation types", () => {
    const presentation = computeRelationPresentation(
      edges,
      state({
        mode: "focus",
        focusPlacementId: "a",
        focusDepth: 2,
        enabledTypes: ["supports"],
      }),
    );
    expect(presentation.focusNodeIds).toEqual(new Set(["a", "b"]));
    expect(presentation.edgeStates.get("e1")).toBe("focus");
    expect(presentation.edgeStates.get("e2")).toBe("hidden");
    expect(presentation.edgeStates.get("e4")).toBe("hidden");
  });

  it("hides everything when focus mode has no root", () => {
    const presentation = computeRelationPresentation(
      edges,
      state({ mode: "focus", focusPlacementId: null }),
    );
    expect(presentation.edgeStates.size).toBe(0);
    expect(presentation.focusNodeIds.size).toBe(0);
  });

  it("preserves the zoom edge density bucket in the presentation result", () => {
    const presentation = computeRelationPresentation(
      edges,
      state({ mode: "network", edgeDensity: "compact" }),
    );
    expect(presentation.edgeDensity).toBe("compact");
    expect(
      computeRelationPresentation(edges, state({})).edgeDensity,
    ).toBe("full");
  });
});
