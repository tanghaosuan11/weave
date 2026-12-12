import type { KnowledgeObjectDetails } from "@thinking/core";
import { useLayoutEffect, useRef, useState } from "react";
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

function isTruncated(el: HTMLElement | null): boolean {
  if (!el) return false;
  return el.scrollWidth > el.clientWidth + 1;
}

/**
 * Semantic attributes in the type row — truncate Badge;
 * full text on hover only when the label overflows.
 */
export function CardSignals({ details }: CardSignalsProps) {
  const { t } = useI18n();
  const labelRef = useRef<HTMLSpanElement>(null);
  const [truncated, setTruncated] = useState(false);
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

  const label = chips.join(", ");

  useLayoutEffect(() => {
    const el = labelRef.current;
    if (!el) {
      setTruncated(false);
      return;
    }

    const measure = () => setTruncated(isTruncated(el));
    measure();

    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, [label]);

  if (chips.length === 0) return null;

  const badge = (
    <Badge
      ref={labelRef}
      variant="ghost"
      className="max-w-full truncate px-0 font-normal text-muted-foreground normal-case tracking-normal hover:bg-transparent hover:text-muted-foreground dark:hover:bg-transparent"
    >
      {label}
    </Badge>
  );

  if (!truncated) {
    return <div className="min-w-0 flex-1 truncate">{badge}</div>;
  }

  return (
    <HoverCard openDelay={1000} closeDelay={100}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          className="nodrag nopan min-w-0 flex-1 cursor-default truncate text-left outline-none hover:bg-transparent"
          onClick={(e) => e.stopPropagation()}
        >
          {badge}
        </button>
      </HoverCardTrigger>
      <HoverCardContent
        side="top"
        className="max-w-64 border-0 bg-transparent p-0 shadow-none break-words whitespace-normal text-xs text-foreground [text-shadow:0_0_8px_var(--background),0_1px_2px_var(--background)]"
      >
        {label}
      </HoverCardContent>
    </HoverCard>
  );
}
