import { useMemo } from "react";
import type { RelationType } from "@thinking/core";
import {
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { useI18n } from "../../i18n";
import type { MessageKey } from "../../i18n/messages/en";
import type { BranchLayoutPreview } from "../../state/canvas-ui";
import {
  BRANCH_CATEGORY_ORDER,
  type BranchCategory,
} from "./layout/rooted-branch-layout";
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
  session: BranchLayoutPreview;
  collapsed: BranchCategory[];
  onToggle: (category: BranchCategory) => void;
}

/**
 * Branch band controls shown after a rooted layout has been applied. These are
 * pointer-active only on the small label pills; the surrounding overlay stays
 * transparent to canvas interactions.
 */
export function AppliedBranchLabels({
  session,
  collapsed,
  onToggle,
}: AppliedBranchLabelsProps) {
  const { t } = useI18n();
  const collapsedSet = useMemo(() => new Set(collapsed), [collapsed]);
  const groups = useMemo(() => {
    const byCategory = new Map<BranchCategory, string[]>();
    for (const [id, category] of Object.entries(session.branches)) {
      const list = byCategory.get(category) ?? [];
      list.push(id);
      byCategory.set(category, list);
    }
    return BRANCH_CATEGORY_ORDER.flatMap((category) => {
      const ids = byCategory.get(category);
      if (!ids || ids.length === 0) return [];
      let anchorX = Number.POSITIVE_INFINITY;
      let anchorY = Number.POSITIVE_INFINITY;
      for (const id of ids) {
        const point = session.positions[id];
        if (!point) continue;
        anchorX = Math.min(anchorX, point.x);
        anchorY = Math.min(anchorY, point.y);
      }
      if (!Number.isFinite(anchorX) || !Number.isFinite(anchorY)) {
        return [];
      }
      return [{ category, ids, x: anchorX, y: anchorY }];
    });
  }, [session]);

  return (
    <>
      {groups.map((group) => {
        const isCollapsed = collapsedSet.has(group.category);
        return (
          <button
            key={group.category}
            type="button"
            className="nodrag nopan pointer-events-auto absolute inline-flex h-6 -translate-y-2 items-center gap-1 rounded-full border border-border/70 bg-card/95 px-2 text-[0.6rem] font-medium text-muted-foreground shadow-sm backdrop-blur-sm transition-colors hover:text-foreground"
            style={{
              left: group.x,
              top: group.y - 30,
              zIndex: 4,
            }}
            title={t(
              isCollapsed
                ? "relationView.expandBranch"
                : "relationView.collapseBranch",
            )}
            aria-expanded={!isCollapsed}
            onClick={() => onToggle(group.category)}
          >
            <span
              className="size-1.5 rounded-full"
              style={{
                backgroundColor: relationColor(
                  BRANCH_COLOR_TYPE[group.category],
                ),
              }}
              aria-hidden
            />
            <span>{t(BRANCH_LABEL_KEYS[group.category])}</span>
            <span className="text-[0.55rem] opacity-60">
              {group.ids.length}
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
