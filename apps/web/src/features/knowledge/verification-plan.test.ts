import { describe, expect, it } from "vitest";
import { normalizeVerificationPlan } from "./verification-plan";

describe("normalizeVerificationPlan", () => {
  it("trims fields and drops empty measures", () => {
    expect(
      normalizeVerificationPlan({
        question: "  Does it hold?  ",
        method: " ",
        measures: [" time ", "", "rework"],
        supportCriteria: "A",
        refuteCriteria: "",
      }),
    ).toEqual({
      question: "Does it hold?",
      measures: ["time", "rework"],
      supportCriteria: "A",
    });
  });

  it("returns undefined when every field is blank", () => {
    expect(
      normalizeVerificationPlan({
        question: " ",
        method: "",
        measures: ["", " "],
        supportCriteria: "",
        refuteCriteria: "",
      }),
    ).toBeUndefined();
  });

  it("caps measures at eight entries", () => {
    const plan = normalizeVerificationPlan({
      measures: Array.from({ length: 12 }, (_, index) => `m${index}`),
    });
    expect(plan?.measures).toHaveLength(8);
  });
});
