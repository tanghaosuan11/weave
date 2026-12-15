import { useMemo } from "react";
import type { RelationType } from "@thinking/core";
import {
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { useI18n } from "../../i18n";
import type { MessageKey } from "../../i18n/messages/en";
import type { BranchCategory } from "./layout/rooted-branch-layout";
import type { CompactBranchBand } from "./layout/compact-branch-layout";
import { relationColor } from "./routing/edge-style";

const BRANCH_LABEL_KEYS: Record<BranchCategory, MessageKey> = {
  support: "relationView.branch.support",
  supported: "relationView.branch.supported",
  challenge: "relationView.branch.challenge",
  challenged: "relationView.branch.challenged",
  cause: "relationView.branch.cause",
  effect: "relationView.branch.effect",
  dependency: "relationView.branch.dependency",
  dependent: "relationView.branch.dependent",
  related: "relationView.branch.related",
};

const BRANCH_COLOR_TYPE: Record<BranchCategory, RelationType> = {
  support: "supports",
  supported: "supports",
  challenge: "contradicts",
  challenged: "contradicts",
  cause: "causes",
  effect: "causes",
  dependency: "depends_on",
  dependent: "depends_on",
  related: "related_to",
};

interface AppliedBranchLabelsProps {
  bands: CompactBranchBand[];
  collapsed: BranchCategory[];
  onToggle: (category: BranchCategory) => void;
}

/**
 * Branch band controls shown after a rooted layout has been applied. These are
 * pointer-active only on the small label pills; the surrounding overlay stays
 * transparent to canvas interactions.
 */
export function AppliedBranchLabels({
  bands,
  collapsed,
  onToggle,
}: AppliedBranchLabelsProps) {
  const { t } = useI18n();
  const collapsedSet = useMemo(() => new Set(collapsed), [collapsed]);

  return (
    <>
      {bands.map((band) => {
        const isCollapsed = collapsedSet.has(band.category);
        return (
          <button
            key={band.category}
            type="button"
            className="nodrag nopan pointer-events-auto absolute inline-flex h-6 items-center gap-1 rounded-full border border-border/70 bg-card/95 px-2 text-[0.6rem] font-medium text-muted-foreground shadow-sm backdrop-blur-sm transition-colors hover:text-foreground"
            style={{
              left: band.left,
              top: isCollapsed ? band.top + 2 : band.top - 38,
              zIndex: 4,
            }}
            title={t(
              isCollapsed
                ? "relationView.expandBranch"
                : "relationView.collapseBranch",
            )}
            aria-expanded={!isCollapsed}
            onClick={() => onToggle(band.category)}
          >
            <span
              className="size-1.5 rounded-full"
              style={{
                backgroundColor: relationColor(
                  BRANCH_COLOR_TYPE[band.category],
                ),
              }}
              aria-hidden
            />
            <span>{t(BRANCH_LABEL_KEYS[band.category])}</span>
            <span className="text-[0.55rem] opacity-60">
              {band.ids.length}
            </span>
            {isCollapsed ? (
              <ChevronRight className="size-3 opacity-60" />
            ) : (
              <ChevronDown className="size-3 opacity-60" />
            )}
          </button>
        );
      })}
    </>
  );
}
