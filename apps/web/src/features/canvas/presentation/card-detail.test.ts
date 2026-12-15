import { describe, expect, it } from "vitest";
import { shouldReduceCardDetail } from "./card-detail";

const base = {
  density: "compact" as const,
  sectionFocusActive: true,
  focused: false,
  selected: false,
};

describe("shouldReduceCardDetail", () => {
  it("reduces cards only during compact section focus", () => {
    expect(shouldReduceCardDetail(base)).toBe(true);
    expect(
      shouldReduceCardDetail({ ...base, density: "balanced" }),
    ).toBe(false);
    expect(shouldReduceCardDetail({ ...base, density: "full" })).toBe(false);
    expect(
      shouldReduceCardDetail({ ...base, sectionFocusActive: false }),
    ).toBe(false);
  });

  it("keeps focused and selected cards fully detailed", () => {
    expect(shouldReduceCardDetail({ ...base, focused: true })).toBe(false);
    expect(shouldReduceCardDetail({ ...base, selected: true })).toBe(false);
  });
});
