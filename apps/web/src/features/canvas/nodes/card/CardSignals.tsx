import type {
  EvidenceDetails,
  KnowledgeObjectDetails,
  KnowledgeObjectType,
} from "@thinking/core";
import { useI18n } from "../../../../i18n";
import type { Locale } from "../../../../i18n";

/** Neutral status text for typed cards (never a colored pill). */
export function CardStatus({
  details,
  objectType,
}: {
  details: KnowledgeObjectDetails;
  objectType: KnowledgeObjectType;
}) {
  const { t } = useI18n();
  let label: string | null = null;

  if (objectType === "question" && details.kind === "question") {
    label = t(`questionStatus.${details.status}`);
  } else if (objectType === "hypothesis" && details.kind === "hypothesis") {
    label = t(`hypothesisStatus.${details.status}`);
  } else if (objectType === "conclusion" && details.kind === "conclusion") {
    label = t(`conclusionStatus.${details.status}`);
  }

  if (!label) return null;
  return <span className="truncate">{label}</span>;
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

export function formatEvidenceDate(
  timestamp: number | undefined,
  locale: Locale,
): string | null {
  if (timestamp === undefined || !Number.isFinite(timestamp)) return null;
  try {
    return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-US", {
      year: "numeric",
      month: "short",
    }).format(new Date(timestamp));
  } catch {
    return null;
  }
}

/**
 * Evidence source line — source name/link plus date, shown as quiet metadata
 * below the body instead of a large evidence badge.
 */
export function CardEvidenceSource({
  evidence,
}: {
  evidence: EvidenceDetails;
}) {
  const { t, locale } = useI18n();
  const label =
    evidence.sourceTitle?.trim() ||
    evidence.sourceUrl?.trim() ||
    t(`evidenceSource.${evidence.sourceKind}`);
  const url = safeHttpUrl(evidence.sourceUrl);
  const date = formatEvidenceDate(
    evidence.publishedAt ?? evidence.accessedAt,
    locale,
  );

  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          title={evidence.sourceTitle || evidence.sourceUrl || label}
          draggable={false}
          className="nodrag nopan max-w-full truncate text-[color:var(--card-body)] underline-offset-2 hover:text-foreground hover:underline"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          {label}
        </a>
      ) : (
        <span
          className="max-w-full truncate text-[color:var(--card-body)]"
          title={label}
        >
          {label}
        </span>
      )}
      {date && (
        <span className="shrink-0 tabular-nums text-[color:var(--card-meta)]">
          · {date}
        </span>
      )}
    </span>
  );
}
