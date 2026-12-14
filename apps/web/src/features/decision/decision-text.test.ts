import { describe, expect, it } from "vitest";
import type { DecisionAnalysis } from "@thinking/core";
import { translate } from "../../i18n";
import { formatRuleDecision, normalizeConditionText } from "./decision-text";

const rule: DecisionAnalysis["rules"][number] = {
  id: "R1",
  when: {
    scenarioIds: ["s1"],
    conditionText: "资源有限时",
  },
  then: { optionIds: ["o2"], mode: "single" },
  uncertainties: [],
  sourceRefs: [],
};

const titleFor = (objectId: string) =>
  objectId === "s1" ? "情景 S1" : "路线 B";

describe("decision text", () => {
  it("strips a trailing Chinese 时 before the template adds one", () => {
    expect(normalizeConditionText("资源有限时")).toBe("资源有限");
    expect(normalizeConditionText("Resources are limited")).toBe(
      "Resources are limited",
    );
  });

  it("formats a rule without duplicating 时", () => {
    const text = formatRuleDecision(
      (key, params) => translate("zh", key, params),
      rule,
      titleFor,
    );
    expect(text).toBe("当 情景 S1 · 资源有限时，选择 路线 B。");
  });
});
