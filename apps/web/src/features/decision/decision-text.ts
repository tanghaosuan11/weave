import type { DecisionAnalysis } from "@thinking/core";
import type { TFunction } from "../../i18n";

export function normalizeConditionText(text: string): string {
  return text.replace(/\s*时$/, "");
}

/** Build the editable decision text shown when a rule is selected. */
export function formatRuleDecision(
  t: TFunction,
  rule: DecisionAnalysis["rules"][number],
  titleFor: (objectId: string) => string,
): string {
  return t("decision.analysis.defaultDecision", {
    condition: [
      ...rule.when.scenarioIds.map(titleFor),
      normalizeConditionText(rule.when.conditionText),
    ].join(" · "),
    options: rule.then.optionIds.map(titleFor).join(" + "),
  });
}
