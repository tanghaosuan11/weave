import { describe, expect, it } from "vitest";
import type { Node } from "@xyflow/react";
import { reconcileProjectedNodes } from "./reconcile-nodes";
import type {
  KnowledgeNodeData,
  SectionNodeData,
} from "./projector";
import { emptySectionRelationSummary } from "../presentation/section-relations";

type CardNode = Node<KnowledgeNodeData, "knowledge">;
type SectionNode = Node<SectionNodeData, "section">;

function knowledgeData(
  overrides: Partial<KnowledgeNodeData> = {},
): KnowledgeNodeData {
  return {
    placementId: "p1",
    objectId: "o1",
    objectType: "note",
    objectRevision: "or1",
    placementRevision: "pr1",
    title: "Title",
    body: "Body",
    details: { kind: "none" },
    annotations: [],
    sourceCount: 0,
    relationStats: { supporting: 0, contradicting: 0, related: 0 },
    collapsed: false,
    heightMode: "auto",
    placementHeight: 168,
    ...overrides,
  };
}

function cardNode(
  id: string,
  data: KnowledgeNodeData,
  position = { x: 0, y: 0 },
): CardNode {
  return {
    id,
    type: "knowledge",
    position,
    data,
    style: { width: 280, zIndex: 1 },
    initialWidth: 280,
    draggable: true,
    selectable: true,
  };
}

function sectionNode(
  id: string,
  data: SectionNodeData,
  position = { x: 0, y: 0 },
): SectionNode {
  return {
    id: `section:${id}`,
    type: "section",
    position,
    data,
    style: { width: 480, height: 320, zIndex: 0 },
    draggable: true,
    selectable: true,
  };
}

