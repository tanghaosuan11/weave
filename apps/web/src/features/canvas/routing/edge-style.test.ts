import { describe, expect, it } from "vitest";
import { relationColor } from "./edge-style";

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
