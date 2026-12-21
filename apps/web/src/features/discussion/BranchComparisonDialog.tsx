import {
  resolveBranchPath,
  type BoardSnapshot,
  type Discussion,
  type DiscussionBranchStatus,
} from "@thinking/core";
import { GitBranch, MapPin, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import {
  objectTypeIcon,
  objectTypeLabelKey,
} from "../knowledge/object-type-meta";
import { useI18n } from "../../i18n";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  branchDiscussionSnippet,
  buildOptionCardsForParent,
  type BranchOptionCard,
} from "./branch-tree";
import { cn } from "@/lib/utils";

interface BranchComparisonDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  snapshot: BoardSnapshot | null;
  discussions: Discussion[];
  activeDiscussion: Discussion | null;
  onOpenDiscussion: (discussionId: string) => void;
  onLocateObject: (objectId: string) => void;
  onCreateDiscussion: (
    parentDiscussionId: string | null,
    objectId: string,
  ) => Promise<boolean>;
}

export function BranchComparisonDialog({
  open,
  onOpenChange,
  snapshot,
  discussions,
  activeDiscussion,
  onOpenDiscussion,
  onLocateObject,
  onCreateDiscussion,
}: BranchComparisonDialogProps) {
  const { t } = useI18n();
  const [pendingObjectId, setPendingObjectId] = useState<string | null>(null);
  const activeBranch = activeDiscussion?.branch ?? null;

  const parentObjectId = useMemo(() => {
    if (!snapshot || !activeBranch) return null;
    return resolveBranchPath({
      anchorObjectId: activeBranch.anchorObjectId,
      availableObjectIds: snapshot.placements.map((item) => item.object.id),
      relations: snapshot.relations,
    }).parentObjectId;
  }, [snapshot, activeBranch]);

  const siblingCards = useMemo(
    () =>
      buildOptionCardsForParent({
        snapshot,
        discussions,
        parentObjectId,
      }),
    [snapshot, discussions, parentObjectId],
  );
  const childCards = useMemo(
    () =>
      buildOptionCardsForParent({
        snapshot,
        discussions,
        parentObjectId: activeBranch?.anchorObjectId ?? null,
      }),
    [snapshot, discussions, activeBranch],
  );
  const siblingStats = useMemo(() => {
    let active = 0;
    let backtracked = 0;
    let concluded = 0;
    let undiscussed = 0;
    for (const card of siblingCards) {
      if (card.discussions.length === 0) {
        undiscussed += 1;
        continue;
      }
      for (const discussion of card.discussions) {
        const status = discussion.branch?.status ?? "active";
        if (status === "backtracked") backtracked += 1;
        else if (status === "concluded") concluded += 1;
        else active += 1;
      }
    }
    return { active, backtracked, concluded, undiscussed };
  }, [siblingCards]);

  function statusClass(status: DiscussionBranchStatus): string {
    if (status === "backtracked") {
      return "bg-amber-500/12 text-amber-700 dark:text-amber-300";
    }
    if (status === "concluded") {
      return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
    }
    return "bg-primary/10 text-primary";
  }

  function statusLabel(status: DiscussionBranchStatus): string {
    if (status === "backtracked") return t("branch.status.backtracked");
    if (status === "concluded") return t("branch.status.concluded");
    return t("branch.status.active");
  }

  async function startDiscussion(
    card: BranchOptionCard,
    parentDiscussionId: string | null,
  ) {
    setPendingObjectId(card.objectId);
    try {
      const ok = await onCreateDiscussion(parentDiscussionId, card.objectId);
      if (ok) onOpenChange(false);
    } finally {
      setPendingObjectId(null);
    }
  }

  function renderOptionCard(
    card: BranchOptionCard,
    parentDiscussionId: string | null,
  ) {
    const Icon = objectTypeIcon(card.type);
    const isCurrent = card.objectId === activeBranch?.anchorObjectId;
    return (
      <div
        key={card.objectId}
        className={cn(
          "grid min-w-0 gap-1.5 rounded-lg border border-border/65 bg-card/70 p-2",
          isCurrent && "border-primary/35 bg-primary/5",
        )}
      >
        <div className="flex min-w-0 items-start gap-1.5">
          <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded bg-muted text-muted-foreground">
            <Icon className="size-2.5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1">
              <span
                className="min-w-0 flex-1 truncate text-xs font-semibold"
                title={card.title}
              >
                {card.title}
              </span>
              {isCurrent && (
                <span className="shrink-0 rounded-full bg-primary/12 px-1.5 py-0.5 text-[0.55rem] font-medium text-primary">
                  {t("branch.current")}
                </span>
              )}
            </div>
            <div className="text-[0.58rem] text-muted-foreground">
              {t(objectTypeLabelKey(card.type))}
            </div>
          </div>
          {card.placementId && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="shrink-0 text-muted-foreground"
              title={t("branch.locateCard")}
              aria-label={t("branch.locateCard")}
              onClick={() => onLocateObject(card.objectId)}
            >
              <MapPin />
            </Button>
          )}
        </div>
        {card.discussions.length === 0 ? (
          <div className="flex min-w-0 items-center justify-between gap-2 rounded-md bg-muted/35 px-2 py-1.5">
            <span className="text-[0.65rem] text-muted-foreground">
              {t("branch.noDiscussion")}
            </span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="shrink-0 rounded-md"
              disabled={pendingObjectId !== null}
              onClick={() => void startDiscussion(card, parentDiscussionId)}
            >
              <Plus data-icon="inline-start" />
              {t("branch.startDiscussion")}
            </Button>
          </div>
        ) : (
          <div className="grid gap-1">
            {card.discussions.map((discussion) => {
              const snippet = branchDiscussionSnippet(discussion);
              const isActive = discussion.id === activeDiscussion?.id;
              return (
                <div
                  key={discussion.id}
                  className={cn(
                    "grid min-w-0 gap-1 rounded-md border border-border/50 bg-background/60 p-1.5",
                    isActive && "border-primary/30",
                  )}
                >
                  <div className="flex min-w-0 items-center gap-1">
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-1.5 py-0.5 text-[0.55rem] font-medium",
                        statusClass(discussion.branch?.status ?? "active"),
                      )}
                    >
                      {statusLabel(discussion.branch?.status ?? "active")}
                    </span>
                    <span
                      className="min-w-0 flex-1 truncate text-[0.68rem] font-medium"
                      title={discussion.title}
                    >
                      {discussion.title}
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant={isActive ? "secondary" : "ghost"}
                      className="h-5 shrink-0 rounded px-1.5 text-[0.6rem]"
                      onClick={() => {
                        onOpenDiscussion(discussion.id);
                        onOpenChange(false);
                      }}
                    >
                      {t("branch.openDiscussion")}
                    </Button>
                  </div>
                  {snippet ? (
                    <p className="line-clamp-3 text-[0.64rem] leading-relaxed text-muted-foreground">
                      {snippet}
                    </p>
                  ) : (
                    <p className="text-[0.62rem] text-muted-foreground/70">
                      {t("branch.noSummary")}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitBranch className="size-4 opacity-70" />
            {t("branch.compareTitle")}
          </DialogTitle>
          <DialogDescription>{t("branch.compareHint")}</DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[70vh] gap-3 overflow-y-auto pr-1">
          {siblingCards.length > 0 && (
            <div className="rounded-md border border-border/55 bg-muted/30 px-2.5 py-1.5 text-[0.65rem] text-muted-foreground">
              {t("branch.compareStats", siblingStats)}
            </div>
          )}
          {siblingCards.length > 0 && (
            <section className="grid gap-1.5">
              <h3 className="text-[0.65rem] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                {t("branch.siblingsLabel")}
              </h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {siblingCards.map((card) =>
                  renderOptionCard(
                    card,
                    activeBranch?.parentDiscussionId ?? null,
                  ),
                )}
              </div>
            </section>
          )}
          <section className="grid gap-1.5">
            <h3 className="text-[0.65rem] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
              {t("branch.childrenLabel")}
            </h3>
            {childCards.length > 0 ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {childCards.map((card) =>
                  renderOptionCard(card, activeDiscussion?.id ?? null),
                )}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-border/70 px-2.5 py-2 text-[0.65rem] text-muted-foreground">
                {t("branch.noChildren")}
              </p>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
