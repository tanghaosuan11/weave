import type { KnowledgeObjectDetails } from "@thinking/core";
import { useI18n } from "../../../../i18n";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface CardSignalsProps {
  details: KnowledgeObjectDetails;
}

/**
 * Semantic attributes in the type row — single truncated line, full text on hover.
 * Must not grow the card width.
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

  const label = chips.join(" · ");

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="knowledge-node__attrs nodrag nopan">
          <span className="knowledge-node__attr">{label}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        className="max-w-64 border-0 bg-transparent p-0 text-xs text-foreground shadow-none [&>svg]:hidden"
      >
        {label}
      </TooltipContent>
    </Tooltip>
  );
}
