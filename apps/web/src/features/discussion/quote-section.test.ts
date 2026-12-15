import { describe, expect, it } from "vitest";
import {
  findDiscussionSection,
  planQuoteCardInSection,
  type QuoteSection,
} from "./quote-section";

const section: QuoteSection = {
  id: "section-1",
  title: "Branch A",
  x: 100,
  y: 200,
  width: 480,
  height: 320,
  collapsed: false,
  revision: "rev-1",
};

describe("findDiscussionSection", () => {
  it("matches a section by trimmed, case-insensitive discussion title", () => {
    expect(
      findDiscussionSection([section], "  branch a  ")?.id,
    ).toBe("section-1");
  });

  it("does not match empty or unrelated titles", () => {
    expect(findDiscussionSection([section], "   ")).toBeNull();
    expect(findDiscussionSection([section], "Branch B")).toBeNull();
  });
});

describe("planQuoteCardInSection", () => {
  it("places the first card below the section header", () => {
    const plan = planQuoteCardInSection({
      section,
      placements: [],
      card: { width: 280, height: 168 },
    });
    expect(plan.position).toEqual({ x: 124, y: 248 });
    expect(plan.width).toBe(480);
    expect(plan.height).toBe(320);
  });

  it("stacks cards below existing members and grows the section", () => {
    const plan = planQuoteCardInSection({
      section,
      placements: [
        {
          placement: {
            sectionId: "section-1",
            x: 124,
            y: 248,
            width: 280,
            height: 300,
          },
        },
        {
          placement: {
            sectionId: "other-section",
            x: 0,
            y: 0,
            width: 100,
            height: 100,
          },
        },
      ],
      card: { width: 280, height: 168 },
    });
    expect(plan.position).toEqual({ x: 124, y: 564 });
    expect(plan.width).toBe(480);
    expect(plan.height).toBe(556);
  });
});
