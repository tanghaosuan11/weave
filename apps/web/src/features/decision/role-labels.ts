import type { DecisionFrameRole } from "@thinking/core";
import type { MessageKey } from "../../i18n";

export const DECISION_ROLE_LABEL_KEYS: Record<
  DecisionFrameRole,
  MessageKey
> = {
  question: "decision.role.question",
  option: "decision.role.option",
  criterion: "decision.role.criterion",
  scenario: "decision.role.scenario",
  evidence: "decision.role.evidence",
};
