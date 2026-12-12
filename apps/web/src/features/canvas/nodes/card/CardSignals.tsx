import type {
  KnowledgeObjectDetails,
  KnowledgeObjectType,
} from "@thinking/core";
import type { CardRelationStats } from "../../adapter/projector";
import { useI18n } from "../../../../i18n";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface CardSignalsProps {
  objectType: KnowledgeObjectType;
  details: KnowledgeObjectDetails;
  relationStats: CardRelationStats;
  /** Sit on the type row next to the type label. */
  inline?: boolean;
}

/** Default-scan semantic chips — role-specific, not a full form. */
export function CardSignals({
  objectType,
  details,
  relationStats,
  inline = false,
}: CardSignalsProps) {
  const { t } = useI18n();
  const chips: string[] = [];

  if (details.kind === "question") {
    chips.push(t(`questionStatus.${details.status}`));
  } else if (details.kind === "hypothesis") {
    chips.push(t(`hypothesisStatus.${details.status}`));
  } else if (details.kind === "conclusion") {
    chips.push(t(`conclusionStatus.${details.status}`));
    const basis = relationStats.supporting + relationStats.related;
    if (basis > 0) chips.push(t("cardSignal.basedOn", { n: basis }));
  } else if (details.kind === "evidence") {
    const source =
      details.evidence.sourceTitle ||
      details.evidence.sourceUrl ||
      t(`evidenceSource.${details.evidence.sourceKind}`);
    chips.push(source);
  } else if (objectType === "claim") {
    chips.push(
      relationStats.supporting > 0
        ? t("cardSignal.claimSupported", { n: relationStats.supporting })
        : t("cardSignal.claimNeedsSupport"),
    );
  } else if (objectType === "counterargument") {
    chips.push(t("cardSignal.challengesClaim"));
    if (relationStats.contradicting > 0) {
      chips.push(
        t("cardSignal.linkedChallenges", { n: relationStats.contradicting }),
      );
    }
  }

  if (chips.length === 0) return null;

  const unique = [...new Set(chips)];

  return (
    <div
      className={cn(
        "knowledge-node__signals nodrag nopan",
        inline && "knowledge-node__signals--inline min-w-0 flex-1",
      )}
    >
      {unique.map((label) => (
        <Badge
          key={label}
          variant="secondary"
          className="max-w-full truncate rounded-sm border-0 bg-transparent px-0 py-0 text-[0.58rem] font-normal text-muted-foreground/80"
        >
          {label}
        </Badge>
      ))}
    </div>
  );
}