describe("reconcileProjectedNodes", () => {
  it("keeps node and array identity when the projection is unchanged", () => {
    const first = reconcileProjectedNodes(
      [],
      [cardNode("a", knowledgeData())],
      null,
    );
    const again = reconcileProjectedNodes(
      first,
      [cardNode("a", knowledgeData())],
      null,
    );
    expect(again).toBe(first);
    expect(again[0]).toBe(first[0]);
  });

  it("replaces only the card that actually moved", () => {
    const first = reconcileProjectedNodes(
      [],
      [cardNode("a", knowledgeData()), cardNode("b", knowledgeData({ placementId: "p2", objectId: "o2" }))],
      null,
    );
    const moved = reconcileProjectedNodes(
      first,
      [
        cardNode("a", knowledgeData()),
        cardNode("b", knowledgeData({ placementId: "p2", objectId: "o2" }), {
          x: 40,
          y: 12,
        }),
      ],
      null,
    );
    expect(moved[0]).toBe(first[0]);
    expect(moved[1]).not.toBe(first[1]);
    expect(moved[1]!.position).toEqual({ x: 40, y: 12 });
  });

  it("drops pre-measure handles after a card has been measured", () => {
    const projectedWithHandles: CardNode = {
      ...cardNode("a", knowledgeData()),
      handles: [],
    };
    const first = reconcileProjectedNodes([], [projectedWithHandles], null);
    expect(first[0]!.handles).toEqual([]);

    // BoardCanvas strips pre-measure handles when React Flow reports the
    // measured dimensions.
    const { handles: _stripped, ...stripped } = first[0] as CardNode;
    const measured: CardNode = {
      ...stripped,
      measured: { width: 280, height: 180 },
    };
    const moved = reconcileProjectedNodes(
      [measured],
      [
        {
          ...cardNode("a", knowledgeData(), { x: 24, y: 12 }),
          handles: [],
        },
      ],
      null,
    );
    expect("handles" in moved[0]!).toBe(false);
    expect(moved[0]!.measured).toEqual({ width: 280, height: 180 });
    expect(moved[0]!.position).toEqual({ x: 24, y: 12 });
  });

  it("reuses data when revisions and display inputs are unchanged", () => {
    const first = reconcileProjectedNodes(
      [],
      [cardNode("a", knowledgeData())],
      null,
    );
    const next = reconcileProjectedNodes(
      first,
      [
        cardNode(
          "a",
          knowledgeData({
            // New derived objects, same revisions/display inputs.
            details: { kind: "none" },
            annotations: [],
          }),
        ),
      ],
      null,
    );
    expect(next[0]).toBe(first[0]);
    expect(next[0]!.data).toBe(first[0]!.data);
  });

  it("replaces data when relation stats change", () => {
    const first = reconcileProjectedNodes(
      [],
      [cardNode("a", knowledgeData())],
      null,
    );
    const next = reconcileProjectedNodes(
      first,
      [
        cardNode(
          "a",
          knowledgeData({
            relationStats: { supporting: 1, contradicting: 0, related: 0 },
          }),
        ),
      ],
      null,
    );
    expect(next[0]).not.toBe(first[0]);
    expect(
      (next[0]!.data as KnowledgeNodeData).relationStats.supporting,
    ).toBe(1);
  });

  it("keeps live geometry while a card is being resized", () => {
    const first = reconcileProjectedNodes(
      [],
      [cardNode("a", knowledgeData())],
      null,
    );
    const live = {
      ...first[0]!,
      position: { x: 12, y: 8 },
      width: 340,
      height: 220,
      measured: { width: 340, height: 220 },
      resizing: true,
      selected: true,
    } as CardNode;
    const next = reconcileProjectedNodes(
      [live],
      [
        cardNode(
          "a",
          knowledgeData({ title: "Remote title" }),
          { x: 0, y: 0 },
        ),
      ],
      "a",
    );
    const node = next[0]!;
    expect(node.position).toEqual({ x: 12, y: 8 });
    expect(node.width).toBe(340);
    expect(node.height).toBe(220);
    expect(node.style).toMatchObject({ width: 340, height: 220 });
    expect(node.selected).toBe(true);
    expect(node.data.title).toBe("Remote title");
  });

  it("drops stale measured dimensions when the projected box changes", () => {
    const prev = cardNode("a", knowledgeData());
    prev.measured = { width: 280, height: 160 };
    const next = reconcileProjectedNodes(
      [prev],
      [
        {
          ...cardNode("a", knowledgeData()),
          style: { width: 320, zIndex: 1 },
          initialWidth: 320,
        },
      ],
      null,
    );
    expect(next[0]).not.toBe(prev);
    expect(next[0]!.measured).toBeUndefined();
    expect(next[0]!.style).toMatchObject({ width: 320 });
  });

  it("replaces section data when only the title changes", () => {
    const first = reconcileProjectedNodes(
      [],
      [
        sectionNode("s1", {
          sectionId: "s1",
          sectionRevision: "sr1",
          title: "Before",
          color: null,
          collapsed: false,
          relationSummary: emptySectionRelationSummary(),
        }),
      ],
      null,
    );
    const next = reconcileProjectedNodes(
      first,
      [
        sectionNode("s1", {
          sectionId: "s1",
          sectionRevision: "sr1",
          title: "After",
          color: null,
          collapsed: false,
          relationSummary: emptySectionRelationSummary(),
        }),
      ],
      null,
    );
    expect(next[0]).not.toBe(first[0]);
    expect(next[0]!.data.title).toBe("After");
  });

  it("replaces section data when its relation summary changes", () => {
    const summary = emptySectionRelationSummary();
    const first = reconcileProjectedNodes(
      [],
      [
        sectionNode("s1", {
          sectionId: "s1",
          sectionRevision: "sr1",
          title: "Section",
          color: null,
          collapsed: false,
          relationSummary: summary,
        }),
      ],
      null,
    );
    const changed = {
      ...summary,
      boundary: { ...summary.boundary, supports: 1 },
      boundaryTotal: 1,
      boundaryRegionCount: 1,
    };
    const next = reconcileProjectedNodes(
      first,
      [
        sectionNode("s1", {
          sectionId: "s1",
          sectionRevision: "sr1",
          title: "Section",
          color: null,
          collapsed: false,
          relationSummary: changed,
        }),
      ],
      null,
    );
    expect(next[0]).not.toBe(first[0]);
    expect(
      (next[0]!.data as SectionNodeData).relationSummary.boundaryTotal,
    ).toBe(1);
  });
});
