import { describe, expect, it } from "vitest";
import {
  EDGE_ACTIVE_COLOR,
  EDGE_ACTIVE_WIDTH,
  EDGE_DEFAULT_COLOR,
  EDGE_DEFAULT_WIDTH,
  edgeLineStyle,
  relationColor,
  relationLineStyle,
} from "./edge-style";

describe("relationColor", () => {
  it("keeps semantic legend tokens available for relation-aware UI", () => {
    expect(relationColor("supports")).toBe("var(--relation-supports)");
    expect(relationColor("contradicts")).toBe(
      "var(--relation-contradicts)",
    );
    expect(relationColor("causes")).toBe("var(--relation-causes)");
    expect(relationColor("depends_on")).toBe(
      "var(--relation-depends-on)",
    );
    expect(relationColor("part_of")).toBe("var(--relation-part-of)");
    expect(relationColor("related_to")).toBe("var(--relation-related)");
  });
});

describe("edgeLineStyle", () => {
  it("uses one neutral default line and a blue active line", () => {
    expect(EDGE_DEFAULT_COLOR).toBe("var(--edge-default)");
    expect(EDGE_ACTIVE_COLOR).toBe("var(--edge-active)");
    expect(edgeLineStyle(false)).toEqual({
      color: EDGE_DEFAULT_COLOR,
      width: EDGE_DEFAULT_WIDTH,
    });
    expect(edgeLineStyle(true)).toEqual({
      color: EDGE_ACTIVE_COLOR,
      width: EDGE_ACTIVE_WIDTH,
    });
  });
});

describe("relationLineStyle", () => {
  it("returns the unified default width for every relation type", () => {
    for (const type of [
      "supports",
      "contradicts",
      "causes",
      "depends_on",
      "part_of",
      "related_to",
    ] as const) {
      expect(relationLineStyle(type)).toEqual({ width: EDGE_DEFAULT_WIDTH });
    }
  });
});
