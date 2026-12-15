import { describe, expect, it } from "vitest";
import { relationColor, relationLineStyle } from "./edge-style";

describe("relationColor", () => {
  it("maps every relation type to a theme token", () => {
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

describe("relationLineStyle", () => {
  it("distinguishes core relations by width and dash", () => {
    expect(relationLineStyle("supports")).toEqual({ width: 1.25 });
    expect(relationLineStyle("contradicts")).toEqual({
      width: 1.35,
      dash: "6 3",
    });
    expect(relationLineStyle("depends_on")).toEqual({
      width: 1.15,
      dash: "2 3",
    });
    expect(relationLineStyle("part_of")).toEqual({
      width: 1.15,
      dash: "9 3",
    });
  });

  it("keeps related_to as the quiet dotted background relation", () => {
    expect(relationLineStyle("related_to")).toEqual({
      width: 0.9,
      dash: "1 4",
    });
  });
});
