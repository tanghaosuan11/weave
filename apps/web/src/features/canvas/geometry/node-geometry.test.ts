import { describe, expect, it } from "vitest";
import type { Node } from "@xyflow/react";
import {
  collectCanvasGeometry,
  nodeRect,
  resolveNodeSize,
} from "./node-geometry";

function knowledgeNode(
  partial: Partial<Node> & Pick<Node, "id" | "position">,
): Node {
  return {
    type: "knowledge",
    data: {},
    ...partial,
  } as Node;
}

describe("resolveNodeSize / nodeRect", () => {
  it("prefers style over stale measured after resize", () => {
    const node = knowledgeNode({
      id: "a",
      position: { x: 10, y: 20 },
      style: { width: 400, height: 300 },
      measured: { width: 280, height: 160 },
    });
    expect(resolveNodeSize(node)).toEqual({ width: 400, height: 300 });
    expect(nodeRect(node)).toEqual({
      x: 10,
      y: 20,
      width: 400,
      height: 300,
    });
  });

  it("falls back to measured when style height is omitted (auto mode)", () => {
    const node = knowledgeNode({
      id: "a",
      position: { x: 0, y: 0 },
      style: { width: 280 },
      measured: { width: 280, height: 192 },
    });
    expect(resolveNodeSize(node)).toEqual({ width: 280, height: 192 });
  });

  it("falls back to initial dimensions before a node is ever measured", () => {
    const node = knowledgeNode({
      id: "a",
      position: { x: 0, y: 0 },
      style: { width: 280 },
      initialWidth: 280,
      initialHeight: 220,
    });
    expect(resolveNodeSize(node)).toEqual({ width: 280, height: 220 });
  });

  it("updates geometry signature when style grows past measured", () => {
    const before = collectCanvasGeometry([
      knowledgeNode({
        id: "card",
        position: { x: 0, y: 0 },
        style: { width: 200, height: 100 },
        measured: { width: 200, height: 100 },
      }),
    ]);
    const after = collectCanvasGeometry([
      knowledgeNode({
        id: "card",
        position: { x: 0, y: 0 },
        style: { width: 200, height: 280 },
        measured: { width: 200, height: 100 },
      }),
    ]);
    expect(after.signature).not.toBe(before.signature);
    expect(after.cards.get("card")?.height).toBe(280);
  });
});
