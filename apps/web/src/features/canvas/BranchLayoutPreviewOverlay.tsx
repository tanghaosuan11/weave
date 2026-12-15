import { useMemo } from "react";
import type { BoardSnapshot } from "@thinking/core";
import { useI18n } from "../../i18n";
import type { MessageKey } from "../../i18n/messages/en";
import type { BranchLayoutPreview } from "../../state/canvas-ui";
import type { BranchCategory } from "./layout/rooted-branch-layout";
import { cn } from "@/lib/utils";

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

interface BranchLayoutPreviewOverlayProps {
  placements: BoardSnapshot["placements"];
  preview: BranchLayoutPreview;
}

/**
 * Ghost destination cards rendered inside React Flow's viewport portal.
 * Never intercepts pointer events; applying/cancelling is handled by the
 * Focus toolbar.
 */
export function BranchLayoutPreviewOverlay({
  placements,
  preview,
}: BranchLayoutPreviewOverlayProps) {
  const { t } = useI18n();
  const placementById = useMemo(
    () =>
      new Map(
        placements.map((item) => [item.placement.id, item]),
      ),
    [placements],
  );

  return (
    <>
      {Object.entries(preview.positions).map(([id, position]) => {
        const item = placementById.get(id);
        if (!item) return null;
        const isRoot = id === preview.rootPlacementId;
        const branch = preview.branches[id] ?? "related";
        return (
          <div
            key={id}
            aria-hidden
            className={cn(
              "pointer-events-none absolute flex flex-col gap-1 overflow-hidden rounded-xl border border-dashed bg-card/90 p-2 text-[0.65rem] shadow-md backdrop-blur-sm",
              isRoot
                ? "border-primary/80 ring-2 ring-primary/15"
                : "border-primary/55",
            )}
            style={{
              left: position.x,
              top: position.y,
              width: item.placement.width,
              height: item.placement.height,
              zIndex: 3,
            }}
          >
            <span
              className={cn(
                "w-fit rounded-md px-1.5 py-0.5 text-[0.58rem] font-medium",
                isRoot
                  ? "bg-primary/15 text-primary"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {isRoot
                ? t("relationView.branch.root")
                : t(BRANCH_LABEL_KEYS[branch])}
            </span>
            <span className="truncate font-medium text-foreground">
              {item.object.title || t("card.untitled")}
            </span>
          </div>
        );
      })}
    </>
  );
}
