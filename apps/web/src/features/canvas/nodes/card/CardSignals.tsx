import type {
  KnowledgeObjectDetails,
  KnowledgeObjectType,
} from "@thinking/core";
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
  objectType: KnowledgeObjectType;
}

function isTruncated(el: HTMLElement | null): boolean {
  if (!el) return false;
  return el.scrollWidth > el.clientWidth + 1;
}

function safeHttpUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

/**
 * Semantic attributes in the type row — truncate Badge;
 * full text on hover only when the label overflows.
 */
export function CardSignals({
  details,
  objectType,
}: CardSignalsProps) {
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

  const sourceUrl =
    details.kind === "evidence"
      ? safeHttpUrl(details.evidence.sourceUrl)
      : null;
  if (sourceUrl) {
    return (
      <div className="min-w-0 flex-1 truncate">
        <a
          href={sourceUrl}
          target="_blank"
          rel="noreferrer"
          draggable={false}
          title={
            details.kind === "evidence"
              ? (details.evidence.sourceTitle || sourceUrl)
              : sourceUrl
          }
          className="nodrag nopan block max-w-full truncate rounded-md px-0 font-normal text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          {label}
        </a>
      </div>
    );
  }

  const badge = (
    <Badge
      ref={labelRef}
      variant="ghost"
      className="max-w-full truncate px-0 font-normal text-muted-foreground normal-case tracking-normal hover:bg-transparent hover:text-muted-foreground dark:hover:bg-transparent"
      style={
        objectType === "evidence"
          ? undefined
          : {
              color: `var(--node-accent)`,
              backgroundColor: `color-mix(in oklch, var(--node-accent) 8%, transparent)`,
            }
      }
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
