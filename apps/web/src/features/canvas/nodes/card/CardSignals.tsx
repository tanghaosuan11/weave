import type { KnowledgeObjectDetails } from "@thinking/core";
import { useI18n } from "../../../../i18n";

interface CardSignalsProps {
  details: KnowledgeObjectDetails;
}

/**
 * Semantic attribute chips for the type row (status / source).
 * Relation counts stay hidden — attributes only.
 */
export function CardSignals({ details }: CardSignalsProps) {
  const { t } = useI18n();
  const chips: string[] = [];

  if (details.kind === "question") {
    chips.push(t(`questionStatus.${details.status}`));
  } else if (details.kind === "hypothesis") {
    chips.push(t(`hypothesisStatus.${details.status}`));
  } else if (details.kind === "conclusion") {
    chips.push(t(`conclusionStatus.${details.status}`));
  } else if (details.kind === "evidence") {
    const source =
      details.evidence.sourceTitle ||
      details.evidence.sourceUrl ||
      t(`evidenceSource.${details.evidence.sourceKind}`);
    chips.push(source);
  }

  if (chips.length === 0) return null;

  return (
    <div className="knowledge-node__attrs" title={chips.join(" · ")}>
      {chips.map((label) => (
        <span key={label} className="knowledge-node__attr">
          {label}
        </span>
      ))}
    </div>
  );
}
