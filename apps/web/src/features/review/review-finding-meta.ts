import type { ReviewFindingKind } from "@thinking/core";
import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle,
  EyeOff,
  GitCompare,
  HelpCircle,
  Link2,
  SearchX,
} from "lucide-react";
import type { MessageKey } from "../../i18n";

export const REVIEW_FINDING_ICON: Record<ReviewFindingKind, LucideIcon> = {
  unsupported_claim: AlertTriangle,
  missing_evidence: SearchX,
  contradiction: GitCompare,
  hidden_assumption: EyeOff,
  open_question: HelpCircle,
  weak_relation: Link2,
};

export function reviewFindingLabelKey(kind: ReviewFindingKind): MessageKey {
  return `review.kind.${kind}` as MessageKey;
}
