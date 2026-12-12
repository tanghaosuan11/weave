import type { KnowledgeObjectDetails } from "@thinking/core";
import { useI18n } from "../../../../i18n";
import { Badge } from "@/components/ui/badge";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";

interface CardSignalsProps {
  details: KnowledgeObjectDetails;
}

/**
 * Semantic attributes in the type row — truncate Badge; full text after 1s hover.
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

  const label = chips.join(", ");

  return (
    <HoverCard openDelay={1000} closeDelay={100}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          className="nodrag nopan min-w-0 flex-1 cursor-default truncate text-left outline-none"
          onClick={(e) => e.stopPropagation()}
        >
          <Badge
            variant="ghost"
            className="max-w-full truncate px-0 font-normal text-muted-foreground normal-case tracking-normal"
          >
            {label}
          </Badge>
        </button>
      </HoverCardTrigger>
      <HoverCardContent side="top" className="break-words whitespace-normal">
        {label}
      </HoverCardContent>
    </HoverCard>
  );
}
