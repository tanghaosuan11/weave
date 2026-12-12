import type {
  KnowledgeObjectDetails,
  KnowledgeObjectType,
} from "@thinking/core";
import { Link2 } from "lucide-react";
import type { CardRelationStats } from "../../adapter/projector";
import { useI18n } from "../../../../i18n";
import { Badge } from "@/components/ui/badge";

interface CardSignalsProps {
  objectType: KnowledgeObjectType;
  details: KnowledgeObjectDetails;
  relationStats: CardRelationStats;
}

/**
 * Default-scan semantic chips + a quiet relationship count.
 * Rendered below the body, never in the type label row.
 */
export function CardSignals({
  objectType,
  details,
  relationStats,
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
    if (basis > 0) {
      chips.push(
        basis === 1
          ? t("cardSignal.basedOnOne", { n: basis })
          : t("cardSignal.basedOn", { n: basis }),
      );
    }
  } else if (details.kind === "evidence") {
    const source =
      details.evidence.sourceTitle ||
      details.evidence.sourceUrl ||
      t(`evidenceSource.${details.evidence.sourceKind}`);
    chips.push(source);
  } else if (objectType === "claim") {
    chips.push(
      relationStats.supporting > 0
        ? relationStats.supporting === 1
          ? t("cardSignal.claimSupportedOne", { n: relationStats.supporting })
          : t("cardSignal.claimSupported", { n: relationStats.supporting })
        : t("cardSignal.claimNeedsSupport"),
    );
  } else if (objectType === "counterargument") {
    chips.push(t("cardSignal.challengesClaim"));
    if (relationStats.contradicting > 0) {
      chips.push(
        relationStats.contradicting === 1
          ? t("cardSignal.linkedChallengesOne", {
              n: relationStats.contradicting,
            })
          : t("cardSignal.linkedChallenges", {
              n: relationStats.contradicting,
            }),
      );
    }
  }

  const relationTotal =
    relationStats.supporting +
    relationStats.contradicting +
    relationStats.related;

  // One quiet status chip; relation count only when status doesn't already encode links.
  const primary = chips[0];
  const showRelationCount =
    relationTotal > 0 &&
    objectType !== "claim" &&
    objectType !== "conclusion" &&
    objectType !== "counterargument";

  if (!primary && !showRelationCount) return null;

  return (
    <div className="knowledge-node__signals nodrag nopan">
      {primary && (
        <Badge
          variant="secondary"
          className="h-auto max-w-full truncate rounded-sm border-0 bg-transparent px-0 py-0 text-[0.65rem] font-normal text-muted-foreground/80"
        >
          {primary}
        </Badge>
      )}
      {showRelationCount && (
        <Badge
          variant="secondary"
          className="h-auto gap-1 rounded-sm border-0 bg-transparent px-0 py-0 text-[0.65rem] font-normal text-muted-foreground/80"
        >
          <Link2 className="size-2.5 opacity-60" aria-hidden />
          {relationTotal === 1
            ? t("card.relationshipCountOne", { n: relationTotal })
            : t("card.relationshipCount", { n: relationTotal })}
        </Badge>
      )}
    </div>
  );
}
